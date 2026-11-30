/**
 * Does a Reader page exist? Asked of the backend before rendering a preview
 * image, because the Angular reader never shows an error for a missing page:
 * it stays in its loading state until the render times out (15–20 s), which
 * used to end in a 500.
 *
 * Returns true or false when the backend answers, and null when it cannot be
 * asked, so the caller renders as before rather than reporting a page missing.
 */

const READER_PATH = /^\/författare\/([^/]+)\/titlar\/([^/]+)\/sida\/([^/]+)\/(etext|faksimil)\/?$/u

export function parseReaderPagePath(path) {
    let decoded
    try {
        decoded = decodeURIComponent(path)
    } catch {
        return null
    }
    const match = decoded.match(READER_PATH)
    if (!match) return null
    const [, authorId, titlePath, pageName, mediaType] = match
    return { authorId, titlePath, pageName, mediaType }
}

export function workHasPage(works, { pageName, mediaType }) {
    const editions = works.filter(work => work && work.mediatype === mediaType)
    if (editions.length === 0) return false
    // An edition without a page list cannot rule the page out.
    return editions.some(work => {
        const pages = Array.isArray(work.pages) ? work.pages : []
        return pages.length === 0 || pages.some(page => String(page.pagename) === pageName)
    })
}

export async function readerPageExists(serverRoot, path, { fetchImpl = fetch, timeoutMs = 5000 } = {}) {
    const page = parseReaderPagePath(path)
    if (!page) return false
    const query = new URLSearchParams({
        authorid: page.authorId,
        titlepath: page.titlePath,
        exclude: "content_vector"
    })
    try {
        const response = await fetchImpl(`${serverRoot}/api/get_work_info?${query}`, {
            signal: AbortSignal.timeout(timeoutMs)
        })
        if (!response.ok) return null
        const body = await response.json()
        const works = Array.isArray(body?.data) ? body.data : body?.data ? [body.data] : []
        return workHasPage(works, page)
    } catch {
        return null
    }
}
