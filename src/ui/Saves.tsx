import { useState } from 'react'
import { Dialog } from './Dialog'
import type { Save } from './config'

/** Named saves of the whole setup, and a reset of everything. Deletes and the reset ask for a second click. */
export function Saves<R>({ saves, onSave, onLoad, onDelete, onReset, onClose }: {
  saves: Save<R>[]; onSave: (name: string) => void; onLoad: (s: Save<R>) => void; onDelete: (at: number) => void; onReset: () => void; onClose: () => void
}) {
  const [name, setName] = useState('')
  // The button that waits for its second click.
  const [armed, setArmed] = useState<string | null>(null)
  const twice = (id: string, act: () => void) => () => { if (armed === id) { setArmed(null); act() } else setArmed(id) }
  return (
    <Dialog title="Saves" className="narrow saves" onClose={onClose}>
      <p className="hint">A save keeps your games, shelves, settings and the plan on the screen. Saves stay in this browser.</p>
      <form className="save-new" onSubmit={(e) => { e.preventDefault(); onSave(name.trim() || `Save ${saves.length + 1}`); setName('') }}>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder={`Save ${saves.length + 1}`} aria-label="Name of the save" />
        <button className="primary">Save</button>
      </form>
      {saves.length > 0
        ? <ul className="save-list">{saves.map((s) => (
            <li key={s.at}>
              <span className="name" title={s.name}>{s.name}</span>
              <span className="when">{new Date(s.at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}</span>
              <button onClick={() => onLoad(s)}>Load</button>
              <button onClick={twice(`del-${s.at}`, () => onDelete(s.at))}>{armed === `del-${s.at}` ? 'Sure?' : 'Delete'}</button>
            </li>
          ))}</ul>
        : <p className="hint">No saves yet.</p>}
      <h4 className="group">Start again</h4>
      <button onClick={twice('reset', onReset)}>
        {armed === 'reset' ? 'Click again to clear your game edits, shelves and settings' : 'Reset everything to the defaults'}
      </button>
    </Dialog>
  )
}
