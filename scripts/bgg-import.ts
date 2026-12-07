// Reads a BGG user's owned games and their box sizes from the BGG XML API, and writes data/<user>-sizes.tsv.
// Usage: node scripts/bgg-import.ts [username]   (needs BGG_TOKEN in .env.local)
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'

process.loadEnvFile('.env.local')
const user = process.argv[2] ?? 'jerblob'
const API = 'https://boardgamegeek.com/xmlapi2'
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

async function get(path: string): Promise<string> {
  for (let attempt = 0; attempt < 10; attempt++) {
    const res = await fetch(API + path, { headers: { Authorization: `Bearer ${process.env.BGG_TOKEN}` } })
    // 202: BGG queued the request. 429: too many requests. Wait and ask again.
    if (res.status === 202 || res.status === 429) { await sleep(3000 * (attempt + 1)); continue }
    if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`)
    return res.text()
  }
  throw new Error(`${path}: BGG did not answer in time`)
}

// ponytail: regex over BGG's flat, regular XML. Use an XML parser if BGG changes the format.
const attr = (xml: string, tag: string, name = 'value') => xml.match(new RegExp(`<${tag}\\b[^>]*\\b${name}="([^"]*)"`))?.[1]
const unescape = (s: string) => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#039;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')
const blocks = (xml: string, open: RegExp, close: string) =>
  xml.split(open).slice(1).map((s) => s.slice(0, s.indexOf(close)))

const out = `data/${user}-sizes.tsv`
// Sizes already in the file: an earlier pick or a hand-measured fix. Keep them.
const old = existsSync(out) ? readFileSync(out, 'utf8').trim().split('\n').slice(1).map((l) => l.split('\t')) : []
const known = new Map(old.map(([id, , size]) => [id, size]))
// Colors already in the file: an earlier pick or a hand-typed fix. Keep them.
const knownColor = new Map(old.filter((r) => r[5]).map((r) => [r[0], r[5]]))
const tmp = mkdtempSync(`${tmpdir()}/snug-`)

/** The background color of the cover: the most common color in a ring along its edges, where the background usually shows. */
async function coverColor(url: string): Promise<string> {
  const res = await fetch(url)
  if (!res.ok) return ''
  writeFileSync(`${tmp}/c.jpg`, Buffer.from(await res.arrayBuffer()))
  // ponytail: sips is macOS only. Use sharp on other systems.
  execFileSync('sips', ['-s', 'format', 'bmp', '-z', '24', '24', `${tmp}/c.jpg`, '--out', `${tmp}/c.bmp`], { stdio: 'ignore' })
  const bmp = readFileSync(`${tmp}/c.bmp`)
  const start = bmp.readUInt32LE(10), w = bmp.readInt32LE(18), h = Math.abs(bmp.readInt32LE(22)), row = Math.ceil((w * 3) / 4) * 4
  const RING = 3 // pixels of the 24 × 24 image
  // Group similar colors: 8 levels for each channel.
  const bins = new Map<number, { n: number; r: number; g: number; b: number }>()
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      if (x >= RING && x < w - RING && y >= RING && y < h - RING) continue
      const i = start + y * row + x * 3
      const [b, g, r] = [bmp[i], bmp[i + 1], bmp[i + 2]]
      const key = ((r >> 5) << 6) | ((g >> 5) << 3) | (b >> 5)
      const bin = bins.get(key) ?? { n: 0, r: 0, g: 0, b: 0 }
      bin.n++; bin.r += r; bin.g += g; bin.b += b
      bins.set(key, bin)
    }
  const top = [...bins.values()].sort((a, b) => b.n - a.n)[0]
  const [r, g, b] = [top.r, top.g, top.b].map((v) => v / top.n)
  return '#' + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')
}
const size3 = (xml: string) => {
  const s = ['width', 'length', 'depth'].map((k) => Number(attr(xml, k) ?? 0))
  return s.every((n) => n > 0) ? s.map((n) => n.toFixed(2)).join('x') : undefined
}

const collection = await get(`/collection?username=${encodeURIComponent(user)}&own=1&version=1`)
const owned = blocks(collection, /<item\b/, '</item>').map((x) => ({
  id: attr('<item' + x, 'item', 'objectid')!,
  name: unescape(x.match(/<name[^>]*>([^<]*)<\/name>/)![1]),
  // The version the user marked as theirs on BGG, if any.
  mine: x.includes('<version>') ? size3(x.slice(x.indexOf('<version>'))) : undefined,
}))
// Two copies of one game are one row: the shelves plan one box per game.
// ponytail: add a copies column if you ever keep two boxes of the same game.
for (let i = owned.length - 1; i >= 0; i--) if (owned.findIndex((g) => g.id === owned[i].id) < i) owned.splice(i, 1)
const ownedIds = new Set(owned.map((g) => g.id))
console.log(`${owned.length} owned items`)

const rows: string[] = []
for (let i = 0; i < owned.length; i += 20) {
  const batch = owned.slice(i, i + 20)
  const xml = await get(`/thing?id=${batch.map((g) => g.id).join(',')}&versions=1`)
  for (const thing of blocks(xml, /<item type="boardgame(?:expansion)?"/, '</versions>')) {
    const id = thing.match(/^\s*id="(\d+)"/)![1]
    const game = batch.find((g) => g.id === id)!
    // Base game: an inbound expansion link from an owned game.
    const base = [...thing.matchAll(/<link type="boardgameexpansion" id="(\d+)"[^>]*inbound="true"/g)]
      .map((m) => m[1]).find((b) => ownedIds.has(b))
      // Fallback: the owned game whose name starts this name, for example a base game that BGG links to an older edition.
      ?? owned.filter((g) => g.id !== id && game.name.startsWith(g.name + ' ')).sort((x, y) => y.name.length - x.name.length)[0]?.id
      ?? ''
    const sizes = blocks(thing, /<item type="boardgameversion"/, '</item>').map(size3).filter((s) => s !== undefined)
    const versions = (thing.match(/<item type="boardgameversion"/g) ?? []).length
    const counts = new Map<string, number>()
    for (const s of sizes) counts.set(s, (counts.get(s) ?? 0) + 1)
    // Order: the user's own version, the size already in the file, then the most common size.
    const size = game.mine ?? known.get(id) ?? [...counts].sort((a, b) => b[1] - a[1])[0]?.[0]
    if (!size) { console.warn(`no box size: ${game.name} (${id})`); continue }
    const thumb = thing.match(/<thumbnail>([^<]*)<\/thumbnail>/)?.[1]
    const color = knownColor.get(id) ?? (thumb ? await coverColor(unescape(thumb.trim())) : '')
    rows.push([id, game.name, size, base, `${sizes.length}/${versions}`, color].join('\t'))
  }
  await sleep(1000)
}

rows.sort((a, b) => a.split('\t')[1].localeCompare(b.split('\t')[1]))
rmSync(tmp, { recursive: true })
writeFileSync(out, ['bgg_id\tname\tsize_in\tbase_id\tversions_with_size\tcolor', ...rows].join('\n') + '\n')
console.log(`wrote ${rows.length} games to ${out}`)
