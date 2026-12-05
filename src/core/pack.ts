import { checkBox, fitsEmptyCube, orientations, score } from './rules'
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

/** All valid positions of a box in one orientation, lowest first, then leftmost. */
function positions(cube: Cube, inCube: Placed[], game: Game, o: Orientation, rules: Rules): Placed[] {
  const xs = new Set([0, cube.w - o.w])
  for (const p of inCube) { xs.add(p.x + p.w); xs.add(p.x - o.w) }
  const ys = [...new Set([0, ...inCube.map((p) => p.y + p.h)])].sort((a, b) => a - b)
  const sortedXs = [...xs].filter((x) => x >= 0 && x + o.w <= cube.w + 1e-6).sort((a, b) => a - b)
  const out: Placed[] = []
  for (const y of ys)
    for (const x of sortedXs) {
      const box: Placed = { gameId: game.id, cubeId: cube.id, x, y, ...o, noStackOn: game.noStackOn }
      if (!checkBox(box, [...inCube, box], cube, rules)) out.push(box)
    }
  return out
}

/** The lowest valid spot for a game, trying orientations in the given order. */
export function placeInCube(cube: Cube, inCube: Placed[], game: Game, oris: Orientation[], rules: Rules): Placed | null {
  for (const o of oris) {
    if (!fitsEmptyCube(o, cube, rules)) continue
    const p = positions(cube, inCube, game, o, rules)[0]
    if (p) return p
  }
  return null
}

function unplacedReason(game: Game, shelf: Shelf, rules: Rules): string {
  const fitsAny = shelf.cubes.some((c) => orientations(game.dims).some((o) => fitsEmptyCube(o, c, rules)))
  return fitsAny ? 'no room left' : 'too large for a cube'
}

/** Places games in the given order. Each game goes in the first cube with room (first fit). */
export function decode(order: Game[], oris: Map<string, Orientation[]>, shelf: Shelf, rules: Rules): Layout {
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
          const p = positions(cube, inCube, game, o, rules)[0]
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
export const annealing: Pack = ({ games, shelf, rules, seed, iterations, onProgress }) => {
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
    return { layout, value: score(layout, shelf, games).value }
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

export const algorithms: Record<string, { name: string; pack: Pack; slow?: boolean }> = {
  greedy: { name: 'Greedy, largest first', pack: greedy },
  bestFit: { name: 'Best fit, one cube at a time', pack: bestFit },
  annealing: { name: 'Simulated annealing', pack: annealing, slow: true },
}
