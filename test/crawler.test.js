import assert from "assert"
import crawler, { shouldBlockRequest } from "../src/crawler"

const SITE = "https://litteraturbanken.se"

/**
 * Models the production race: the Angular app finishes one batch of requests,
 * goes quiet, then starts another request (a title list or the next page
 * fragment). The content is complete only after that request settles.
 */
class LateRequestPage {
    constructor() {
        this.listeners = {}
        this.idleWaits = 0
        this.renderComplete = false
    }

    async setUserAgent() {}
    async setRequestInterception() {}
    on(event, handler) { this.listeners[event] = handler }

    request(url, resourceType = "xhr") {
        const req = {
            url: () => url,
            resourceType: () => resourceType,
            aborted: false,
            continued: false,
            abort() { this.aborted = true },
            continue() { this.continued = true }
        }
        this.listeners.request(req)
        return req
    }

    async goto() {
        this.request(SITE + "/", "document")
        this.request(SITE + "/assets/app.js", "script")
    }

    async waitForNetworkIdle() {
        this.idleWaits += 1
        if (this.idleWaits === 1) {
            // Quiet, but the app is about to ask for more.
            this.request(SITE + "/api/get_work_info")
        } else {
            this.renderComplete = true
        }
    }

    async waitForFunction() {}

    async content() {
        return this.renderComplete
            ? '<main id="mainview">all titles rendered</main>'
            : '<main id="mainview">partial title list</main>'
    }

    async close() {}
}

async function main() {
    const page = new LateRequestPage()
    const html = await crawler({
        browser: { async newPage() { return page } },
        url: SITE + "/forfattare/StrindbergA/titlar"
    })
    assert.equal(
        html,
        '<main id="mainview">all titles rendered</main>',
        "crawler must keep waiting while the app starts new requests"
    )
    assert.equal(page.idleWaits, 2, "one more quiet pass after the last new request")

    assert.equal(shouldBlockRequest(SITE + "/assets/app.js", "script", SITE), false)
    assert.equal(shouldBlockRequest(SITE + "/api/get_work_info?x=1", "xhr", SITE), false)
    assert.equal(shouldBlockRequest("data:text/css,", "stylesheet", SITE), false)
    assert.equal(shouldBlockRequest(SITE + "/api/log_page/lb1/etext/4", "xhr", SITE), true)
    assert.equal(shouldBlockRequest("https://lb.se/matomo/matomo.js", "script", SITE), true)
    assert.equal(shouldBlockRequest("https://www.googletagmanager.com/gtag/js", "script", SITE), true)
    assert.equal(shouldBlockRequest("https://cloud.typography.com/x/fonts.css", "stylesheet", SITE), true)
    assert.equal(shouldBlockRequest(SITE + "/img/a.jpg", "image", SITE), true)

    console.log("crawler readiness test passed")
}

main().catch(error => {
    console.error(error)
    process.exitCode = 1
})
