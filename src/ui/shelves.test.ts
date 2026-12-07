import { expect, test } from 'vitest'
import { buildShelf, KALLAX } from '../core/data'
import type { Unit } from '../core/types'
import { stacks, unitBoxes } from './geometry'
import { place } from './Shelves'

const u = (id: string, stack: number): Unit => ({ id, name: id, rows: 1, cols: 1, cube: KALLAX, stack })
const shape = (units: Unit[]) => units.map((x) => `${x.id}${x.stack}`).join(' ')

test('place: on top of a stack, beside it, and empty stacks go away', () => {
  const units = [u('a', 0), u('b', 0), u('c', 1)]
  expect(shape(place(units, 'c', { stack: 0, index: 0, shift: 0 }))).toBe('c0 a0 b0')
  expect(shape(place(units, 'b', { stack: 1, index: 1, shift: 0 }))).toBe('a0 c1 b1')
  expect(shape(place(units, 'a', { between: 0 }))).toBe('a0 b1 c2')
  expect(shape(place(units, 'c', { between: 1 }))).toBe('a0 b0 c1')
})

test('place: a hanging unit starts its own stack, and a stack hangs by its bottom unit', () => {
  const units = [u('a', 0), u('b', 1)]
  const hung = place(units, 'b', { hang: { to: 'a', side: 'right', rise: 20 } })
  expect(hung.find((x) => x.id === 'b')!.hang).toEqual({ to: 'a', side: 'right', rise: 20 })
  // A unit dropped under the hanging one becomes the bottom, and takes over the hang.
  const under = place([...hung, u('c', 5)], 'c', { stack: 1, index: 1, shift: 0 })
  expect(under.find((x) => x.id === 'b')!.hang).toBeUndefined()
  expect(under.find((x) => x.id === 'c')!.hang?.to).toBe('a')
  // Moved back to the floor, it loses the hang.
  expect(place(hung, 'b', { between: 1 }).find((x) => x.id === 'b')!.hang).toBeUndefined()
})

test('stacks: a hanging unit sits against its neighbour at its rise; a loop is broken', () => {
  const units = [u('a', 0), { ...u('b', 1), hang: { to: 'a', side: 'right' as const, rise: 20 } }]
  const shelf = buildShelf({ units, standHeight: 21, overflowCubeId: 'a-r1c1', wallGap: 2 })
  const [a, b] = stacks(shelf)
  expect(b.x).toBeCloseTo(a.x + a.w)
  expect(b.floor).toBe(41)
  const loop = buildShelf({ units: [{ ...u('a', 0), hang: { to: 'b', side: 'left', rise: 0 } }, { ...u('b', 1), hang: { to: 'a', side: 'right', rise: 0 } }], standHeight: 21, overflowCubeId: 'a-r1c1', wallGap: 2 })
  // The loop breaks at the first stack: it stands on the floor, and the other one hangs on it.
  const [la, lb] = stacks(loop)
  expect([la.hang, la.floor, lb.hang?.to, lb.floor]).toEqual([undefined, 21, 'a', 21])
})

test('shift: units line up on the cubes of the bottom unit, and the bottom unit is always at 0', () => {
  const wide = (id: string, stack: number, cols: number): Unit => ({ ...u(id, stack), cols })
  const units = [wide('top', 0, 3), wide('main', 0, 2)]
  // The top unit, one cube to the left of the main unit.
  const moved = place(units, 'top', { stack: 0, index: 0, shift: -1 })
  expect(moved.map((x) => x.shift)).toEqual([-1, 0])
  const [st] = stacks(buildShelf({ units: moved, standHeight: 0, overflowCubeId: 'main-r1c1', wallGap: 2 }))
  const pitch = KALLAX.w + 1.6
  expect(st.w).toBeCloseTo(3 * pitch + 1.6)
  // Dropped under the stack, the main unit is the new bottom: the shifts are measured from it again.
  expect(place(moved, 'main', { stack: 0, index: 1, shift: 1 }).map((x) => x.shift)).toEqual([-1, 0])
})

test('shift: half a cube centers a 1-wide unit on a 2-wide unit', () => {
  const units = [u('top', 0), { ...u('main', 0), cols: 2 }]
  const [st] = stacks(buildShelf({ units: place(units, 'top', { stack: 0, index: 0, shift: 0.5 }), standHeight: 0, overflowCubeId: 'main-r1c1', wallGap: 2 }))
  const top = unitBoxes(st).get('top')!, main = unitBoxes(st).get('main')!
  expect(top.x + top.w / 2).toBeCloseTo(main.x + main.w / 2)
})

test('a unit moved away and back gives the same settings, so closing the editor does not plan again', async () => {
  const { canonical } = await import('./config')
  const units = [u('top', 0), u('main', 0)]
  const back = place(place(units, 'top', { between: 1 }), 'top', { stack: 0, index: 0, shift: 0 })
  expect(canonical(back)).toBe(canonical(units))
})
