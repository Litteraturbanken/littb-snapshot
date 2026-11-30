import { isTypographyUrl } from "./font-policy"

const BLOCKED_RESOURCE_TYPES = new Set(['image', 'media', 'font', 'websocket'])
// Requests that only record a visit. A snapshot render is not a reader.
const TRACKING_PATH = /^\/api\/log_page(?:\/|$)/

// How long the network must stay quiet before a pass counts as settled.
const SETTLE_IDLE_MS = Number(process.env.SNAPSHOT_IDLE_MS || 200)

/**
 * Only the site's own HTML, CSS and JavaScript are needed to render a page.
 * Everything cross-origin (analytics, tag managers, font providers) and the
 * Reader's page-view logging is blocked, so renders are faster and do not
 * count as visits.
 */
export function shouldBlockRequest(requestUrl, resourceType, siteOrigin) {
    if (BLOCKED_RESOURCE_TYPES.has(resourceType)) return true
    if (isTypographyUrl(requestUrl)) return true
    let parsed
    try {
        parsed = new URL(requestUrl)
    } catch (_) {
        return true
    }
    if (parsed.protocol === 'data:' || parsed.protocol === 'blob:') return false
    if (parsed.origin !== siteOrigin) return true
    return TRACKING_PATH.test(parsed.pathname)
}

/**
 * Resolve once the network has been quiet for idleMs and the AngularJS app has
 * no $http request pending, checked repeatedly until a full pass starts no new
 * request. The old fixed 500 ms network-idle wait (networkidle0) was a third
 * of every render; the repeat pass catches work the app starts after a pause.
 */
export async function waitForRender(page, { requestCount, timeoutMs, idleMs = SETTLE_IDLE_MS }) {
    const deadline = Date.now() + timeoutMs
    const remaining = () => Math.max(1, deadline - Date.now())

    let seen = -1
    while (requestCount() !== seen) {
        seen = requestCount()
        await page.waitForNetworkIdle({ idleTime: idleMs, timeout: remaining() })
        await page.waitForFunction(() => {
            // Not an AngularJS page (a plain error page): nothing more to wait for.
            if (!window.angular) return true
            const root = document.querySelector('.ng-scope')
            if (!root) return false
            const injector = window.angular.element(root).injector()
            return !!injector && injector.get('$http').pendingRequests.length === 0
        }, { timeout: remaining(), polling: 20 })
    }
}

async function crawler({ browser, url, timeoutMs = 15000 }) {
    const siteOrigin = new URL(url).origin
    let page = null
    let started = 0

    try {
        page = await browser.newPage()
        await page.setUserAgent("littb-snapshot")

        await page.setRequestInterception(true)
        page.on('request', (req) => {
            if (shouldBlockRequest(req.url(), req.resourceType(), siteOrigin)) {
                req.abort()
            } else {
                started += 1
                req.continue()
            }
        })

        page.on('pageerror', pageerr => {
            console.log('pageerror occurred: ', pageerr);
        })

        await page.goto(url, { waitUntil: "domcontentloaded", timeout: timeoutMs })
        await waitForRender(page, { requestCount: () => started, timeoutMs })
        return await page.content()
    } finally {
        if (page) await page.close()
    }
}

export default crawler
