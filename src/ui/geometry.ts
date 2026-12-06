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

/** The cover color, darkened when needed so that white text stays readable. Without a cover color, a color from the id. */
export function gameColor(id: string, baseId?: string, cover?: string): string {
  if (cover) {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(cover.slice(i, i + 2), 16) / 255)
    const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min
    const s = d ? d / (1 - Math.abs(2 * l - 1)) : 0
    const h = !d ? 0 : max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4
    return `hsl(${Math.round(h * 60)}, ${Math.round(s * 100)}%, ${Math.round(Math.min(l, 0.4) * 100)}%)`
  }
  let hash = 0
  for (const ch of baseId ?? id) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0
  return `hsl(${hash % 360}, ${baseId ? 32 : 42}%, ${baseId ? 40 : 30}%)`
}
