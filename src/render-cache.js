/**
 * Keeps successful renders for a while and shares one render between
 * concurrent requests for the same path. Bots ask for the same pages
 * repeatedly (the home page is about 40% of all renders), and the site's
 * content changes rarely enough that a few minutes of staleness is harmless.
 */
export default class RenderCache {
    constructor({ ttlMs = 10 * 60 * 1000, maxEntries = 500, now = Date.now } = {}) {
        this.ttlMs = ttlMs
        this.maxEntries = maxEntries
        this.now = now
        this.entries = new Map()
        this.inFlight = new Map()
    }

    get(key) {
        const entry = this.entries.get(key)
        if (!entry) return undefined
        if (this.now() - entry.storedAt > this.ttlMs) {
            this.entries.delete(key)
            return undefined
        }
        // Map keeps insertion order: re-insert so the oldest key is least recently used.
        this.entries.delete(key)
        this.entries.set(key, entry)
        return entry.value
    }

    set(key, value) {
        this.entries.delete(key)
        this.entries.set(key, { value, storedAt: this.now() })
        while (this.entries.size > this.maxEntries) {
            this.entries.delete(this.entries.keys().next().value)
        }
    }

    /**
     * Return the cached value, or run render() once for all concurrent callers
     * and cache its result when shouldCache(result) is true. Errors are not
     * cached and reach every waiting caller.
     */
    async getOrRender(key, render, shouldCache = () => true) {
        const cached = this.get(key)
        if (cached !== undefined) return { value: cached, source: "cache" }
        if (this.inFlight.has(key)) return { value: await this.inFlight.get(key), source: "shared" }

        const pending = (async () => {
            const value = await render()
            if (shouldCache(value)) this.set(key, value)
            return value
        })()
        this.inFlight.set(key, pending)
        try {
            return { value: await pending, source: "render" }
        } finally {
            this.inFlight.delete(key)
        }
    }
}
