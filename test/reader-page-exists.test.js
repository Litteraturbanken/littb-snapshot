import assert from "assert"
import { parseReaderPagePath, readerPageExists, workHasPage } from "../src/reader-page-exists"

const moln = [{ mediatype: "etext", pages: [{ pagename: "1" }, { pagename: "7" }] }]

function respond(body, ok = true) {
    return async () => ({ ok, json: async () => body })
}

async function main() {
    assert.deepStrictEqual(
        parseReaderPagePath("/f%C3%B6rfattare/BoyeK/titlar/Moln/sida/7/etext"),
        { authorId: "BoyeK", titlePath: "Moln", pageName: "7", mediaType: "etext" }
    )
    assert.strictEqual(parseReaderPagePath("/f%C3%B6rfattare/BoyeK/titlar/Moln/sida/7/pdf"), null)
    assert.strictEqual(parseReaderPagePath("/f%E0%A4%A/sida/1/etext"), null)

    assert.strictEqual(workHasPage(moln, { pageName: "7", mediaType: "etext" }), true)
    assert.strictEqual(workHasPage(moln, { pageName: "9999", mediaType: "etext" }), false)
    assert.strictEqual(workHasPage(moln, { pageName: "7", mediaType: "faksimil" }), false)
    assert.strictEqual(workHasPage([{ mediatype: "faksimil" }], { pageName: "x", mediaType: "faksimil" }), true)

    const path = "/f%C3%B6rfattare/BoyeK/titlar/Moln/sida/9999/etext"
    assert.strictEqual(await readerPageExists("https://lb", path, { fetchImpl: respond({ hits: 1, data: moln }) }), false)
    assert.strictEqual(await readerPageExists("https://lb", path, { fetchImpl: respond({ hits: 0, data: [] }) }), false)
    // When the backend cannot answer, render as before instead of claiming 404.
    assert.strictEqual(await readerPageExists("https://lb", path, { fetchImpl: respond({}, false) }), null)
    assert.strictEqual(await readerPageExists("https://lb", path, { fetchImpl: async () => { throw new Error("down") } }), null)

    let requested = ""
    await readerPageExists("https://lb", "/f%C3%B6rfattare/StrindbergA/titlar/R%C3%B6daRummet/sida/1/etext", {
        fetchImpl: async url => { requested = url; return { ok: true, json: async () => ({ data: [] }) } }
    })
    assert.strictEqual(
        requested,
        "https://lb/api/get_work_info?authorid=StrindbergA&titlepath=R%C3%B6daRummet&exclude=content_vector"
    )

    console.log("reader-page-exists tests passed")
}

main().catch(error => {
    console.error(error)
    process.exit(1)
})
