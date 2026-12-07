import { buildShelf, KALLAX, type ShelfConfig } from '../core/data'
import type { Unit } from '../core/types'
import { Dialog, Num } from './Dialog'

/** Edit the shelving units: grid, cube size, which stack they stand in, and the overflow cube. */
export function Shelves({ shelf, onChange, onClose }: { shelf: ShelfConfig; onChange: (s: ShelfConfig) => void; onClose: () => void }) {
  const units = shelf.units
  const setUnit = (i: number, change: Partial<Unit>) => onChange({ ...shelf, units: units.map((u, j) => (j === i ? { ...u, ...change } : u)) })
  const move = (i: number, by: number) => {
    const next = [...units]
    ;[next[i], next[i + by]] = [next[i + by], next[i]]
    onChange({ ...shelf, units: next })
  }
  const add = () => onChange({
    ...shelf,
    units: [...units, { id: `unit-${Date.now()}`, name: 'Kallax 2×2', rows: 2, cols: 2, cube: KALLAX, stack: Math.max(...units.map((u) => u.stack)) + 1 }],
  })
  const built = buildShelf(shelf)
  const stackCount = Math.max(...units.map((u) => u.stack)) + 2

  return (
    <Dialog title={`Shelves · ${built.cubes.length} cubes`} onClose={onClose} footer={<button onClick={add}>Add a unit</button>}>
      <p className="hint">Units in the same stack stand on each other, in list order from the top. Stacks stand side by side, stack 1 on the left.</p>
      <table className="grid">
        <thead><tr><th>Name</th><th>Rows</th><th>Columns</th><th>Cube inside (w × h × d cm)</th><th>Stack</th><th /></tr></thead>
        <tbody>
          {units.map((u, i) => (
            <tr key={u.id}>
              <td><input className="name" value={u.name} aria-label="Name" onChange={(e) => setUnit(i, { name: e.target.value })} /></td>
              <td><Num label="Rows" step={1} min={1} value={u.rows} onChange={(v) => setUnit(i, { rows: Math.round(v) })} /></td>
              <td><Num label="Columns" step={1} min={1} value={u.cols} onChange={(v) => setUnit(i, { cols: Math.round(v) })} /></td>
              <td className="dims">
                <Num label="Width" min={1} value={u.cube.w} onChange={(w) => setUnit(i, { cube: { ...u.cube, w } })} />
                <Num label="Height" min={1} value={u.cube.h} onChange={(h) => setUnit(i, { cube: { ...u.cube, h } })} />
                <Num label="Depth" min={1} value={u.cube.d} onChange={(d) => setUnit(i, { cube: { ...u.cube, d } })} />
              </td>
              <td>
                <select value={u.stack} aria-label="Stack" onChange={(e) => setUnit(i, { stack: +e.target.value })}>
                  {Array.from({ length: stackCount }, (_, s) => <option key={s} value={s}>{s + 1}</option>)}
                </select>
              </td>
              <td className="actions">
                <button disabled={i === 0} onClick={() => move(i, -1)} aria-label="Move up">↑</button>
                <button disabled={i === units.length - 1} onClick={() => move(i, 1)} aria-label="Move down">↓</button>
                <button disabled={units.length === 1} onClick={() => onChange({ ...shelf, units: units.filter((_, j) => j !== i) })}>Remove</button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="row3">
        <label className="field">Stand height (cm) <Num label="Stand height" value={shelf.standHeight} onChange={(standHeight) => onChange({ ...shelf, standHeight })} /></label>
        <label className="field">Gap to the wall (cm) <Num label="Gap to the wall" value={shelf.wallGap} onChange={(wallGap) => onChange({ ...shelf, wallGap })} /></label>
        <label className="field">Overflow cube (spare parts)
          <select value={built.overflowCubeId} onChange={(e) => onChange({ ...shelf, overflowCubeId: e.target.value })}>
            {built.cubes.map((c) => (
              <option key={c.id} value={c.id}>{units.find((u) => u.id === c.unitId)!.name}: row {c.row + 1}, column {c.col + 1}</option>
            ))}
          </select>
        </label>
      </div>
    </Dialog>
  )
}
