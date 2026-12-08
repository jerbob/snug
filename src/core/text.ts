import { type CollectionConfig, cubeId, KALLAX, type ShelfConfig } from './data'
import type { Dims, Game } from './types'

// A plan as text (JSON), for people and AI chat apps. public/llms.txt describes it. Sizes are in cm.

export interface TextShelf { name?: string; rows: number; cols: number; cube?: Dims; stack?: number }
/** A cube: shelving unit (1 is the first in "shelves"), row from the top, column from the left. All count from 1. */
export interface TextCube { shelf?: number; row: number; col: number }
export interface TextGame { name: string; size?: Dims; expands?: string; bggId?: string; color?: string; excluded?: boolean; cube?: TextCube }
export interface TextPlan { snug: 1; shelves?: TextShelf[]; standHeight?: number; wallGap?: number; games: TextGame[] }

/** The current configuration as text. */
export function writePlan(shelf: ShelfConfig, games: (Game & { excluded?: boolean })[]): string {
  const nameOf = new Map(games.map((g) => [g.id, g.name]))
  const where = (id?: string): TextCube | undefined => {
    for (const [i, u] of shelf.units.entries())
      for (let row = 0; row < u.rows; row++) for (let col = 0; col < u.cols; col++)
        if (cubeId(u.id, row, col) === id) return { shelf: i + 1, row: row + 1, col: col + 1 }
  }
  const r = (n: number) => Math.round(n * 10) / 10
  const plan: TextPlan = {
    snug: 1,
    shelves: shelf.units.map((u) => ({ name: u.name, rows: u.rows, cols: u.cols, cube: [u.cube.w, u.cube.h, u.cube.d], stack: u.stack })),
    standHeight: shelf.standHeight, wallGap: shelf.wallGap,
    games: games.map((g) => ({
      name: g.name, size: g.dims.map(r) as Dims,
      ...(g.baseId && nameOf.has(g.baseId) ? { expands: nameOf.get(g.baseId) } : {}),
      ...(/^\d+$/.test(g.id) ? { bggId: g.id } : {}), ...(g.color ? { color: g.color } : {}), ...(g.excluded ? { excluded: true } : {}),
      ...(where(g.cube) ? { cube: where(g.cube) } : {}),
    })),
  }
  return JSON.stringify(plan, null, 1)
}

const num = (v: unknown, lo: number, hi: number) => typeof v === 'number' && v >= lo && v <= hi
const size = (v: unknown): v is Dims => Array.isArray(v) && v.length === 3 && v.every((x) => num(x, 0.5, 200))

/**
 * Reads a plan from text. A game with no size gets the size of a known game with the same name, else it goes in `missing`.
 * Throws an Error with a plain-English message for text that it cannot use.
 */
export function readPlan(text: string, known: Game[], current: ShelfConfig): { shelf: ShelfConfig; collection: CollectionConfig; missing: string[] } {
  let p: TextPlan
  // AI chat apps often wrap the text in ``` fences or add a sentence: read from the first { to the last }.
  try { p = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)) } catch { throw new Error('This is not a Snug plan: the text must be JSON, as https://snug.jerbob.me/llms.txt shows.') }
  if (!p || !Array.isArray(p.games)) throw new Error('The plan has no "games" list.')
  if (p.games.length > 2000) throw new Error('The plan has more than 2000 games.')
  if (p.shelves && (!Array.isArray(p.shelves) || p.shelves.length < 1 || p.shelves.length > 20)) throw new Error('"shelves" must list 1 to 20 shelving units.')

  const units = p.shelves?.map((s, i) => {
    if (!num(s.rows, 1, 10) || !num(s.cols, 1, 10) || !Number.isInteger(s.rows) || !Number.isInteger(s.cols)) throw new Error(`Shelving unit ${i + 1} needs "rows" and "cols" from 1 to 10.`)
    if (s.cube !== undefined && !size(s.cube)) throw new Error(`Shelving unit ${i + 1}: "cube" must be [width, height, depth] in cm.`)
    const [w, h, d] = s.cube ?? [KALLAX.w, KALLAX.h, KALLAX.d]
    return { id: `u${i + 1}`, name: String(s.name ?? `Kallax ${s.cols}×${s.rows}`).slice(0, 60), rows: s.rows, cols: s.cols, cube: { w, h, d }, stack: num(s.stack, 0, 20) ? Math.floor(s.stack!) : 0 }
  })
  const shelf: ShelfConfig = {
    units: units ?? current.units,
    standHeight: num(p.standHeight, 0, 200) ? p.standHeight! : current.standHeight,
    wallGap: num(p.wallGap, 0, 50) ? p.wallGap! : current.wallGap,
  }

  const byName = new Map(known.map((g) => [g.name.toLowerCase(), g]))
  const missing: string[] = []
  const games: (Game & { excluded?: boolean })[] = []
  const ids = new Set<string>()
  p.games.forEach((g, i) => {
    if (!g || typeof g.name !== 'string' || !g.name.trim()) throw new Error(`Game ${i + 1} has no name.`)
    const name = g.name.trim().slice(0, 120)
    if (g.size !== undefined && !size(g.size)) throw new Error(`${name}: "size" must be the three sides of the box in cm, such as [29.6, 29.6, 7.1].`)
    let cube: string | undefined
    if (g.cube !== undefined) {
      const { shelf: n = 1, row, col } = g.cube ?? {}
      const u = shelf.units[n - 1]
      if (!u || !Number.isInteger(row) || !Number.isInteger(col) || row < 1 || col < 1 || row > u.rows || col > u.cols) throw new Error(`${name}: "cube" must name a cube of the shelves, such as { "shelf": 1, "row": 1, "col": 2 }.`)
      cube = cubeId(u.id, row - 1, col - 1)
    }
    const dims = g.size ?? byName.get(name.toLowerCase())?.dims
    if (!dims) { missing.push(name); return }
    let id = typeof g.bggId === 'string' && /^\d{1,9}$/.test(g.bggId) ? g.bggId : `text-${i + 1}`
    if (ids.has(id)) id = `text-${i + 1}`
    ids.add(id)
    games.push({ id, name, dims: [...dims] as Dims, ...(typeof g.color === 'string' && /^#[0-9a-f]{6}$/i.test(g.color) ? { color: g.color } : {}), ...(g.excluded === true ? { excluded: true } : {}), ...(cube ? { cube } : {}),
      ...(typeof g.expands === 'string' ? { baseId: g.expands } : {}) })
  })
  // "expands" names the base game: swap the name for its id. An unknown base game is ignored.
  const idOf = new Map(games.map((g) => [g.name.toLowerCase(), g.id]))
  for (const g of games) if (g.baseId) { const id = idOf.get(g.baseId.toLowerCase()); if (id && id !== g.id) g.baseId = id; else delete g.baseId }
  if (!games.length) throw new Error('The plan has no game with a box size.')
  // The games replace the collection. `text` marks it, so the built-in collection does not come back.
  return { shelf, collection: { edits: {}, added: games, text: true }, missing }
}
