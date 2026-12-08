// Reads a BGG user's owned games and their box sizes from the BGG XML API.
// Used by scripts/bgg-import.ts (writes the default collection) and by the Worker (/api/bgg, for other users).

export const BGG_API = 'https://boardgamegeek.com/xmlapi2'

export interface BggGame {
  id: string
  name: string
  /** Box size in inches, "WxLxD": the version that the user marked as theirs on BGG. */
  mine?: string
  /** Box size in inches: the most common size among the game's versions. */
  common?: string
  /** An owned game that this game expands, or ''. */
  baseId: string
  /** Versions with a size / all versions, for example "3/7". */
  versions: string
  thumb?: string
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/**
 * A BGG API request with the token. Waits and asks again while BGG queues the request (202) or limits the rate (429).
 * `before` runs before each request to BGG, retries included: it throws to stop, for example when a budget is used up.
 */
export function bggGet(token: string, before?: () => Promise<void>) {
  return async (path: string): Promise<string> => {
    for (let attempt = 0; attempt < 6; attempt++) {
      await before?.()
      const res = await fetch(BGG_API + path, { headers: { Authorization: `Bearer ${token}` } })
      if (res.status === 202 || res.status === 429) { await sleep(2000 * (attempt + 1)); continue }
      if (!res.ok) throw new Error(`BGG answered HTTP ${res.status}`)
      return res.text()
    }
    throw new Error('BGG did not answer in time. Try again in a minute.')
  }
}

// ponytail: regex over BGG's flat, regular XML. Use an XML parser if BGG changes the format.
const attr = (xml: string, tag: string, name = 'value') => xml.match(new RegExp(`<${tag}\\b[^>]*\\b${name}="([^"]*)"`))?.[1]
export const unescape = (s: string) => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#039;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')
const blocks = (xml: string, open: RegExp, close: string) =>
  xml.split(open).slice(1).map((s) => s.slice(0, s.indexOf(close)))
const size3 = (xml: string) => {
  const s = ['width', 'length', 'depth'].map((k) => Number(attr(xml, k) ?? 0))
  return s.every((n) => n > 0) ? s.map((n) => n.toFixed(2)).join('x') : undefined
}

/** The user's owned games, with their box sizes. A game with no size on BGG has neither mine nor common. */
export async function readCollection(user: string, get: (path: string) => Promise<string>): Promise<BggGame[]> {
  const collection = await get(`/collection?username=${encodeURIComponent(user)}&own=1&version=1`)
  // An unknown user: <errors><error><message>Invalid username specified</message></error></errors>
  const error = collection.match(/<error>\s*<message>([^<]*)/)?.[1]
  if (error) throw new Error(unescape(error))
  const owned = blocks(collection, /<item\b/, '</item>').map((x) => ({
    id: attr('<item' + x, 'item', 'objectid')!,
    name: unescape(x.match(/<name[^>]*>([^<]*)<\/name>/)![1]),
    mine: x.includes('<version>') ? size3(x.slice(x.indexOf('<version>'))) : undefined,
  }))
  // Two copies of one game are one row: the shelves plan one box per game.
  // ponytail: add a copies column if anyone keeps two boxes of the same game.
  for (let i = owned.length - 1; i >= 0; i--) if (owned.findIndex((g) => g.id === owned[i].id) < i) owned.splice(i, 1)
  return readThings(owned, get)
}

/** Box sizes and base games of these BGG games. An expansion's base game is one of these games, or ''. */
export async function readThings(owned: { id: string; name: string; mine?: string }[], get: (path: string) => Promise<string>): Promise<BggGame[]> {
  const ownedIds = new Set(owned.map((g) => g.id))
  const games: BggGame[] = []
  // BGG answers at most 20 games per request.
  for (let i = 0; i < owned.length; i += 20) {
    if (i > 0) await sleep(1000)
    const batch = owned.slice(i, i + 20)
    const xml = await get(`/thing?id=${batch.map((g) => g.id).join(',')}&versions=1`)
    for (const thing of blocks(xml, /<item type="boardgame(?:expansion)?"/, '</versions>')) {
      const id = thing.match(/^\s*id="(\d+)"/)![1]
      const game = batch.find((g) => g.id === id)
      if (!game) continue
      // Base game: an inbound expansion link from an owned game.
      const baseId = [...thing.matchAll(/<link type="boardgameexpansion" id="(\d+)"[^>]*inbound="true"/g)]
        .map((m) => m[1]).find((b) => ownedIds.has(b))
        // Fallback: the owned game whose name starts this name, for example a base game that BGG links to an older edition.
        ?? owned.filter((g) => g.id !== id && game.name.startsWith(g.name + ' ')).sort((x, y) => y.name.length - x.name.length)[0]?.id
        ?? ''
      const sizes = blocks(thing, /<item type="boardgameversion"/, '</item>').map(size3).filter((s) => s !== undefined)
      const counts = new Map<string, number>()
      for (const s of sizes) counts.set(s, (counts.get(s) ?? 0) + 1)
      const thumb = thing.match(/<thumbnail>([^<]*)<\/thumbnail>/)?.[1]
      games.push({
        id, name: game.name, mine: game.mine, baseId,
        common: [...counts].sort((a, b) => b[1] - a[1])[0]?.[0],
        versions: `${sizes.length}/${(thing.match(/<item type="boardgameversion"/g) ?? []).length}`,
        ...(thumb ? { thumb: unescape(thumb.trim()) } : {}),
      })
    }
  }
  return games
}

/**
 * The BGG game with this name: an exact match of the name first, else the closest name that contains it.
 * ponytail: among games with the same exact name (remakes, editions), the one with the lowest id. Add the year if that picks wrong.
 */
export async function searchGame(name: string, get: (path: string) => Promise<string>): Promise<{ id: string; name: string } | null> {
  const results = async (exact: boolean) => {
    const xml = await get(`/search?query=${encodeURIComponent(name)}&type=boardgame,boardgameexpansion${exact ? '&exact=1' : ''}`)
    return blocks(xml, /<item\b/, '</item>').map((x) => ({ id: attr('<item' + x, 'item', 'id')!, name: unescape(attr(x, 'name') ?? '') }))
  }
  const want = name.toLowerCase()
  const exact = (await results(true)).sort((a, b) => +a.id - +b.id)[0]
  if (exact) return exact
  const close = (await results(false)).filter((r) => r.name.toLowerCase().includes(want)).sort((a, b) => a.name.length - b.name.length || +a.id - +b.id)
  return close[0] ?? null
}
