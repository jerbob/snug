// The Cloudflare Worker for snug.jerbob.me. It serves one route, /api/bgg?user=<name>: that user's owned games
// from BGG, as the same TSV that the built-in collection uses. Everything else is a static file, served before
// the Worker runs (runWorkerFirst in cloudflare.config.ts).
// The BGG token is the Worker secret BGG_TOKEN. In development, Vite reads it from .env.local.
import { bggGet, readCollection } from './core/bgg'

interface Env { BGG_TOKEN: string }

const json = (body: unknown, status = 200, cache = 'no-store') =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': cache } })

export default {
  async fetch(req: Request, env: Env, ctx: { waitUntil(p: Promise<unknown>): void }): Promise<Response> {
    const url = new URL(req.url)
    if (url.pathname !== '/api/bgg') return json({ error: 'Not found' }, 404)
    const user = url.searchParams.get('user')?.trim() ?? ''
    if (!/^[\w .-]{1,40}$/.test(user)) return json({ error: 'Type a BGG username.' }, 400)

    // One BGG import per user per hour, whoever asks. BGG usernames ignore case.
    // ponytail: no rate limit per visitor. Add a rateLimit binding if someone hammers the route.
    const cache = (caches as unknown as { default: Cache }).default
    const key = new Request(`${url.origin}/api/bgg?user=${encodeURIComponent(user.toLowerCase())}`)
    const hit = await cache.match(key)
    if (hit) return hit
    try {
      // ponytail: one Worker request makes one BGG request per 20 games. Very large collections can pass the
      // Workers limit on requests (50 on the free plan): about 800 games.
      const games = await readCollection(user, bggGet(env.BGG_TOKEN))
      const sized = games.filter((g) => g.mine ?? g.common)
      const tsv = ['bgg_id\tname\tsize_in\tbase_id\tversions_with_size\tcolor',
        ...sized.map((g) => [g.id, g.name, g.mine ?? g.common, g.baseId, g.versions, ''].join('\t'))].join('\n')
      const missing = games.filter((g) => !(g.mine ?? g.common)).map((g) => g.name)
      const res = json({ user, tsv, missing }, 200, 'public, max-age=3600')
      ctx.waitUntil(cache.put(key, res.clone()))
      return res
    } catch (e) {
      return json({ error: e instanceof Error ? e.message : String(e) }, 502)
    }
  },
}
