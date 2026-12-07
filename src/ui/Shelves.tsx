import { useState } from 'react'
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

  // The drawing, in cm: x as in the 3D view, y flipped so that the floor is at the bottom.
  const all = [...origins.values()]
  const top = Math.max(...all.map((o) => o.y + o.cube.h)) + PANEL
  const left = columns[0].x, right = columns[columns.length - 1].x + columns[columns.length - 1].w
  const M = 6
  const Y = (y: number) => top - y
  const stand = shelf.standHeight
  const unitBox = (u: Unit) => {
    const cs = all.filter((o) => o.cube.unitId === u.id)
    const x0 = Math.min(...cs.map((o) => o.x)) - PANEL, x1 = Math.max(...cs.map((o) => o.x + o.cube.w)) + PANEL
    const y0 = Math.min(...cs.map((o) => o.y)) - PANEL, y1 = Math.max(...cs.map((o) => o.y + o.cube.h)) + PANEL
    return { x: x0, y: Y(y1), w: x1 - x0, h: y1 - y0 }
  }

  return (
    <Dialog title={`Shelves · ${built.cubes.length} cubes`} onClose={onClose} className="shelves" footer={<button onClick={addStack}>Add a stack</button>}>
      <div className="shelf-edit">
        <div className="drawing">
          <svg viewBox={`${left - M} ${-M} ${right - left + 2 * M} ${top + 2 * M}`} role="img" aria-label="The shelf front">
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
            {units.map((u) => {
              const b = unitBox(u)
              return (
                <g key={u.id} className={`unit ${u.id === unit.id ? 'on' : ''}`} onClick={() => setSel({ unit: u.id })}>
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
            })}
          </svg>
          <p className="hint">{Math.round(right - left)} cm wide · {Math.round(top)} cm tall. Click a unit to edit it, or a cube to pick it.</p>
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
