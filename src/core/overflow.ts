import { placeBehind, placeInCube, rng } from './pack'
import { frontRow, gapCorners, orientations, UNPLACED_COST } from './rules'
import type { Game, Layout, Placed, Rules, Shelf } from './types'

/**
 * Tidies the overflow cube and keeps the front rows of the main cubes as they are.
 * The games in the overflow cube and in back rows are searched again, by order and orientation:
 * each try fills the overflow cube front, lowest free spot first, and sends the rest to a back row.
 * Keeps the try with the best overflow cube: fill minus `tidy` for each extra gap corner.
 */
export function arrangeOverflow(layout: Layout, shelf: Shelf, games: Game[], rules: Rules, seed: number, tidy: number, iterations = 2000): Layout {
  const cube = shelf.cubes.find((c) => c.id === shelf.overflowCubeId)!
  const gameById = new Map(games.map((g) => [g.id, g]))
  const fixed = layout.placed.filter((p) => p.cubeId !== cube.id && !p.z)
  const ids = [...layout.placed.filter((p) => !fixed.includes(p)).map((p) => p.gameId), ...layout.unplaced.map((u) => u.gameId)]
  if (!ids.length) return layout
  const rand = rng(seed + 7)
  const oris = new Map(ids.map((id) => [id, orientations(gameById.get(id)!.dims)]))

  // State: the order of the games, and which orientation each game tries first.
  type State = { order: string[]; turn: Map<string, number> }
  const decode = (s: State): Layout => {
    const placed: Placed[] = [...fixed]
    const front: Placed[] = []
    const left: string[] = []
    for (const id of s.order) {
      const os = oris.get(id)!, k = s.turn.get(id)! % os.length
      const p = placeInCube(cube, front, gameById.get(id)!, [...os.slice(k), ...os.slice(0, k)], rules)
      if (p) { front.push(p); placed.push(p) } else left.push(id)
    }
    const unplaced: Layout['unplaced'] = []
    for (const id of left) {
      const p = placeBehind(gameById.get(id)!, shelf.cubes, placed, rules)
      if (p) placed.push(p)
      else unplaced.push({ gameId: id, reason: 'no room left' })
    }
    return { placed, unplaced }
  }
  const value = (l: Layout) => {
    const boxes = frontRow(l.placed.filter((p) => p.cubeId === cube.id))
    const fill = boxes.reduce((a, b) => a + b.w * b.h, 0) / (cube.w * cube.h)
    return fill - tidy * Math.max(0, gapCorners(cube, boxes) - 4) - UNPLACED_COST * l.unplaced.length
  }

  // Start: the layout as it came in.
  let current = { state: { order: ids, turn: new Map(ids.map((id) => [id, 0])) }, layout: layout, value: value(layout) }
  let best = current
  const t0 = 0.02, t1 = 0.0005
  for (let i = 0; i < iterations; i++) {
    const order = [...current.state.order], turn = new Map(current.state.turn)
    const a = Math.floor(rand() * order.length), r = rand()
    if (r < 0.4) { const b = Math.floor(rand() * order.length); [order[a], order[b]] = [order[b], order[a]] }
    else if (r < 0.7) { const [id] = order.splice(a, 1); order.splice(Math.floor(rand() * (order.length + 1)), 0, id) }
    else turn.set(order[a], turn.get(order[a])! + 1)
    const state = { order, turn }
    const l = decode(state)
    const next = { state, layout: l, value: value(l) }
    const temp = t0 * Math.pow(t1 / t0, i / iterations)
    if (next.value >= current.value || rand() < Math.exp((next.value - current.value) / temp)) {
      current = next
      if (current.value > best.value) best = current
    }
  }
  return best.layout
}
