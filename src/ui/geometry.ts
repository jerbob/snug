import type { Cube, Shelf } from '../core/types'

/** The translucent grey of things that are not games: the person, the banana and the stand. The cube outline color. */
export const GHOST = { color: '#3a4250', transparent: true, opacity: 0.55, depthWrite: false }

/** Thickness of a Kallax panel, for drawing only. */
export const PANEL = 1.6

/** Bottom-left corner of each cube front, in cm. x is centered on the shelf, y goes up from the floor. */
export function cubeOrigins(shelf: Shelf): Map<string, { x: number; y: number; cube: Cube }> {
  const out = new Map<string, { x: number; y: number; cube: Cube }>()
  let floor = shelf.standHeight ?? 0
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

/** The cover color. Without one, a color from the id: an expansion takes a lighter tone of its base game's color. */
export function gameColor(id: string, baseId?: string, cover?: string): string {
  if (cover) return cover
  let hash = 0
  for (const ch of baseId ?? id) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0
  return `hsl(${hash % 360}, ${baseId ? 32 : 42}%, ${baseId ? 40 : 30}%)`
}

/** True for a light color (#rrggbb), which needs dark text. Generated hsl colors are dark. */
export function isLight(color: string): boolean {
  if (!color.startsWith('#')) return false
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16))
  return 0.299 * r + 0.587 * g + 0.114 * b > 150
}
