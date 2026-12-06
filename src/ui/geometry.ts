import type { Cube, Shelf } from '../core/types'

/** Thickness of a Kallax panel, for drawing only. */
export const PANEL = 1.6

/** Bottom-left corner of each cube front, in cm. x is centered on the shelf, y goes up from the floor. */
export function cubeOrigins(shelf: Shelf): Map<string, { x: number; y: number; cube: Cube }> {
  const out = new Map<string, { x: number; y: number; cube: Cube }>()
  let floor = 0
  for (const unit of [...shelf.units].reverse()) {
    const cubes = shelf.cubes.filter((c) => c.unitId === unit.id)
    const { w, h } = cubes[0]
    const unitW = unit.cols * w + (unit.cols + 1) * PANEL
    for (const cube of cubes)
      out.set(cube.id, {
        cube,
        x: -unitW / 2 + PANEL + cube.col * (w + PANEL),
        y: floor + PANEL + (unit.rows - 1 - cube.row) * (h + PANEL),
      })
    floor += unit.rows * h + (unit.rows + 1) * PANEL
  }
  return out
}

/** One color per game. An expansion takes the color of its base game, in a lighter tone. */
export function gameColor(id: string, baseId?: string): string {
  let hash = 0
  for (const ch of baseId ?? id) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0
  return `hsl(${hash % 360}, ${baseId ? 32 : 42}%, ${baseId ? 40 : 30}%)`
}
