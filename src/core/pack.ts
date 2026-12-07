import { backCube, checkBox, fitsEmptyCube, frontRow, orientations, score, standing, supporters } from './rules'
import type { Cube, Game, Layout, Orientation, Pack, PackInput, Placed, Rules, Shelf } from './types'

/** Seeded random numbers (mulberry32), so that runs repeat. */
export function rng(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Main cubes in shelf order, then the overflow cube. */
export const fillOrder = (shelf: Shelf) => [
  ...shelf.cubes.filter((c) => c.id !== shelf.overflowCubeId),
  ...shelf.cubes.filter((c) => c.id === shelf.overflowCubeId),
]

/** The lowest valid position of a box in one orientation, then the leftmost, or null. */
function firstPosition(cube: Cube, inCube: Placed[], game: Game, o: Orientation, rules: Rules): Placed | null {
  // Boxes cannot overlap: no room when the free front area is smaller than the box face.
  if (inCube.reduce((a, p) => a + p.w * p.h, 0) + o.w * o.h > cube.w * cube.h + 1e-6) return null
  const xs = new Set([0, cube.w - o.w])
  // Line up with the walls and with the edges of other boxes, on both sides.
  for (const p of inCube) { xs.add(p.x); xs.add(p.x + p.w); xs.add(p.x - o.w); xs.add(p.x + p.w - o.w) }
  const ys = [...new Set([0, ...inCube.map((p) => p.y + p.h)])].sort((a, b) => a - b)
  const sortedXs = [...xs].filter((x) => x >= 0 && x + o.w <= cube.w + 1e-6).sort((a, b) => a - b)
  for (const y of ys) {
    if (y + o.h > cube.h + 1e-6) break // ys go up
    for (const x of sortedXs) {
      // Fast reject before the full check: most spots overlap a box.
      if (inCube.some((p) => x < p.x + p.w - 1e-6 && p.x < x + o.w - 1e-6 && y < p.y + p.h - 1e-6 && p.y < y + o.h - 1e-6)) continue
      const box: Placed = { gameId: game.id, cubeId: cube.id, x, y, ...o, noStackOn: game.noStackOn }
      if (!checkBox(box, inCube, cube, rules)) return box // checkBox skips the box itself, so inCube need not hold it
    }
  }
  return null
}

/** The lowest valid spot for a game, trying orientations in the given order. */
export function placeInCube(cube: Cube, inCube: Placed[], game: Game, oris: readonly Orientation[], rules: Rules): Placed | null {
  for (const o of oris) {
    if (!fitsEmptyCube(o, cube, rules)) continue
    const p = firstPosition(cube, inCube, game, o, rules)
    if (p) return p
  }
  return null
}

function unplacedReason(game: Game, shelf: Shelf, rules: Rules): string {
  const fitsAny = shelf.cubes.some((c) => orientations(game.dims).some((o) => fitsEmptyCube(o, c, rules)))
  return fitsAny ? 'no room left' : 'too large for a cube'
}

/**
 * In a cube at the left or right side of its unit, a row of standing boxes gets shorter toward that side.
 * Only boxes that carry nothing move. A row is boxes side by side at the same height above the floor.
 * Middle cubes, and units one cube wide, keep their order. A reorder that breaks a rule is undone.
 */
export function shortOutside(layout: Layout, shelf: Shelf, rules: Rules): Layout {
  const placed = [...layout.placed]
  for (const cube of shelf.cubes) {
    const cols = shelf.units.find((u) => u.id === cube.unitId)?.cols ?? 1
    const side = cols < 2 ? 0 : cube.col === 0 ? -1 : cube.col === cols - 1 ? 1 : 0 // -1: outer side is left
    if (!side) continue
    const front = placed.filter((p) => p.cubeId === cube.id && !p.z)
    const free = front.filter((b) => standing(b) && !front.some((o) => supporters(o, front, rules).includes(b)))
    for (const y of new Set(free.map((b) => b.y))) {
      const row = free.filter((b) => b.y === y).sort((a, b) => a.x - b.x)
      // Split the row where boxes do not touch.
      const runs: Placed[][] = []
      for (const b of row) {
        const last = runs[runs.length - 1]
        if (last && Math.abs(last[last.length - 1].x + last[last.length - 1].w - b.x) < 1e-6) last.push(b)
        else runs.push([b])
      }
      for (const run of runs.filter((r) => r.length > 1)) {
        let x = run[0].x
        const moved = [...run].sort((a, b) => side * (b.h - a.h)).map((b) => { const m = { ...b, x }; x += b.w; return m })
        const others = front.filter((b) => !run.includes(b))
        const all = [...others, ...moved]
        if (moved.some((m) => checkBox(m, all, cube, rules)) || others.some((o) => checkBox(o, all, cube, rules))) continue
        for (const [i, b] of run.entries()) { placed[placed.indexOf(b)] = moved[i]; front[front.indexOf(b)] = moved[i] }
      }
    }
  }
  return { ...layout, placed }
}

/**
 * Every game must fit on the shelves, so this runs after every algorithm. Each unplaced game goes to:
 * 1. the first gap in the front row: the overflow cube first, then the other cubes;
 * 2. else the back row of a cube, behind its deepest front box, where it does not show.
 */
export function placeLeftovers(layout: Layout, shelf: Shelf, games: Game[], rules: Rules): Layout {
  if (!layout.unplaced.length) return layout
  const gameById = new Map(games.map((g) => [g.id, g]))
  const cubes = [...shelf.cubes].sort((a, b) => Number(b.id === shelf.overflowCubeId) - Number(a.id === shelf.overflowCubeId))
  const placed = [...layout.placed]
  const unplaced: Layout['unplaced'] = []
  for (const u of layout.unplaced) {
    const g = gameById.get(u.gameId)!
    let p: Placed | null = null
    for (const cube of cubes) {
      if (placed.some((b) => b.cubeId === cube.id && b.z)) continue // a deeper front box could hit the back row
      p = placeInCube(cube, frontRow(placed.filter((b) => b.cubeId === cube.id)), g, orientations(g.dims), rules)
      if (p) break
    }
    if (!p) p = placeBehind(g, cubes, placed, rules)
    if (p) placed.push(p)
    else unplaced.push(u)
  }
  return { placed, unplaced }
}

/** Places a game in the back row of the cube with the most room behind its front row. Shallowest orientation first. */
export function placeBehind(g: Game, cubes: Cube[], placed: Placed[], rules: Rules): Placed | null {
  const oris = [...orientations(g.dims)].sort((a, b) => a.d - b.d)
  const room = cubes.map((cube) => {
    const inCube = placed.filter((b) => b.cubeId === cube.id)
    const z = Math.max(0, ...frontRow(inCube).map((b) => b.d))
    return { cube, z, back: inCube.filter((b) => b.z) }
  }).sort((a, b) => a.z - b.z)
  for (const { cube, z, back } of room) {
    const p = placeInCube(backCube(cube, z), back, g, oris, rules)
    if (p) return { ...p, z }
  }
  return null
}

/** Places games in the given order. Each game goes in the first cube with room (first fit). */
export function decode(order: Game[], oris: Map<string, readonly Orientation[]>, shelf: Shelf, rules: Rules): Layout {
  const cubes = fillOrder(shelf)
  const byCube = new Map(cubes.map((c) => [c.id, [] as Placed[]]))
  const layout: Layout = { placed: [], unplaced: [] }
  for (const game of order) {
    let placed: Placed | null = null
    for (const cube of cubes) {
      placed = placeInCube(cube, byCube.get(cube.id)!, game, oris.get(game.id)!, rules)
      if (placed) { byCube.get(cube.id)!.push(placed); layout.placed.push(placed); break }
    }
    if (!placed) layout.unplaced.push({ gameId: game.id, reason: unplacedReason(game, shelf, rules) })
  }
  return layout
}

const largestFace = (g: Game) => orientations(g.dims)[0]

/** Largest front face first, each box turned to show its largest face where it fits. */
export const greedy: Pack = ({ games, shelf, rules }) => {
  const order = [...games].sort((a, b) => largestFace(b).w * largestFace(b).h - largestFace(a).w * largestFace(a).h)
  return decode(order, new Map(games.map((g) => [g.id, orientations(g.dims)])), shelf, rules)
}

/**
 * Fills one cube at a time. At each step it takes the lowest free spot and puts
 * the game and orientation there that covers the most front area.
 */
export const bestFit: Pack = ({ games, shelf, rules }) => {
  const left = new Set(games)
  const layout: Layout = { placed: [], unplaced: [] }
  for (const cube of fillOrder(shelf)) {
    const inCube: Placed[] = []
    for (;;) {
      let best: Placed | null = null
      let bestGame: Game | null = null
      for (const game of left)
        for (const o of orientations(game.dims)) {
          if (!fitsEmptyCube(o, cube, rules)) continue
          const p = firstPosition(cube, inCube, game, o, rules)
          if (p && (!best || p.y < best.y - 1e-6 || (Math.abs(p.y - best.y) < 1e-6 && p.w * p.h > best.w * best.h))) {
            best = p
            bestGame = game
          }
        }
      if (!best || !bestGame) break
      inCube.push(best)
      layout.placed.push(best)
      left.delete(bestGame)
    }
  }
  for (const game of left) layout.unplaced.push({ gameId: game.id, reason: unplacedReason(game, shelf, rules) })
  return layout
}

/**
 * Simulated annealing over the order of the games and the preferred orientation of each.
 * Each candidate is decoded with first fit and scored with the shared score.
 */
export const annealing: Pack = ({ games, shelf, rules, seed, iterations, tidy, onProgress }) => {
  const rand = rng(seed)
  const all = new Map(games.map((g) => [g.id, orientations(g.dims)]))
  // Start from the greedy order.
  let order = [...games].sort((a, b) => largestFace(b).w * largestFace(b).h - largestFace(a).w * largestFace(a).h)
  let pref = new Map(games.map((g) => [g.id, 0]))

  const orisFor = (p: Map<string, number>) =>
    new Map(games.map((g) => {
      const os = all.get(g.id)!
      const k = p.get(g.id)!
      return [g.id, [os[k], ...os.filter((_, i) => i !== k)]]
    }))
  const evaluate = (o: Game[], p: Map<string, number>) => {
    const layout = decode(o, orisFor(p), shelf, rules)
    return { layout, value: score(layout, shelf, games, tidy).value }
  }

  let current = evaluate(order, pref)
  let best = current
  const t0 = 0.05, t1 = 0.0005
  for (let i = 0; i < iterations; i++) {
    const temp = t0 * Math.pow(t1 / t0, i / iterations)
    const nextOrder = [...order]
    const nextPref = new Map(pref)
    const r = rand()
    const a = Math.floor(rand() * games.length)
    const b = Math.floor(rand() * games.length)
    if (r < 0.5) [nextOrder[a], nextOrder[b]] = [nextOrder[b], nextOrder[a]]
    else if (r < 0.85) {
      const g = nextOrder[a]
      nextPref.set(g.id, Math.floor(rand() * all.get(g.id)!.length))
    } else nextOrder.splice(b, 0, nextOrder.splice(a, 1)[0])

    const next = evaluate(nextOrder, nextPref)
    const delta = next.value - current.value
    if (delta >= 0 || rand() < Math.exp(delta / temp)) {
      order = nextOrder
      pref = nextPref
      current = next
      if (current.value > best.value) best = current
    }
    if (onProgress && i % 50 === 0) onProgress(i, best.layout)
  }
  return best.layout
}

/**
 * Simulated annealing over the contents of each cube. Each cube keeps its own list of games.
 * A game that does not fit its cube goes to the overflow cube.
 */
export const annealCubes: Pack = (input) => {
  const { games, shelf, rules, seed, iterations, tidy, onProgress } = input
  const rand = rng(seed)
  const cubes = fillOrder(shelf)
  const overflowId = shelf.overflowCubeId
  const gameById = new Map(games.map((g) => [g.id, g]))
  const all = new Map(games.map((g) => [g.id, orientations(g.dims)]))
  const pick = <T,>(xs: T[]) => xs[Math.floor(rand() * xs.length)]

  interface State { lists: Map<string, string[]>; pref: Map<string, number> }

  // Start from the best fit layout.
  const start = bestFit(input)
  let state: State = {
    lists: new Map(cubes.map((c) => [c.id, start.placed.filter((p) => p.cubeId === c.id).map((p) => p.gameId)])),
    pref: new Map(start.placed.map((p) => [p.gameId, all.get(p.gameId)!.findIndex((o) => o.w === p.w && o.h === p.h && o.d === p.d)])),
  }
  for (const u of start.unplaced) state.lists.get(overflowId)!.push(u.gameId)

  const decodeState = (s: State): Layout => {
    const layout: Layout = { placed: [], unplaced: [] }
    const spill: string[] = []
    for (const cube of cubes) {
      const ids = cube.id === overflowId ? [...s.lists.get(cube.id)!, ...spill] : s.lists.get(cube.id)!
      const inCube: Placed[] = []
      for (const id of ids) {
        const os = all.get(id)!
        const k = Math.max(0, s.pref.get(id) ?? 0)
        const p = placeInCube(cube, inCube, gameById.get(id)!, [os[k], ...os.filter((_, i) => i !== k)], rules)
        if (p) { inCube.push(p); layout.placed.push(p) }
        else if (cube.id !== overflowId) spill.push(id)
        else layout.unplaced.push({ gameId: id, reason: unplacedReason(gameById.get(id)!, shelf, rules) })
      }
    }
    return layout
  }

  const neighbor = (s: State): State => {
    const lists = new Map([...s.lists].map(([k, v]) => [k, [...v]]))
    const pref = new Map(s.pref)
    const full = [...lists.keys()].filter((k) => lists.get(k)!.length > 0)
    const from = lists.get(pick(full))!
    const i = Math.floor(rand() * from.length)
    const r = rand()
    if (r < 0.35) {
      // Move a game to another cube.
      const to = lists.get(pick(cubes).id)!
      to.splice(Math.floor(rand() * (to.length + 1)), 0, from.splice(i, 1)[0])
    } else if (r < 0.6) {
      // Swap two games between cubes.
      const other = lists.get(pick(full))!
      const j = Math.floor(rand() * other.length)
      ;[from[i], other[j]] = [other[j], from[i]]
    } else if (r < 0.8) {
      // Reorder a cube.
      from.splice(Math.floor(rand() * from.length), 0, from.splice(i, 1)[0])
    } else {
      // Turn a box.
      pref.set(from[i], Math.floor(rand() * all.get(from[i])!.length))
    }
    return { lists, pref }
  }

  const evaluate = (s: State) => {
    const layout = decodeState(s)
    return { state: s, layout, value: score(layout, shelf, games, tidy).value }
  }
  let current = evaluate(state)
  let best = current
  const t0 = 0.05, t1 = 0.0005
  for (let i = 0; i < iterations; i++) {
    const temp = t0 * Math.pow(t1 / t0, i / iterations)
    const next = evaluate(neighbor(current.state))
    const delta = next.value - current.value
    if (delta >= 0 || rand() < Math.exp(delta / temp)) {
      current = next
      if (current.value > best.value) best = current
    }
    if (onProgress && i % 50 === 0) onProgress(i, best.layout)
  }
  return best.layout
}
