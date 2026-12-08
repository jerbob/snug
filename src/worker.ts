// The Cloudflare Worker for snug.jerbob.me. It serves /api/bgg?user=<name>: that user's owned games from BGG, as the
// same TSV that the built-in collection uses. It also serves /mcp, an MCP server for AI apps (src/mcp.ts). Everything else is a static file, served before
// the Worker runs (runWorkerFirst in cloudflare.config.ts).
// The BGG token is the Worker secret BGG_TOKEN. In development, Vite reads it from .env.local.
// Only Snug's own pages may use /api/bgg: the browser's Sec-Fetch-Site header, then a Cloudflare Turnstile token that proves
// a person in a browser (secret TURNSTILE_SECRET). /mcp is open to AI apps, so the BGG cache and limits below
// guard both routes.
import { bggGet, readCollection, readThings, searchGame } from './core/bgg'
import { mcp } from './mcp'

interface Env {
  BGG_TOKEN: string
  /** Checks Turnstile tokens. In development, .env.local holds Cloudflare's test secret, which passes every token. */
  TURNSTILE_SECRET: string
  /** At most VISITOR_LIMIT lookups a minute from one visitor (IP address), in each Cloudflare location. */
  VISITOR_LIMIT: { limit(o: { key: string }): Promise<{ success: boolean }> }
  /** The one BggBudget object: a strict limit on requests to BGG for the whole site. */
  BGG_BUDGET: { idFromName(name: string): unknown; get(id: unknown): { fetch(url: string): Promise<Response> } }
}

/** Requests to BGG for the whole site, across all visitors and all Cloudflare locations. */
const BUDGET = [{ ms: 3600_000, max: 60, name: 'hour' }, { ms: 86400_000, max: 500, name: 'day' }]

/**
 * A Durable Object: one instance for the whole site, so its count is exact. Each call to /take uses one request to
 * BGG from the budget, or answers 429 when the hour's or the day's budget is used up.
 */
export class BggBudget {
  constructor(private ctx: { storage: { get<T>(k: string): Promise<T | undefined>; put(k: string, v: unknown): Promise<void> } }) {}
  async fetch(): Promise<Response> {
    const now = Date.now()
    // The times of the requests in the last day. At most 500, so one stored list is enough.
    const times = ((await this.ctx.storage.get<number[]>('times')) ?? []).filter((t) => now - t < 86400_000)
    const full = BUDGET.find((b) => times.filter((t) => now - t < b.ms).length >= b.max)
    if (full) return new Response(full.name, { status: 429 })
    times.push(now)
    await this.ctx.storage.put('times', times)
    return new Response('ok')
  }
}

const GOOGLE = 'googledf72502e776b8fbe'

/** The request comes from a page on this site. Browsers set these headers, so other websites cannot fake them. */
function fromSite(req: Request): boolean {
  const site = req.headers.get('sec-fetch-site')
  if (site) return site === 'same-origin'
  // Older browsers send no Sec-Fetch-Site: check the page that asked instead.
  const from = req.headers.get('origin') ?? req.headers.get('referer')
  try { return !!from && new URL(from).host === new URL(req.url).host } catch { return false }
}

/** Cloudflare confirms that the Turnstile token is new and was made on this site. */
async function human(req: Request, env: Env): Promise<boolean> {
  const token = req.headers.get('x-turnstile')
  if (!token) return false
  const form = new FormData()
  form.append('secret', env.TURNSTILE_SECRET)
  form.append('response', token)
  form.append('remoteip', req.headers.get('cf-connecting-ip') ?? '')
  const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body: form })
  const out = (await res.json().catch(() => ({}))) as { success?: boolean; hostname?: string }
  // Cloudflare's test secret (development only) answers for "example.com".
  const test = env.TURNSTILE_SECRET.startsWith('1x0000000000000000000000000000000')
  return !!out.success && (out.hostname === new URL(req.url).hostname || test)
}

const json = (body: unknown, status = 200, cache = 'no-store') =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': cache } })

type Ctx = { waitUntil(p: Promise<unknown>): void }
interface Collection { user: string; tsv: string; missing: string[] }
/** A message for the person, with the HTTP status that goes with it. */
class Refused extends Error { constructor(message: string, public status: number) { super(message) } }

/** BGG requests for one lookup: after the visitor limit, and each one from the site's BGG budget. */
async function bggAccess(req: Request, env: Env) {
  const ip = req.headers.get('cf-connecting-ip') ?? 'unknown'
  if (!(await env.VISITOR_LIMIT.limit({ key: ip })).success)
    throw new Refused('Too many BGG lookups from you in the last minute. Wait a minute, then try again.', 429)
  const budget = env.BGG_BUDGET.get(env.BGG_BUDGET.idFromName('bgg'))
  return bggGet(env.BGG_TOKEN, async () => {
    const res = await budget.fetch('https://budget/take')
    if (res.status === 429) throw new Refused(`Snug has used its BGG budget for this ${await res.text()}. Try again later.`, 429)
  })
}

/** What BGG knows about a game name: its name and id on BGG, and the most common box size in inches. */
export interface Found { asked: string; name?: string; bggId?: string; size_in?: string }

/** Box sizes by game name, for people without a BGG account (the MCP tool). Each name is cached for a week. */
async function findSizes(names: string[], req: Request, env: Env, ctx: Ctx): Promise<Found[]> {
  const cache = (caches as unknown as { default: Cache }).default
  const keyOf = (n: string) => new Request(`${new URL(req.url).origin}/api/size?name=${encodeURIComponent(n.toLowerCase())}`)
  const found = await Promise.all(names.map(async (asked) => ((await (await cache.match(keyOf(asked)))?.json()) ?? null) as Found | null))
  const todo = names.filter((_, i) => !found[i])
  if (todo.length) {
    const get = await bggAccess(req, env)
    try {
      const hits = new Map<string, { id: string; name: string }>()
      for (const n of todo) { const h = await searchGame(n, get); if (h) hits.set(n, h) }
      const things = new Map((await readThings([...hits.values()], get)).map((g) => [g.id, g]))
      for (const asked of todo) {
        const h = hits.get(asked), g = h && things.get(h.id)
        const f: Found = { asked, ...(h ? { name: h.name, bggId: h.id } : {}), ...(g?.common ? { size_in: g.common } : {}) }
        found[names.indexOf(asked)] = f
        ctx.waitUntil(cache.put(keyOf(asked), json(f, 200, 'public, max-age=604800')))
      }
    } catch (e) {
      throw e instanceof Refused ? e : new Refused(e instanceof Error ? e.message : String(e), 502)
    }
  }
  return found as Found[]
}

/**
 * One user's owned games from BGG, for /api/bgg and the MCP tool. One BGG import per user per hour, whoever asks:
 * a cached answer costs nothing. Else the visitor limit and the site's BGG budget apply.
 */
async function bggCollection(user: string, req: Request, env: Env, ctx: Ctx): Promise<Collection> {
  if (!/^[\w .-]{1,40}$/.test(user)) throw new Refused('Type a BGG username.', 400)
  const cache = (caches as unknown as { default: Cache }).default
  // BGG usernames ignore case.
  const key = new Request(`${new URL(req.url).origin}/api/bgg?user=${encodeURIComponent(user.toLowerCase())}`)
  const hit = await cache.match(key)
  if (hit) return hit.json()
  const get = await bggAccess(req, env)
  try {
    // ponytail: one Worker request makes one BGG request per 20 games. Very large collections can pass the
    // Workers limit on requests (50 on the free plan): about 800 games.
    const games = await readCollection(user, get)
    const sized = games.filter((g) => g.mine ?? g.common)
    const tsv = ['bgg_id\tname\tsize_in\tbase_id\tversions_with_size\tcolor',
      ...sized.map((g) => [g.id, g.name, g.mine ?? g.common, g.baseId, g.versions, ''].join('\t'))].join('\n')
    const body: Collection = { user, tsv, missing: games.filter((g) => !(g.mine ?? g.common)).map((g) => g.name) }
    ctx.waitUntil(cache.put(key, json(body, 200, 'public, max-age=3600')))
    return body
  } catch (e) {
    throw e instanceof Refused ? e : new Refused(e instanceof Error ? e.message : String(e), 502)
  }
}

export default {
  async fetch(req: Request, env: Env, ctx: Ctx): Promise<Response> {
    const url = new URL(req.url)
    // Google Search Console checks that this file exists, to prove that the site is ours.
    if (url.pathname === `/${GOOGLE}.html`) return new Response(`google-site-verification: ${GOOGLE}.html`, { headers: { 'content-type': 'text/html' } })
    if (url.pathname === '/mcp') return mcp(req, { collection: (user) => bggCollection(user, req, env, ctx), sizes: (names) => findSizes(names, req, env, ctx) })
    if (url.pathname !== '/api/bgg') return json({ error: 'Not found' }, 404)
    const user = url.searchParams.get('user')?.trim() ?? ''
    if (!/^[\w .-]{1,40}$/.test(user)) return json({ error: 'Type a BGG username.' }, 400)
    if (!fromSite(req)) return json({ error: 'Only Snug can use this route.' }, 403)
    if (!(await human(req, env))) return json({ error: 'The check that you are a person failed. Try again.' }, 403)
    try {
      return json(await bggCollection(user, req, env, ctx), 200, 'public, max-age=3600')
    } catch (e) {
      const r = e as Refused
      return json({ error: r.message }, r.status ?? 502)
    }
  },
}
