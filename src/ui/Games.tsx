import { useMemo, useState } from 'react'
import { applyCollection, type CollectionConfig, type GameEdit } from '../core/data'
import type { Dims, Game } from '../core/types'
import { Dialog, Num } from './Dialog'
import { gameColor } from './geometry'

/** Edit the games: on the shelves or not, name, box size and color. Edits sit on top of the BGG import. */
export function Games({ imported, collection, onChange, onClose }: {
  imported: Game[]; collection: CollectionConfig; onChange: (c: CollectionConfig) => void; onClose: () => void
}) {
  const [filter, setFilter] = useState('')
  const games = useMemo(() => applyCollection(imported, collection).sort((a, b) => a.name.localeCompare(b.name)), [imported, collection])
  const shown = games.filter((g) => g.name.toLowerCase().includes(filter.toLowerCase()))
  const onShelf = games.filter((g) => !g.excluded).length

  const edit = (id: string, change: GameEdit) => {
    const custom = collection.added.find((g) => g.id === id)
    if (custom) onChange({ ...collection, added: collection.added.map((g) => (g.id === id ? { ...g, ...change } : g)) })
    else onChange({ ...collection, edits: { ...collection.edits, [id]: { ...collection.edits[id], ...change } } })
  }
  const reset = (id: string) => {
    const { [id]: _, ...edits } = collection.edits
    onChange({ ...collection, edits })
  }
  const remove = (id: string) => onChange({ ...collection, added: collection.added.filter((g) => g.id !== id) })
  const add = () => {
    const id = `custom-${Date.now()}`
    onChange({ ...collection, added: [...collection.added, { id, name: 'New game', dims: [30, 30, 7] }] })
    setFilter('')
  }

  return (
    <Dialog
      title={`Games · ${onShelf} of ${games.length} on the shelves`}
      onClose={onClose}
      footer={<>
        <button onClick={add}>Add a game</button>
        <button onClick={() => confirm('Undo all your changes to the games?') && onChange({ edits: {}, added: [] })}>Undo all changes</button>
      </>}
    >
      <input className="filter" placeholder="Find a game" value={filter} onChange={(e) => setFilter(e.target.value)} />
      <p className="hint">Sizes are the three sides of the box in cm, in any order. Changes here are kept in this browser. A BGG re-import keeps them.</p>
      <table className="grid">
        <thead><tr><th>Shelf</th><th>Name</th><th>Size (cm)</th><th>Color</th><th /></tr></thead>
        <tbody>
          {shown.map((g) => (
            <tr key={g.id} className={g.excluded ? 'off' : ''}>
              <td><input type="checkbox" aria-label="On the shelves" checked={!g.excluded} onChange={(e) => edit(g.id, { excluded: !e.target.checked })} /></td>
              <td><input className="name" value={g.name} aria-label="Name" onChange={(e) => edit(g.id, { name: e.target.value })} /></td>
              <td className="dims">
                {g.dims.map((v, i) => (
                  <Num key={i} label={`Side ${i + 1}`} value={v} min={0.1} onChange={(n) => edit(g.id, { dims: g.dims.map((x, j) => (j === i ? n : x)) as Dims })} />
                ))}
              </td>
              <td><input type="color" aria-label="Color" value={g.color?.startsWith('#') ? g.color : toHex(gameColor(g.id, g.baseId))} onChange={(e) => edit(g.id, { color: e.target.value })} /></td>
              <td>
                {g.custom ? <button onClick={() => remove(g.id)}>Remove</button>
                  : g.edited ? <button onClick={() => reset(g.id)} title="Back to the BGG values">Undo</button>
                  : <a href={`https://boardgamegeek.com/boardgame/${g.id}`} target="_blank" rel="noreferrer">BGG</a>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Dialog>
  )
}

/** Any CSS color as #rrggbb, for the color input. */
function toHex(css: string): string {
  const ctx = document.createElement('canvas').getContext('2d')!
  ctx.fillStyle = css
  return ctx.fillStyle
}
