import { useEffect, useRef, useState } from 'react'
import { buildShelf, KALLAX, type ShelfConfig } from '../core/data'
import type { Unit } from '../core/types'
import { Dialog, Num } from './Dialog'
import { cubeOrigins, PANEL, stacks } from './geometry'

/** A number with − and + buttons, for whole counts such as rows. */
function Stepper({ label, value, min = 1, max = 8, onChange }: { label: string; value: number; min?: number; max?: number; onChange: (v: number) => void }) {
  return (
    <div className="stepper" role="group" aria-label={label}>
      <button disabled={value <= min} onClick={() => onChange(value - 1)} aria-label={`Fewer ${label.toLowerCase()}`}>−</button>
      <span>{value}</span>
      <button disabled={value >= max} onClick={() => onChange(value + 1)} aria-label={`More ${label.toLowerCase()}`}>+</button>
    </div>
  )
}

/**
 * A name that states the grid, like "Kallax 2×4", follows a change to the grid, in the same order (columns or rows first).
 * Any other name stays as it is.
 */
const gridName = (u: Unit, rows: number, cols: number) =>
  u.name === `Kallax ${u.cols}×${u.rows}` ? `Kallax ${cols}×${rows}`
  : u.name === `Kallax ${u.rows}×${u.cols}` ? `Kallax ${rows}×${cols}`
  : u.name

type P = { x: number; y: number }
/** A drag in the drawing. box: the view box at the start. */
type Drag =
  | { kind: 'move'; id: string; from: P; at: P; moved: boolean; box: string }
  | { kind: 'size'; id: string; from: P; rows: number; cols: number; sides: boolean; tops: boolean; box: string }
/** Where a moved unit goes: into a stack at a place in its list (0 is the top), or into a new stack before stack k (left to right). */
type Drop = { stack: number; index: number } | { between: number }

const clamp = (n: number) => Math.min(8, Math.max(1, n))

/** Move a unit to a drop place. Stacks are numbered again from 0, left to right, and empty stacks go away. */
export function place(units: Unit[], id: string, drop: Drop): Unit[] {
  const moved = units.find((u) => u.id === id)!
  const ids = [...new Set(units.map((u) => u.stack))].sort((a, b) => a - b)
  const groups = ids.map((s) => units.filter((u) => u.stack === s && u.id !== id))
  if ('between' in drop) groups.splice(drop.between, 0, [moved])
  else groups[ids.indexOf(drop.stack)].splice(drop.index, 0, moved)
  return groups.filter((g) => g.length).flatMap((g, k) => g.map((u) => ({ ...u, stack: k })))
}

/**
 * Edit the shelving units on a drawing of the shelf front, to scale. Click a unit to edit it, or a cube to pick it.
 * Units in one stack stand on each other. Stacks stand side by side.
 */
export function Shelves({ shelf, onChange, onClose }: { shelf: ShelfConfig; onChange: (s: ShelfConfig) => void; onClose: () => void }) {
  const units = shelf.units
  const built = buildShelf(shelf)
  const origins = cubeOrigins(built)
  const columns = stacks(built)
  const [sel, setSel] = useState<{ unit: string; cube?: string }>({ unit: units[units.length - 1].id })
  // The stand height to put back when you add the stand again. 0: no stand.
  const [lastStand, setLastStand] = useState(shelf.standHeight || 21)
  const i = Math.max(0, units.findIndex((u) => u.id === sel.unit))
  const unit = units[i]
  const cube = sel.cube && origins.has(sel.cube) ? origins.get(sel.cube)!.cube : undefined

  const setUnits = (next: Unit[]) => onChange({ ...shelf, units: next })
  const setUnit = (change: Partial<Unit>) => setUnits(units.map((u, j) => (j === i ? { ...u, ...change } : u)))
  const stackIds = [...new Set(units.map((u) => u.stack))].sort((a, b) => a - b)

  // Up and down: swap with the next unit in the same stack. The list runs from the top of each stack.
  const sameStack = units.map((u, j) => [u, j] as const).filter(([u]) => u.stack === unit.stack).map(([, j]) => j)
  const at = sameStack.indexOf(i)
  const swap = (j: number) => { const next = [...units]; [next[i], next[j]] = [next[j], next[i]]; setUnits(next) }
  // Left and right: to the bottom of the next stack, or to a new stack at that end.
  const toStack = (by: -1 | 1) => {
    const k = stackIds.indexOf(unit.stack) + by
    const stack = stackIds[k] ?? (by < 0 ? stackIds[0] - 1 : stackIds[stackIds.length - 1] + 1)
    const rest = units.filter((_, j) => j !== i)
    const last = rest.map((u) => u.stack).lastIndexOf(stack)
    rest.splice(last < 0 ? rest.length : last + 1, 0, { ...unit, stack })
    setUnits(rest)
  }
  const fresh = (stack: number): Unit => ({ id: `unit-${Date.now()}`, name: 'Kallax 2×2', rows: 2, cols: 2, cube: unit?.cube ?? KALLAX, stack })
  const addAbove = () => { const u = fresh(unit.stack); setUnits([...units.slice(0, i), u, ...units.slice(i)]); setSel({ unit: u.id }) }
  const addStack = () => { const u = fresh(stackIds[stackIds.length - 1] + 1); setUnits([...units, u]); setSel({ unit: u.id }) }
  const remove = () => { const next = units.filter((_, j) => j !== i); setUnits(next); setSel({ unit: next[Math.max(0, i - 1)].id }) }

  // The drawing, in cm: x as in the 3D view. SVG y points down, so y = -height, and the floor is at y = 0.
  const all = [...origins.values()]
  const top = Math.max(...all.map((o) => o.y + o.cube.h)) + PANEL
  const left = columns[0].x, right = columns[columns.length - 1].x + columns[columns.length - 1].w
  const M = 8
  const Y = (y: number) => -y
  const stand = shelf.standHeight
  const unitBox = (u: Unit) => {
    const cs = all.filter((o) => o.cube.unitId === u.id)
    const x0 = Math.min(...cs.map((o) => o.x)) - PANEL, x1 = Math.max(...cs.map((o) => o.x + o.cube.w)) + PANEL
    const y0 = Math.min(...cs.map((o) => o.y)) - PANEL, y1 = Math.max(...cs.map((o) => o.y + o.cube.h)) + PANEL
    return { x: x0, y: Y(y1), w: x1 - x0, h: y1 - y0 }
  }

  // Drag a unit to move it, or drag a handle of the selected unit to change its size.
  // The view box stays as it was at the start of a drag, so the drawing does not jump under the pointer.
  const viewBox = `${left - M} ${-top - M} ${right - left + 2 * M} ${top + 2 * M}`
  const svg = useRef<SVGSVGElement>(null)
  const [drag, setDragState] = useState<Drag | null>(null)
  // The pointer handlers read the drag from a ref: a fast drag can end before React draws again.
  const dragRef = useRef<Drag | null>(null)
  const setDrag = (d: Drag | null) => { dragRef.current = d; setDragState(d) }
  const justDragged = useRef(false)
  const toSvg = (e: { clientX: number; clientY: number }): P => {
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.current!.getScreenCTM()!.inverse())
    return { x: p.x, y: p.y }
  }
  const drop = drag?.kind === 'move' && drag.moved ? dropAt(drag.at, drag.id) : null

  /** Where a unit lands: in a stack above or below its units, or in a new stack beside one. The outer fifth of a stack means beside it. */
  function dropAt(p: P, id: string): Drop {
    for (const [k, st] of columns.entries()) {
      if (p.x < st.x + st.w * 0.2) return { between: k }
      if (p.x <= st.x + st.w * 0.8) {
        const rest = st.units.filter((u) => u.id !== id)
        return { stack: st.units[0].stack, index: rest.filter((u) => { const b = unitBox(u); return b.y + b.h / 2 < p.y }).length }
      }
    }
    return { between: columns.length }
  }

  useEffect(() => {
    if (!drag) return
    const move = (e: PointerEvent) => {
      const drag = dragRef.current
      if (!drag) return
      const p = toSvg(e)
      if (drag.kind === 'move') {
        const moved = drag.moved || Math.hypot(p.x - drag.from.x, p.y - drag.from.y) > 3
        setDrag({ ...drag, at: p, moved })
        return
      }
      const u = units.find((x) => x.id === drag.id)!
      // A unit stays centered on its stack, so its side edge moves half a cube for each column.
      const cols = drag.sides ? clamp(drag.cols + Math.round((2 * (p.x - drag.from.x)) / (u.cube.w + PANEL))) : u.cols
      const rows = drag.tops ? clamp(drag.rows + Math.round((drag.from.y - p.y) / (u.cube.h + PANEL))) : u.rows
      if (rows !== u.rows || cols !== u.cols)
        setUnits(units.map((x) => (x.id === u.id ? { ...x, rows, cols, name: gridName(x, rows, cols) } : x)))
    }
    const up = (e: PointerEvent) => {
      move(e)
      const drag = dragRef.current
      if (!drag) return
      if (drag.kind === 'move' && drag.moved) setUnits(place(units, drag.id, dropAt(drag.at, drag.id)))
      justDragged.current = drag.kind === 'size' || drag.moved
      setDrag(null)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    return () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up) }
  })

  const lifted = drag?.kind === 'move' && drag.moved ? drag.id : null
  const drawUnit = (u: Unit) => {
    const b = unitBox(u)
    return (
      <g key={u.id} className={`unit ${u.id === unit.id ? 'on' : ''} ${u.id === lifted ? 'lifted' : ''}`}
        onPointerDown={(e) => { if (e.button === 0) { const p = toSvg(e); setSel({ unit: u.id }); setDrag({ kind: 'move', id: u.id, from: p, at: p, moved: false, box: viewBox }) } }}>
        <rect x={b.x} y={b.y} width={b.w} height={b.h} rx={0.8} />
        {all.filter((o) => o.cube.unitId === u.id).map((o) => {
          const spare = o.cube.id === built.overflowCubeId
          return (
            <g key={o.cube.id} className={`cube ${o.cube.id === sel.cube ? 'on' : ''} ${spare ? 'spare' : ''}`}
              onClick={(e) => { e.stopPropagation(); setSel({ unit: u.id, cube: o.cube.id }) }}>
              <rect x={o.x} y={Y(o.y + o.cube.h)} width={o.cube.w} height={o.cube.h} rx={0.6} />
              {spare && <text x={o.x + o.cube.w / 2} y={Y(o.y + o.cube.h / 2)}>spare</text>}
            </g>
          )
        })}
      </g>
    )
  }
  const handles = () => {
    const b = unitBox(unit)
    const grab = (sides: boolean, tops: boolean) => (e: React.PointerEvent) => {
      if (e.button) return
      e.stopPropagation()
      setDrag({ kind: 'size', id: unit.id, from: toSvg(e), rows: unit.rows, cols: unit.cols, sides, tops, box: viewBox })
    }
    return (
      <g className="handles">
        <rect className="ew" x={b.x + b.w - 1.5} y={b.y + b.h / 2 - 8} width={3} height={16} rx={1.5} onPointerDown={grab(true, false)}><title>Drag to change the columns</title></rect>
        <rect className="ns" x={b.x + b.w / 2 - 8} y={b.y - 1.5} width={16} height={3} rx={1.5} onPointerDown={grab(false, true)}><title>Drag to change the rows</title></rect>
        <circle className="nesw" cx={b.x + b.w} cy={b.y} r={2.6} onPointerDown={grab(true, true)}><title>Drag to change the rows and columns</title></circle>
      </g>
    )
  }
  const dropMark = () => {
    if (!drop) return null
    if ('between' in drop) {
      const k = drop.between
      const x = k === 0 ? left - 3 : k === columns.length ? right + 3 : (columns[k - 1].x + columns[k - 1].w + columns[k].x) / 2
      return <rect className="drop" x={x - 0.8} y={-top} width={1.6} height={top - stand} rx={0.8} />
    }
    const st = columns.find((c) => c.units[0].stack === drop.stack)!
    const rest = st.units.filter((u) => u.id !== drag!.id).map(unitBox)
    const y = rest.length === 0 ? Y(stand) : drop.index === 0 ? rest[0].y - 1.5 : rest[drop.index - 1].y + rest[drop.index - 1].h + 1.5
    return <rect className="drop" x={st.x} y={y - 0.8} width={st.w} height={1.6} rx={0.8} />
  }

  return (
    <Dialog title={`Shelves · ${built.cubes.length} cubes`} onClose={onClose} className="shelves" footer={<button onClick={addStack}>Add a stack</button>}>
      <div className="shelf-edit">
        <div className="drawing">
          <svg ref={svg} viewBox={drag?.box ?? viewBox} role="img" aria-label="The shelf front" className={drag ? 'dragging' : ''}
            onClickCapture={(e) => { if (justDragged.current) { e.stopPropagation(); justDragged.current = false } }}>
            {stand > 0 && columns.map((st, k) => {
              const bottom = unitBox(st.units[st.units.length - 1])
              return (
                <g key={k} className="stand">
                  <rect x={bottom.x} y={Y(stand)} width={bottom.w} height={5} />
                  <rect x={bottom.x + 1} y={Y(stand - 5)} width={4} height={stand - 5} />
                  <rect x={bottom.x + bottom.w - 5} y={Y(stand - 5)} width={4} height={stand - 5} />
                </g>
              )
            })}
            {units.map(drawUnit)}
            {!lifted && handles()}
            {dropMark()}
            {lifted && drag?.kind === 'move' && (
              <g className="ghost" transform={`translate(${drag.at.x - drag.from.x} ${drag.at.y - drag.from.y})`}>{drawUnit(units.find((u) => u.id === lifted)!)}</g>
            )}
          </svg>
          <p className="hint">{Math.round(right - left)} cm wide · {Math.round(top)} cm tall. Drag a unit onto, under or beside another to move it. Drag the handles of the selected unit to resize it. Click a cube to pick it.</p>
        </div>

        <div className="inspector">
          <label className="field">Unit <input value={unit.name} aria-label="Unit name" onChange={(e) => setUnit({ name: e.target.value })} /></label>
          <div className="row">
            <div className="field">Rows <Stepper label="Rows" value={unit.rows} onChange={(rows) => setUnit({ rows, name: gridName(unit, rows, unit.cols) })} /></div>
            <div className="field">Columns <Stepper label="Columns" value={unit.cols} onChange={(cols) => setUnit({ cols, name: gridName(unit, unit.rows, cols) })} /></div>
          </div>
          <div className="field">Cube inside: width × height × depth (cm)
            <div className="dims3">
              <Num label="Width" min={1} value={unit.cube.w} onChange={(w) => setUnit({ cube: { ...unit.cube, w } })} />
              <Num label="Height" min={1} value={unit.cube.h} onChange={(h) => setUnit({ cube: { ...unit.cube, h } })} />
              <Num label="Depth" min={1} value={unit.cube.d} onChange={(d) => setUnit({ cube: { ...unit.cube, d } })} />
            </div>
          </div>
          <div className="field">Move
            <div className="moves">
              <button disabled={at <= 0} onClick={() => swap(sameStack[at - 1])} aria-label="Move up">↑</button>
              <button disabled={at >= sameStack.length - 1} onClick={() => swap(sameStack[at + 1])} aria-label="Move down">↓</button>
              <button disabled={sameStack.length === 1 && stackIds[0] === unit.stack} onClick={() => toStack(-1)} aria-label="Move left">←</button>
              <button disabled={sameStack.length === 1 && stackIds[stackIds.length - 1] === unit.stack} onClick={() => toStack(1)} aria-label="Move right">→</button>
            </div>
          </div>
          <div className="row">
            <button onClick={addAbove}>Add on top</button>
            <button disabled={units.length === 1} onClick={remove}>Remove unit</button>
          </div>

          {cube && (
            <div className="field">Cube: row {cube.row + 1}, column {cube.col + 1}
              {cube.id === built.overflowCubeId
                ? <p className="hint">Spare parts and boxes that do not fit go here.</p>
                : <button onClick={() => onChange({ ...shelf, overflowCubeId: cube.id })}>Put spare parts here</button>}
            </div>
          )}

          <div className="row">
            <div className="field">Stand
              {shelf.standHeight > 0
                ? <div className="with-button">
                    <Num label="Stand height (cm)" min={1} value={shelf.standHeight} onChange={(standHeight) => onChange({ ...shelf, standHeight })} />
                    <button onClick={() => { setLastStand(shelf.standHeight); onChange({ ...shelf, standHeight: 0 }) }} aria-label="Remove the stand" title="Remove the stand">×</button>
                  </div>
                : <button onClick={() => onChange({ ...shelf, standHeight: lastStand })}>Add a stand</button>}
            </div>
            <label className="field">Gap to wall (cm) <Num label="Gap to the wall" value={shelf.wallGap} onChange={(wallGap) => onChange({ ...shelf, wallGap })} /></label>
          </div>
        </div>
      </div>
    </Dialog>
  )
}
