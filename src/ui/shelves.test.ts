import { expect, test } from 'vitest'
import { KALLAX } from '../core/data'
import type { Unit } from '../core/types'
import { place } from './Shelves'

const u = (id: string, stack: number): Unit => ({ id, name: id, rows: 1, cols: 1, cube: KALLAX, stack })
const shape = (units: Unit[]) => units.map((x) => `${x.id}${x.stack}`).join(' ')

test('place: on top of a stack, beside it, and empty stacks go away', () => {
  const units = [u('a', 0), u('b', 0), u('c', 1)]
  expect(shape(place(units, 'c', { stack: 0, index: 0 }))).toBe('c0 a0 b0')
  expect(shape(place(units, 'b', { stack: 1, index: 1 }))).toBe('a0 c1 b1')
  expect(shape(place(units, 'a', { between: 0 }))).toBe('a0 b1 c2')
  expect(shape(place(units, 'c', { between: 1 }))).toBe('a0 b0 c1')
})
