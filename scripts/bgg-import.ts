// Reads a BGG user's owned games and their box sizes from the BGG XML API, and writes data/<user>-sizes.tsv.
// Usage: node scripts/bgg-import.ts [username]   (needs BGG_TOKEN in .env.local)
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'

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
const known = new Map(existsSync(out)
  ? readFileSync(out, 'utf8').trim().split('\n').slice(1).map((l) => l.split('\t')).map(([id, , size]) => [id, size])
  : [])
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
const ownedIds = new Set(owned.map((g) => g.id))
console.log(`${owned.length} owned items`)

const rows: string[] = []
const covers: [string, string][] = [] // [id, image URL]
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
    const image = thing.match(/<image>([^<]*)<\/image>/)?.[1]
    if (image) covers.push([id, unescape(image.trim())])
    if (!size) { console.warn(`no box size: ${game.name} (${id})`); continue }
    rows.push([id, game.name, size, base, `${sizes.length}/${versions}`].join('\t'))
  }
  await sleep(1000)
}

rows.sort((a, b) => a.split('\t')[1].localeCompare(b.split('\t')[1]))
writeFileSync(out, ['bgg_id\tname\tsize_in\tbase_id\tversions_with_size', ...rows].join('\n') + '\n')
console.log(`wrote ${rows.length} games to ${out}`)

// Box covers for the 3D view. BGG's image server sends no CORS header, so WebGL cannot load them from there.
// The covers are box art, so git ignores the folder.
const dir = 'src/assets/covers'
mkdirSync(dir, { recursive: true })
let fetched = 0
for (const [id, url] of covers) {
  const file = `${dir}/${id}.jpg`
  if (existsSync(file)) continue
  const res = await fetch(url)
  if (!res.ok) { console.warn(`no cover: ${id} (HTTP ${res.status})`); continue }
  writeFileSync(file, Buffer.from(await res.arrayBuffer()))
  // ponytail: sips is macOS only. Use sharp or ImageMagick on other systems.
  execFileSync('sips', ['-s', 'format', 'jpeg', '-Z', '512', file, '--out', file], { stdio: 'ignore' })
  fetched++
}
console.log(`covers: ${fetched} new, ${covers.length} in all, in ${dir}`)
