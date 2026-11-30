import assert from "assert"
import RenderCache from "../src/render-cache"

async function main() {
    let clock = 0
    const cache = new RenderCache({ ttlMs: 1000, maxEntries: 2, now: () => clock })
    let renders = 0
    const render = value => async () => { renders += 1; await new Promise(r => setTimeout(r, 10)); return value }

    // Concurrent requests share one render.
    const [a, b] = await Promise.all([cache.getOrRender("/", render("home")), cache.getOrRender("/", render("home"))])
    assert.deepEqual([a.value, b.value, renders], ["home", "home", 1])
    assert.deepEqual([a.source, b.source], ["render", "shared"])

    // A later request is answered from the cache until the entry expires.
    assert.equal((await cache.getOrRender("/", render("home"))).source, "cache")
    clock = 1001
    assert.equal((await cache.getOrRender("/", render("home2"))).value, "home2")
    assert.equal(renders, 2)

    // Results the caller does not want cached are rendered every time.
    await cache.getOrRender("/err", render({ status: 500 }), v => v.status === 200)
    await cache.getOrRender("/err", render({ status: 500 }), v => v.status === 200)
    assert.equal(renders, 4)

    // Errors are not cached and reach the caller.
    await assert.rejects(cache.getOrRender("/boom", async () => { throw new Error("boom") }), /boom/)
    assert.equal(cache.inFlight.size, 0)

    // The least recently used entry is evicted past maxEntries.
    cache.set("a", 1); cache.set("b", 2); cache.get("a"); cache.set("c", 3)
    assert.deepEqual([cache.get("a"), cache.get("b"), cache.get("c")], [1, undefined, 3])

    console.log("render cache test passed")
}

main().catch(error => {
    console.error(error)
    process.exitCode = 1
})
