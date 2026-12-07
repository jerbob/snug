import type { Cube, Hang, Shelf, Unit } from '../core/types'

/** The translucent grey of things that are not games: the person and the stand. The cube outline color. */
export const GHOST = { color: '#3a4250', transparent: true, opacity: 0.55, depthWrite: false }

/** Thickness of a Kallax panel, for drawing only. */
export const PANEL = 1.6

/** Space between two stacks of units, in cm. */
const STACK_GAP = 4

export const unitWidth = (u: Unit) => u.cols * u.cube.w + (u.cols + 1) * PANEL
export const unitHeight = (u: Unit) => u.rows * u.cube.h + (u.rows + 1) * PANEL

export interface Stack {
  /** Units from the top. */
  units: Unit[]
  /** Left edge and width, in cm. */
  x: number
  w: number
  /** Height of the bottom of the stack: the stand height, or for a hanging stack, where it hangs. */
  floor: number
  /** Set for a stack that hangs on the wall beside another unit. */
  hang?: Hang
}

/** Outside box of each unit in a stack: left, bottom, width, height in cm. Each unit is centered on its stack. */
export function unitBoxes(st: Stack): Map<string, { x: number; y: number; w: number; h: number }> {
  const out = new Map<string, { x: number; y: number; w: number; h: number }>()
  let y = st.floor
  for (const u of [...st.units].reverse()) {
    const w = unitWidth(u), h = unitHeight(u)
    out.set(u.id, { x: st.x + (st.w - w) / 2, y, w, h })
    y += h
  }
  return out
}

/**
 * The stacks of units, in stack number order. Stacks on the floor stand side by side, centered on x = 0.
 * A hanging stack goes beside the unit that it hangs on, with its bottom unit against that unit.
 * A hang that points to a missing unit, or that goes round in a loop, is ignored: that stack stands on the floor.
 */
export function stacks(shelf: Shelf): Stack[] {
  const stand = shelf.standHeight ?? 0
  const ids = [...new Set(shelf.units.map((u) => u.stack))].sort((a, b) => a - b)
  const out: Stack[] = ids.map((id) => {
    const units = shelf.units.filter((u) => u.stack === id)
    return { units, x: 0, w: Math.max(...units.map(unitWidth)), floor: stand, hang: units[units.length - 1].hang }
  })
  const stackOf = new Map(out.flatMap((st) => st.units.map((u) => [u.id, st] as const)))
  const grounded = (st: Stack, seen = new Set<Stack>()): boolean => {
    if (!st.hang) return true
    const to = stackOf.get(st.hang.to)
    if (!to || to === st || seen.has(st)) return false
    seen.add(st)
    return grounded(to, seen)
  }
  for (const st of out) if (!grounded(st)) st.hang = undefined

  const ground = out.filter((st) => !st.hang)
  let x = -(ground.reduce((s, st) => s + st.w, 0) + STACK_GAP * (ground.length - 1)) / 2
  for (const st of ground) { st.x = x; x += st.w + STACK_GAP }

  // Place each hanging stack once the unit that it hangs on has its place.
  const done = new Set(ground)
  for (let left = out.filter((st) => st.hang); left.length; ) {
    left = left.filter((st) => {
      const to = stackOf.get(st.hang!.to)!
      if (!done.has(to)) return true
      const b = unitBoxes(to).get(st.hang!.to)!
      const bottom = st.units[st.units.length - 1]
      const inset = (st.w - unitWidth(bottom)) / 2
      st.x = st.hang!.side === 'right' ? b.x + b.w - inset : b.x - unitWidth(bottom) - inset
      st.floor = b.y + st.hang!.rise
      done.add(st)
      return false
    })
  }
  return out
}

/** Bottom-left corner of each cube front, in cm. x is centered on the shelves, y goes up from the floor. */
export function cubeOrigins(shelf: Shelf): Map<string, { x: number; y: number; cube: Cube }> {
  const out = new Map<string, { x: number; y: number; cube: Cube }>()
  for (const st of stacks(shelf)) {
    const boxes = unitBoxes(st)
    for (const unit of st.units) {
      const b = boxes.get(unit.id)!
      for (const cube of shelf.cubes.filter((c) => c.unitId === unit.id))
        out.set(cube.id, {
          cube,
          x: b.x + PANEL + cube.col * (cube.w + PANEL),
          y: b.y + PANEL + (unit.rows - 1 - cube.row) * (cube.h + PANEL),
        })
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
