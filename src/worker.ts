// The Cloudflare Worker for snug.jerbob.me. It serves /api/bgg?user=<name>: that user's owned games from BGG, as the
// same TSV that the built-in collection uses. It also serves /mcp, an MCP server for AI apps (src/mcp.ts). Everything else is a static file, served before
// the Worker runs (runWorkerFirst in cloudflare.config.ts).
// The BGG token is the Worker secret BGG_TOKEN. In development, Vite reads it from .env.local.
// Only Snug's own pages may use /api/bgg: the browser's Sec-Fetch-Site header, then a Cloudflare Turnstile token that proves
// a person in a browser (secret TURNSTILE_SECRET). /mcp is open to AI apps, so the BGG cache and limits below
// guard both routes. The D1 database GAMES keeps public facts about games (src/games.ts): BGG is asked only for new
// or old facts, and /api/games gives pages what a short link leaves out.
import { bggGet, fetchThings, formatGenres, readCollection } from "./core/bgg";
import type { Known } from "./core/link";
import {
  type D1,
  findGame,
  saveThings,
  storedThings,
  thingLoader,
} from "./games";
import { mcp } from "./mcp";

interface Env {
  BGG_TOKEN: string;
  /** Checks Turnstile tokens. In development, .env.local holds Cloudflare's test secret, which passes every token. */
  TURNSTILE_SECRET: string;
  /** At most VISITOR_LIMIT lookups a minute from one visitor (IP address), in each Cloudflare location. */
  VISITOR_LIMIT: { limit(o: { key: string }): Promise<{ success: boolean }> };
  /** The one BggBudget object: a strict limit on requests to BGG for the whole site. */
  BGG_BUDGET: {
    idFromName(name: string): unknown;
    get(id: unknown): { fetch(url: string): Promise<Response> };
  };
  /** Public facts about BGG games: migrations/. */
  GAMES: D1;
}

/** Requests to BGG for the whole site, across all visitors and all Cloudflare locations. */
// 10 a minute on average: enough for a few photos of 50 new games an hour. BGG slows Snug down with 202 and 429
// answers before anything worse, and bggGet waits for those.
const BUDGET = [
  { ms: 3600_000, max: 600, name: "hour" },
  { ms: 86400_000, max: 3000, name: "day" },
];

/**
 * A Durable Object: one instance for the whole site, so its count is exact. Each call to /take uses one request to
 * BGG from the budget, or answers 429 when the hour's or the day's budget is used up.
 */
export class BggBudget {
  constructor(
    private ctx: {
      storage: {
        get<T>(k: string): Promise<T | undefined>;
        put(k: string, v: unknown): Promise<void>;
      };
    },
  ) {}
  async fetch(): Promise<Response> {
    const now = Date.now();
    // The times of the requests in the last day. At most 500, so one stored list is enough.
    const times = (
      (await this.ctx.storage.get<number[]>("times")) ?? []
    ).filter((t) => now - t < 86400_000);
    const full = BUDGET.find(
      (b) => times.filter((t) => now - t < b.ms).length >= b.max,
    );
    if (full) return new Response(full.name, { status: 429 });
    times.push(now);
    await this.ctx.storage.put("times", times);
    return new Response("ok");
  }
}

/** Games without genres that one /api/games request reads from BGG again: 5 BGG requests of 20 games. */
const GENRE_READS = 100;

const GOOGLE = "googledf72502e776b8fbe";

/** The request comes from a page on this site. Browsers set these headers, so other websites cannot fake them. */
function fromSite(req: Request): boolean {
  const site = req.headers.get("sec-fetch-site");
  if (site) return site === "same-origin";
  // Older browsers send no Sec-Fetch-Site: check the page that asked instead.
  const from = req.headers.get("origin") ?? req.headers.get("referer");
  try {
    return !!from && new URL(from).host === new URL(req.url).host;
  } catch {
    return false;
  }
}

/** Cloudflare confirms that the Turnstile token is new and was made on this site. */
async function human(req: Request, env: Env): Promise<boolean> {
  const token = req.headers.get("x-turnstile");
  if (!token) return false;
  const form = new FormData();
  form.append("secret", env.TURNSTILE_SECRET);
  form.append("response", token);
  form.append("remoteip", req.headers.get("cf-connecting-ip") ?? "");
  const res = await fetch(
    "https://challenges.cloudflare.com/turnstile/v0/siteverify",
    { method: "POST", body: form },
  );
  const out = (await res.json().catch(() => ({}))) as {
    success?: boolean;
    hostname?: string;
  };
  // Cloudflare's test secret (development only) answers for "example.com".
  const test = env.TURNSTILE_SECRET.startsWith(
    "1x0000000000000000000000000000000",
  );
  return !!out.success && (out.hostname === new URL(req.url).hostname || test);
}

const json = (body: unknown, status = 200, cache = "no-store") =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": cache },
  });

type Ctx = { waitUntil(p: Promise<unknown>): void };
interface Collection {
  user: string;
  tsv: string;
  missing: string[];
}
/** A message for the person, with the HTTP status that goes with it. */
class Refused extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

/**
 * BGG requests for one lookup: after the visitor limit, and each one from the site's BGG budget. The limit applies
 * at the first request, so a lookup that D1 answers costs nothing.
 */
function bggAccess(req: Request, env: Env): (path: string) => Promise<string> {
  let get: Promise<(path: string) => Promise<string>> | undefined;
  return (path) => (get ??= bggStart(req, env)).then((g) => g(path));
}

async function bggStart(req: Request, env: Env) {
  const ip = req.headers.get("cf-connecting-ip") ?? "unknown";
  if (!(await env.VISITOR_LIMIT.limit({ key: ip })).success)
    throw new Refused(
      "Too many BGG lookups from you in the last minute. Wait a minute, then try again.",
      429,
    );
  const budget = env.BGG_BUDGET.get(env.BGG_BUDGET.idFromName("bgg"));
  return bggGet(env.BGG_TOKEN, async () => {
    const res = await budget.fetch("https://budget/take");
    if (res.status === 429)
      throw new Refused(
        `Snug has used its BGG budget for this ${await res.text()}. Try again later.`,
        429,
      );
  });
}

/** What BGG knows about a game name: its name and id on BGG, and the most common box size in inches. */
export interface Found {
  asked: string;
  name?: string;
  bggId?: string;
  size_in?: string;
}

/** Box sizes by game name, for people without a BGG account (the MCP tool). D1 keeps each answer (src/games.ts). */
async function findSizes(
  names: string[],
  req: Request,
  env: Env,
  ctx: Ctx,
): Promise<Found[]> {
  const get = bggAccess(req, env);
  try {
    const ids: (string | null)[] = [];
    for (const n of names) ids.push(await findGame(env.GAMES, n, get, ctx));
    const things = new Map(
      (
        await thingLoader(
          env.GAMES,
          get,
          ctx,
        )(ids.filter((id): id is string => !!id))
      ).map((t) => [t.id, t]),
    );
    return names.map((asked, i) => {
      const t = things.get(ids[i] ?? "");
      return {
        asked,
        ...(t ? { name: t.name, bggId: t.id } : {}),
        ...(t?.common ? { size_in: t.common } : {}),
      };
    });
  } catch (e) {
    throw e instanceof Refused
      ? e
      : new Refused(e instanceof Error ? e.message : String(e), 502);
  }
}

/**
 * Facts for a plan's games, for make_snug_link: the BGG id of each name, and the facts of each id. From D1, else
 * BGG. When the BGG budget or the visitor limit runs out, the rest is what D1 already has.
 */
async function lookup(
  names: string[],
  ids: string[],
  req: Request,
  env: Env,
  ctx: Ctx,
): Promise<{
  found: Record<string, string | null>;
  things: Known[];
  short: boolean;
}> {
  const get = bggAccess(req, env);
  const found: Record<string, string | null> = {};
  let short = false;
  for (const n of names) {
    try {
      found[n.toLowerCase()] = await findGame(env.GAMES, n, get, ctx);
    } catch {
      short = true;
      break;
    }
  }
  const all = [
    ...new Set([
      ...ids,
      ...Object.values(found).filter((id): id is string => !!id),
    ]),
  ];
  let things;
  try {
    things = await thingLoader(env.GAMES, get, ctx)(all);
  } catch {
    short = true;
    things = await storedThings(env.GAMES, all);
  }
  return {
    found,
    things: things.map((t) => ({
      id: t.id,
      name: t.name,
      ...(t.common ? { common: t.common } : {}),
      editions: t.editions.map(({ id, size }) => ({ id, size })),
    })),
    short,
  };
}

/**
 * What D1 knows about these games, by BGG ids or by link codes, for links. Any age: a link must open for as long as
 * the store has the game. `assign` gives a code to each known game that has none (migrations/0002_codes.sql).
 * With `get`, games stored before Snug read genres are read from BGG again, up to GENRE_READS of them, so that the
 * page always gets genres. If BGG does not answer, they come without genres.
 */
async function known(
  env: Env,
  q: { ids?: string[]; codes?: number[]; assign?: boolean },
  get?: (path: string) => Promise<string>,
  ctx?: Ctx,
): Promise<Known[]> {
  const db = env.GAMES;
  let ids = q.ids ?? [];
  if (q.codes?.length)
    ids = (
      await db
        .prepare(
          "SELECT game_id FROM codes WHERE n IN (SELECT value FROM json_each(?1))",
        )
        .bind(JSON.stringify(q.codes))
        .all<{ game_id: string }>()
    ).results.map((r) => r.game_id);
  if (!ids.length) return [];
  const list = JSON.stringify([...new Set(ids)]);
  if (q.assign)
    await db
      .prepare(
        "INSERT OR IGNORE INTO codes (game_id) SELECT id FROM games WHERE id IN (SELECT value FROM json_each(?1))",
      )
      .bind(list)
      .run();
  const { results } = await db
    .prepare(
      "SELECT n, game_id FROM codes WHERE game_id IN (SELECT value FROM json_each(?1))",
    )
    .bind(list)
    .all<{ n: number; game_id: string }>();
  const code = new Map(results.map((r) => [r.game_id, r.n]));
  let things = await storedThings(db, ids);
  const old = things
    .filter((t) => !t.genres)
    .map((t) => t.id)
    .slice(0, GENRE_READS);
  if (get && ctx && old.length) {
    try {
      const read = new Map((await fetchThings(old, get)).map((t) => [t.id, t]));
      ctx.waitUntil(saveThings(db, [...read.values()]));
      things = things.map((t) => read.get(t.id) ?? t);
    } catch {
      /* the stored facts, without genres */
    }
  }
  return things.map((t) => ({
    id: t.id,
    name: t.name,
    ...(t.common ? { common: t.common } : {}),
    editions: t.editions.map(({ id, size }) => ({ id, size })),
    ...(code.has(t.id) ? { code: code.get(t.id) } : {}),
    ...(t.genres ? { genres: t.genres } : {}),
  }));
}

/**
 * One user's owned games from BGG, for /api/bgg and the MCP tool. One BGG import per user per hour, whoever asks:
 * a cached answer costs nothing. Else the visitor limit and the site's BGG budget apply.
 */
async function bggCollection(
  user: string,
  req: Request,
  env: Env,
  ctx: Ctx,
): Promise<Collection> {
  if (!/^[\w .-]{1,40}$/.test(user))
    throw new Refused("Type a BGG username.", 400);
  const cache = (caches as unknown as { default: Cache }).default;
  // BGG usernames ignore case.
  const key = new Request(
    `${new URL(req.url).origin}/api/bgg?user=${encodeURIComponent(user.toLowerCase())}`,
  );
  const hit = await cache.match(key);
  if (hit) return hit.json();
  const get = bggAccess(req, env);
  try {
    // ponytail: one Worker request makes one BGG request per 20 games. Very large collections can pass the
    // Workers limit on requests (50 on the free plan): about 800 games.
    const games = await readCollection(
      user,
      get,
      thingLoader(env.GAMES, get, ctx),
    );
    const sized = games.filter((g) => g.mine ?? g.common);
    const tsv = [
      "bgg_id\tname\tsize_in\tbase_id\tversions_with_size\tcolor\tgenres",
      ...sized.map((g) =>
        [
          g.id,
          g.name,
          g.mine ?? g.common,
          g.baseId,
          g.versions,
          "",
          g.genres?.length ? formatGenres(g.genres) : "",
        ]
          .join("\t")
          .replace(/\t+$/, ""),
      ),
    ].join("\n");
    const body: Collection = {
      user,
      tsv,
      missing: games.filter((g) => !(g.mine ?? g.common)).map((g) => g.name),
    };
    ctx.waitUntil(cache.put(key, json(body, 200, "public, max-age=3600")));
    return body;
  } catch (e) {
    throw e instanceof Refused
      ? e
      : new Refused(e instanceof Error ? e.message : String(e), 502);
  }
}

export default {
  async fetch(req: Request, env: Env, ctx: Ctx): Promise<Response> {
    const url = new URL(req.url);
    // Google Search Console checks that this file exists, to prove that the site is ours.
    if (url.pathname === `/${GOOGLE}.html`)
      return new Response(`google-site-verification: ${GOOGLE}.html`, {
        headers: { "content-type": "text/html" },
      });
    if (url.pathname === "/mcp")
      return mcp(req, {
        collection: (user) => bggCollection(user, req, env, ctx),
        sizes: (names) => findSizes(names, req, env, ctx),
        known: (q) => known(env, q),
        lookup: (names, ids) => lookup(names, ids, req, env, ctx),
      });
    // Facts that links leave out: POST { ids: [BGG ids] } or { codes: [link codes] }, and "assign": true to give codes.
    // Only D1, never BGG.
    if (url.pathname === "/api/games") {
      if (req.method !== "POST")
        return json(
          { error: 'Send POST { "ids": [...] } or { "codes": [...] }.' },
          405,
        );
      if (!fromSite(req))
        return json({ error: "Only Snug can use this route." }, 403);
      const q = ((await req.json().catch(() => null)) ?? {}) as {
        ids?: unknown;
        codes?: unknown;
        assign?: unknown;
      };
      const ids = q.ids ?? [],
        codes = q.codes ?? [];
      if (
        !Array.isArray(ids) ||
        !Array.isArray(codes) ||
        ids.length + codes.length > 2000 ||
        !ids.every((id) => typeof id === "string" && /^\d{1,9}$/.test(id)) ||
        !codes.every((n) => Number.isInteger(n) && n > 0)
      )
        return json({ error: "Send up to 2000 BGG ids or codes." }, 400);
      return json({
        games: await known(
          env,
          { ids, codes, assign: q.assign === true },
          bggAccess(req, env),
          ctx,
        ),
      });
    }
    if (url.pathname !== "/api/bgg") return json({ error: "Not found" }, 404);
    const user = url.searchParams.get("user")?.trim() ?? "";
    if (!/^[\w .-]{1,40}$/.test(user))
      return json({ error: "Type a BGG username." }, 400);
    if (!fromSite(req))
      return json({ error: "Only Snug can use this route." }, 403);
    if (!(await human(req, env)))
      return json(
        { error: "The check that you are a person failed. Try again." },
        403,
      );
    try {
      return json(
        await bggCollection(user, req, env, ctx),
        200,
        "public, max-age=3600",
      );
    } catch (e) {
      const r = e as Refused;
      return json({ error: r.message }, r.status ?? 502);
    }
  },
};
