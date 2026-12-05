import type { Cube, Dims, Game, Layout, Orientation, Placed, Rules, Shelf } from './types'

const EPS = 1e-6

/** The different orientations of a box, largest front face first. */
export function orientations([a, b, c]: Dims): Orientation[] {
  const all: Dims[] = [[a, b, c], [a, c, b], [b, a, c], [b, c, a], [c, a, b], [c, b, a]]
  const seen = new Set<string>()
  return all
    .filter((o) => !seen.has(o.join()) && !!seen.add(o.join()))
    .map(([w, h, d]) => ({ w, h, d }))
    .sort((p, q) => q.w * q.h - p.w * p.h)
}

export const fitsEmptyCube = (o: Orientation, cube: Cube, rules: Rules) =>
  o.w <= cube.w + EPS && o.h <= cube.h + EPS && o.d <= cube.d + rules.maxBackOverhang + EPS

const overlapX = (a: Placed, b: Placed) => a.x < b.x + b.w - EPS && b.x < a.x + a.w - EPS
const overlaps = (a: Placed, b: Placed) => overlapX(a, b) && a.y < b.y + b.h - EPS && b.y < a.y + a.h - EPS

/** The boxes whose top faces carry `box`. */
export function supporters(box: Placed, others: Placed[], rules: Rules): Placed[] {
  return others.filter((o) => o !== box && Math.abs(o.y + o.h - box.y) <= rules.heightTol && overlapX(o, box))
}

/** How far back the support reaches at position x. All boxes start at the front (z = 0). */
const supportDepthAt = (x: number, sups: Placed[]) =>
  Math.max(0, ...sups.filter((s) => s.x - EPS <= x && x <= s.x + s.w + EPS).map((s) => s.d))

/** Share of the bottom face (width x depth) of `box` that rests on `sups`. */
export function supportShare(box: Placed, sups: Placed[]): number {
  const edges = [box.x, box.x + box.w, ...sups.flatMap((s) => [s.x, s.x + s.w])]
    .filter((x) => x >= box.x && x <= box.x + box.w)
    .sort((a, b) => a - b)
  let area = 0
  for (let i = 0; i + 1 < edges.length; i++) {
    const [x0, x1] = [edges[i], edges[i + 1]]
    if (x1 - x0 > EPS) area += (x1 - x0) * Math.min(box.d, supportDepthAt((x0 + x1) / 2, sups))
  }
  return area / (box.w * box.d)
}

const volume = (p: Placed) => p.w * p.h * p.d

/**
 * Checks one box against the cube and the other boxes in that cube.
 * Returns null when the box is valid, or the reason when it is not.
 */
export function checkBox(box: Placed, others: Placed[], cube: Cube, rules: Rules): string | null {
  if (box.x < -EPS || box.y < -EPS || box.x + box.w > cube.w + EPS || box.y + box.h > cube.h + EPS) return 'outside the cube'
  if (box.d > cube.d + rules.maxBackOverhang + EPS) return 'too deep'
  if (others.some((o) => o !== box && overlaps(o, box))) return 'overlaps another box'
  if (box.y <= EPS) return null // on the cube floor

  const sups = supporters(box, others, rules)
  if (sups.length === 0) return 'floats'
  if (sups.some((s) => s.noStackOn)) return 'rests on a "do not stack on" box'
  if (supportShare(box, sups) < rules.minSupport - EPS) return 'not enough support'
  if (supportDepthAt(box.x + box.w / 2, sups) < box.d / 2 - EPS) return 'tips over'
  if (sups.reduce((v, s) => v + volume(s), 0) < rules.minSupportVolume * volume(box) - EPS) return 'supports too light'
  return null
}

/** Every rule break in a layout. An empty list means that the layout is valid. */
export function validate(layout: Layout, shelf: Shelf, rules: Rules): string[] {
  const errors: string[] = []
  for (const cube of shelf.cubes) {
    const inCube = layout.placed.filter((p) => p.cubeId === cube.id)
    for (const p of inCube) {
      const reason = checkBox(p, inCube, cube, rules)
      if (reason) errors.push(`${p.gameId} in ${cube.id}: ${reason}`)
    }
  }
  return errors
}

export interface Score {
  value: number
  /** Covered share of the front of each cube. */
  fills: Record<string, number>
  minFill: number
  avgFill: number
  /** Number of separate gaps in the main cubes. */
  gaps: number
  /** Expansions in the same cube as their base game. */
  together: number
}

/** Number of separate empty areas in a cube front, on a 1 cm grid. */
function countGaps(cube: Cube, boxes: Placed[]): number {
  const W = Math.floor(cube.w), H = Math.floor(cube.h)
  const full = new Uint8Array(W * H)
  for (const b of boxes)
    for (let y = Math.ceil(b.y - 0.5); y < b.y + b.h - 0.5; y++)
      for (let x = Math.ceil(b.x - 0.5); x < b.x + b.w - 0.5; x++)
        if (x >= 0 && y >= 0 && x < W && y < H) full[y * W + x] = 1
  let gaps = 0
  for (let start = 0; start < full.length; start++) {
    if (full[start]) continue
    let size = 0
    const stack = [start]
    full[start] = 1
    while (stack.length) {
      const i = stack.pop()!
      size++
      const x = i % W
      for (const n of [i - W, i + W, x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1])
        if (n >= 0 && n < full.length && !full[n]) { full[n] = 1; stack.push(n) }
    }
    if (size >= 4) gaps++ // ignore slivers under 4 cm²
  }
  return gaps
}

/** One shared score for all algorithms. Higher is better. */
export function score(layout: Layout, shelf: Shelf, games: Game[]): Score {
  const fills: Record<string, number> = {}
  let gaps = 0
  for (const cube of shelf.cubes) {
    const boxes = layout.placed.filter((p) => p.cubeId === cube.id)
    fills[cube.id] = boxes.reduce((a, b) => a + b.w * b.h, 0) / (cube.w * cube.h)
    if (cube.id !== shelf.overflowCubeId) gaps += countGaps(cube, boxes)
  }
  const main = shelf.cubes.filter((c) => c.id !== shelf.overflowCubeId).map((c) => fills[c.id])
  const minFill = Math.min(...main)
  const avgFill = main.reduce((a, b) => a + b, 0) / main.length

  const cubeOf = new Map(layout.placed.map((p) => [p.gameId, p.cubeId]))
  const together = games.filter((g) => g.baseId && cubeOf.get(g.id) && cubeOf.get(g.id) === cubeOf.get(g.baseId)).length

  // Order of importance: worst main cube, then average, then gaps, then small bonuses.
  const value = minFill + 0.5 * avgFill - 0.005 * gaps + 0.001 * together - 0.1 * layout.unplaced.length
  return { value, fills, minFill, avgFill, gaps, together }
}
