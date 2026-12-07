import type { Cube, Shelf, Unit } from '../core/types'

/** The translucent grey of things that are not games: the person and the stand. The cube outline color. */
export const GHOST = { color: '#3a4250', transparent: true, opacity: 0.55, depthWrite: false }

/** Thickness of a Kallax panel, for drawing only. */
export const PANEL = 1.6

/** Space between two stacks of units, in cm. */
const STACK_GAP = 4

const unitWidth = (u: Unit) => u.cols * u.cube.w + (u.cols + 1) * PANEL
const unitHeight = (u: Unit) => u.rows * u.cube.h + (u.rows + 1) * PANEL

/** The stacks of units, left to right. Each stack lists its units from the top, and its left edge and width in cm. */
export function stacks(shelf: Shelf): { units: Unit[]; x: number; w: number }[] {
  const ids = [...new Set(shelf.units.map((u) => u.stack))].sort((a, b) => a - b)
  const out = ids.map((id) => {
    const units = shelf.units.filter((u) => u.stack === id)
    return { units, x: 0, w: Math.max(...units.map(unitWidth)) }
  })
  // Side by side, centered on x = 0.
  let x = -(out.reduce((s, st) => s + st.w, 0) + STACK_GAP * (out.length - 1)) / 2
  for (const st of out) { st.x = x; x += st.w + STACK_GAP }
  return out
}

/** Bottom-left corner of each cube front, in cm. x is centered on the shelves, y goes up from the floor. */
export function cubeOrigins(shelf: Shelf): Map<string, { x: number; y: number; cube: Cube }> {
  const out = new Map<string, { x: number; y: number; cube: Cube }>()
  for (const st of stacks(shelf)) {
    let floor = shelf.standHeight ?? 0
    for (const unit of [...st.units].reverse()) {
      // Each unit is centered on its stack.
      const left = st.x + (st.w - unitWidth(unit)) / 2
      for (const cube of shelf.cubes.filter((c) => c.unitId === unit.id))
        out.set(cube.id, {
          cube,
          x: left + PANEL + cube.col * (cube.w + PANEL),
          y: floor + PANEL + (unit.rows - 1 - cube.row) * (cube.h + PANEL),
        })
      floor += unitHeight(unit)
    }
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
