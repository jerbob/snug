import { useState } from 'react'
import { Dialog } from './Dialog'
import type { Save } from './config'

/**
 * Named saves of the whole setup, and a reset of everything. Deletes and the reset ask for a second click.
 * "Unsaved configuration" is the last setup that matched no save. It keeps itself up to date.
 */
export function Saves<R>({ saves, unsaved, current, onSave, onLoad, onCopy, onDelete, onReset, onClose }: {
  saves: Save<R>[]; unsaved: Save<R> | null; current: Save<R> | null
  onSave: (name: string) => void; onLoad: (s: Save<R>) => void; onCopy: (s: Save<R>) => void; onDelete: (s: Save<R>) => void
  onReset: () => void; onClose: () => void
}) {
  const [name, setName] = useState('')
  // The button that waits for its second click.
  const [armed, setArmed] = useState<string | null>(null)
  const twice = (id: string, act: () => void) => () => { if (armed === id) { setArmed(null); act() } else setArmed(id) }
  const list = unsaved ? [unsaved, ...saves] : saves
  return (
    <Dialog title="Saves" className="narrow saves" onClose={onClose}>
      <p className="hint">A save keeps your games, shelves, settings and the plan on the screen. Changes that match no save go to "Unsaved configuration". Saves stay in this browser.</p>
      <form className="save-new" onSubmit={(e) => { e.preventDefault(); onSave(name.trim() || `Save ${saves.length + 1}`); setName('') }}>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder={`Save ${saves.length + 1}`} aria-label="Name of the save" />
        <button className="primary">Save</button>
      </form>
      {list.length > 0
        ? <ul className="save-list">{list.map((s) => (
            <li key={s.at} className={s === current ? 'on' : ''}>
              <span className="name" title={s.name}>{s.name}{s === current && <span className="when"> · on screen</span>}</span>
              <span className="when">{new Date(s.at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}</span>
              <button onClick={() => onLoad(s)} disabled={s === current}>Load</button>
              <button onClick={() => onCopy(s)} title={s === unsaved ? 'Keep it as a named save' : 'Make a copy of this save'}>Copy</button>
              <button onClick={twice(`del-${s.at}`, () => onDelete(s))}>{armed === `del-${s.at}` ? 'Sure?' : 'Delete'}</button>
            </li>
          ))}</ul>
        : <p className="hint">No saves yet.</p>}
      <h4 className="group">Start again</h4>
      <button onClick={twice('reset', onReset)}>
        {armed === 'reset' ? 'Click again to clear your game edits, shelves and settings. An unsaved setup is kept as a save.' : 'Reset everything to the defaults'}
      </button>
    </Dialog>
  )
}
