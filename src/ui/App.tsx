import { useEffect, useMemo, useRef, useState } from 'react'
import { applyCollection, buildShelf, rulesFor } from '../core/data'
import type { Score } from '../core/rules'
import type { Layout } from '../core/types'
import { canonical, type Config, count, DEFAULT_CONFIG, DEFAULT_TUNING, imported, type Save, type Tuning, useConfig, useStored, useTuning } from './config'
import { Games } from './Games'
import { Help } from './Help'
import { Saves } from './Saves'
import { ShelfMap, Shelves } from './Shelves'
import { View3D } from './View3D'
import type { RunMessage, RunRequest } from './worker'

interface Result {
  layout: Layout
  score: Score
  ms?: number
  progress?: number
  /** The settings that made this plan, once it is done. A plan in progress has none. */
  key?: string
}

/** A slider with its label above it. The track fills up to the thumb. */
function Slider({ label, value, min = 0, max, step, onChange }: { label: string; value: number; min?: number; max: number; step: number; onChange: (v: number) => void }) {
  return (
    <label className="field">
      <span>{label}</span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(+e.target.value)}
        style={{ '--fill': `${((value - min) / (max - min)) * 100}%` } as React.CSSProperties} />
    </label>
  )
}

const pct = (v: number) => `${Math.round(v * 100)}%`

/** Seeds that run at once, one worker each. The best result wins: seeds differ more than extra steps help. */
const PARALLEL = Math.max(1, Math.min(4, (navigator.hardwareConcurrency ?? 2) - 1))

/** The shelf on the left. All settings and results on the right. */
export function App() {
  const [t, setT] = useTuning()
  const set = (k: keyof Tuning) => (v: number) => setT((x) => ({ ...x, [k]: v }))
  const { tidy, seed, iterations } = t
  const setSeed = set('seed'), setIterations = set('iterations')
  const [runId, setRunId] = useState(0)
  // The last finished plan stays after a reload, so the page does not plan again.
  const [result, setResult] = useStored<Result | null>('snug-result', null)
  const [saves, setSaves] = useStored<Save<Result>[]>('snug-saves', [])
  const [running, setRunning] = useState(false)
  const workers = useRef<Worker[]>([])
  const [config, setConfig] = useConfig()
  const [editing, setEditing] = useState<'games' | 'shelves' | 'help' | 'saves' | null>(null)
  const before = useRef<Config | null>(null)
  // The cube open in the 3D view, and a game in it to show, from a link.
  const [view, setView] = useState<{ cube: string | null; game: string | null }>({ cube: null, game: null })
  const showCube = (cube: string) => setView({ cube, game: null })
  const showGame = (game: string, cube: string) => setView({ cube, game })
  // The game under the pointer in a link: the 3D view shows it while the pointer stays.
  const [hover, setHover] = useState<string | null>(null)

  const all = useMemo(() => applyCollection(imported, config.collection), [config.collection])
  const games = useMemo(() => all.filter((g) => !g.excluded), [all])
  const gameById = useMemo(() => new Map(all.map((g) => [g.id, g])), [all])
  const shelf = useMemo(() => buildShelf(config.shelf), [config.shelf])
  const rules = useMemo(() => ({ ...rulesFor(config.shelf), minSupport: t.support / 100, minSupportVolume: t.supportWeight / 100 }), [config.shelf, t.support, t.supportWeight])

  const openEditor = (which: 'games' | 'shelves') => { before.current = config; setEditing(which) }
  const closeEditor = () => setEditing(null)
  // The settings that the plan follows. While an editor is open, the settings from before it opened:
  // the plan changes when the editor closes, and only if the contents changed.
  const settingsKey = canonical({ config: editing === 'games' || editing === 'shelves' ? before.current : config, tuning: { ...t, seed: 0, iterations: 0 } })

  const stop = () => { workers.current.forEach((w) => w.terminate()); workers.current = []; setRunning(false) }

  const run = () => {
    stop()
    setRunning(true)
    const start = performance.now()
    const key = settingsKey
    const done = Array<number>(PARALLEL).fill(0)
    let best: Result | null = null
    let left = PARALLEL
    workers.current = done.map((_, i) => {
      const w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
      w.onmessage = ({ data }: MessageEvent<RunMessage>) => {
        done[i] = data.type === 'progress' ? data.done / data.total : 1
        if (!best || data.score.value > best.score.value) best = { layout: data.layout, score: data.score }
        const progress = done.reduce((a, b) => a + b) / PARALLEL
        if (data.type === 'done' && --left === 0) { setResult({ ...best, ms: performance.now() - start, key }); stop() }
        else setResult({ ...best, progress })
      }
      w.postMessage({ algo: 'stacks', seed: seed + i, iterations, tidy: tidy / 100, weights: { worst: t.worst, minShown: t.minShown, few: t.few / 100, hidden: t.hidden / 100, together: t.together / 100, each: t.each / 100 }, games, shelf, rules } satisfies RunRequest)
      return w
    })
  }

  // Plan again when a setting changes, or when "Generate" is pressed. The seed and the steps wait for Generate.
  // No new plan when the plan on the screen already follows these settings: after a reload, or after loading a save.
  const lastRun = useRef(0)
  useEffect(() => {
    if (runId === lastRun.current && result?.key === settingsKey) return
    lastRun.current = runId
    run()
    return stop
  }, [settingsKey, runId])

  // The save that the page shows. Changes after a load do not touch that save: they go to "Unsaved configuration".
  const [active, setActive] = useStored<number | null>('snug-active', null)
  const [unsaved, setUnsaved] = useStored<Save<Result> | null>('snug-unsaved', null)
  const snapshot = (name: string, at = Date.now()): Save<Result> => ({ name, at, config, tuning: t, result: result?.key ? result : null })
  const same = (s: Save<Result> | null | undefined) => !!s && canonical([s.config, s.tuning]) === canonical([config, t])
  const current = saves.find((s) => s.at === active && same(s)) ?? null
  // Keep every change: when the page matches no save, it is the unsaved configuration.
  useEffect(() => { if (!current) setUnsaved(snapshot('Unsaved configuration')) }, [canonical([config, t]), result?.key, !!current])

  const save = (name: string) => { const s = snapshot(name); setSaves((xs) => [s, ...xs]); setActive(s.at); setUnsaved(null) }
  const load = (s: Save<Result>) => { stop(); setConfig(s.config); setT({ ...DEFAULT_TUNING, ...s.tuning }); setResult(s.result); setActive(s === unsaved ? null : s.at); setEditing(null) }
  // A copy of the unsaved configuration becomes a named save. A copy of a save goes just below it.
  const copy = (s: Save<Result>) => {
    const named = { ...s, name: s === unsaved ? `Save ${saves.length + 1}` : `${s.name} (copy)`, at: Date.now() }
    setSaves((xs) => { const i = xs.indexOf(s); return [...xs.slice(0, i + 1), named, ...xs.slice(i + 1)] })
    if (s === unsaved) { setUnsaved(null); if (same(s)) setActive(named.at) }
  }
  const remove = (s: Save<Result>) => { if (s === unsaved) setUnsaved(null); else setSaves((xs) => xs.filter((x) => x !== s)) }
  // An unsaved setup is kept as a named save first, so a reset loses nothing.
  const resetAll = () => { if (!current) setSaves((xs) => [snapshot('Before the reset'), ...xs]); setConfig(DEFAULT_CONFIG); setT(DEFAULT_TUNING); setActive(null); setEditing(null) }

  const s = result?.score
  const behind = result?.layout.placed.filter((p) => p.z) ?? []
  // The cube that a score is about: the first cube with that value.
  const cubeWith = (values: Record<string, number> | undefined, v: number | undefined) =>
    Object.entries(values ?? {}).find(([, x]) => x === v)?.[0]
  const worst = cubeWith(s?.fills, s?.minFill)
  const fewest = cubeWith(s?.shown, s?.fewestShown)
  // Short names for cubes: the unit name, then the row and column. The id stays for links.
  const cubeName = (id: string, long = false) => {
    const c = shelf.cubes.find((x) => x.id === id)
    const unit = c && shelf.units.find((u) => u.id === c.unitId)
    if (!c || !unit) return id
    return long ? `${unit.name}, row ${c.row + 1}, column ${c.col + 1}` : `${unit.name} · ${c.row + 1}, ${c.col + 1}`
  }
  /** A link that opens a cube, and shows a game in it if there is one. A function, not a component, so links keep their elements. */
  const to = (cube: string | undefined, text: React.ReactNode, game?: string) =>
    cube ? <a className="link" href={`#${cube}`} title={cubeName(cube, true)}
      onMouseEnter={game ? () => setHover(game) : undefined} onMouseLeave={game ? () => setHover(null) : undefined} onClick={(e) => { e.preventDefault(); if (game) showGame(game, cube); else showCube(cube) }}>{text}</a> : text
  return (
    <main className="app">
      {running && <progress className="progress" value={result?.progress ?? 0} aria-label="Progress" />}
      <div className="stage">
        {result && (
          <View3D shelf={shelf} layout={result.layout} rules={rules} gameById={gameById} progress={running ? result?.progress ?? 0 : undefined} picked={view.cube} reveal={view.game} peek={hover} onPick={(cube, game = null) => setView({ cube, game })}>
            {s && (
              <dl className="stats">
                <dt>{to(worst, 'Worst cube')}</dt><dd>{to(worst, pct(s.minFill))}</dd>
                <dt>Average</dt><dd>{pct(s.avgFill)}</dd>
                <dt>Extra corners</dt><dd>{s.totalExtraCorners}</dd>
                <dt>Back row</dt><dd>{behind.length}</dd>
                <dt>{to(fewest, 'Fewest games in a cube')}</dt><dd>{to(fewest, s.fewestShown)}</dd>
                {result.layout.unplaced.length > 0 && <><dt>Unplaced</dt><dd>{result.layout.unplaced.length}</dd></>}
                <dt>Time</dt><dd>{running ? `${pct(result.progress ?? 0)} done` : result.ms ? `${(result.ms / 1000).toFixed(1)} s` : '…'}</dd>
              </dl>
            )}
          </View3D>
        )}
      </div>

      <aside className="side">
        <header className="top">
          <p>{count(games.length, 'game')} · {count(shelf.cubes.length, 'cube')} · {rules.maxBackOverhang} cm gap to the wall</p>
          <button className="help" onClick={() => setEditing('help')} aria-label="How Snug plans the shelves" title="How Snug plans the shelves">?</button>
        </header>
        <div className="row3">
          <button onClick={() => openEditor('games')}>Games…</button>
          <button onClick={() => openEditor('shelves')}>Shelves…</button>
          <button onClick={() => setEditing('saves')}>Saves…</button>
        </div>

        <h4 className="group">Score</h4>
        <Slider label={`Tidiness: one extra gap corner costs ${tidy}% fill`} value={tidy} max={5} step={0.5} onChange={set('tidy')} />
        <Slider label={`The emptiest cube counts ×${t.worst} next to the average`} value={t.worst} max={2} step={0.1} onChange={set('worst')} />
        <Slider label={`Each cube shows at least ${count(t.minShown, 'game')}`} value={t.minShown} min={1} max={6} step={1} onChange={set('minShown')} />
        <Slider label={`An expansion with its base game adds ${t.together}% fill`} value={t.together} max={5} step={0.1} onChange={set('together')} />
        {/* Settings that most people leave alone. New settings go here unless the user says otherwise. */}
        <button className="more-open" popoverTarget="more">More options…</button>
        {/* A popover: no backdrop, so the shelves stay in view. A click outside or Escape closes it. */}
        <div id="more" popover="auto" className="more-pop">
          <div className="more-body">
            <Slider label={`Each game a cube shows below the minimum costs ${t.few}% fill`} value={t.few} max={20} step={1} onChange={set('few')} />
            <Slider label={`Each game a cube shows adds ${t.each}% fill: more games in view against a fuller cube`} value={t.each} max={5} step={0.5} onChange={set('each')} />
            <Slider label={`One cube front of hidden games costs ${t.hidden}% fill`} value={t.hidden} max={20} step={1} onChange={set('hidden')} />
            <h4 className="group">Stability</h4>
            <Slider label={`A box rests on at least ${t.support}% of its bottom`} value={t.support} min={30} max={100} step={5} onChange={set('support')} />
            <Slider label={`The boxes under a box are at least ${t.supportWeight}% of its size`} value={t.supportWeight} max={100} step={5} onChange={set('supportWeight')} />
          </div>
        </div>
        <h4 className="group">Search</h4>
        <div className="row">
          <label className="field">First seed <input type="number" value={seed} onChange={(e) => setSeed(+e.target.value)} /></label>
          <label className="field">Annealing steps <input type="number" step={500} min={100} value={iterations} onChange={(e) => setIterations(+e.target.value)} /></label>
        </div>
        {running
          ? <button onClick={stop}>Stop</button>
          : <button className="primary" onClick={() => setRunId((n) => n + 1)}>Generate</button>}
        <button onClick={() => setT(DEFAULT_TUNING)}>Reset all settings to the defaults</button>

        {behind.length > 0 && (
          <details className="behind">
            <summary>{count(behind.length, 'game')} in the back row, hidden</summary>
            <ul>{behind.map((p) => <li key={p.gameId} className="pair"><span title={gameById.get(p.gameId)?.name}>{to(p.cubeId, gameById.get(p.gameId)?.name, p.gameId)}</span>{to(p.cubeId, cubeName(p.cubeId))}</li>)}</ul>
          </details>
        )}

        {result && result.layout.unplaced.length > 0 && (
          <details className="unplaced" open>
            <summary>{count(result.layout.unplaced.length, 'game')} not placed</summary>
            <ul>{result.layout.unplaced.map((u) => <li key={u.gameId}>{gameById.get(u.gameId)?.name}: {u.reason}</li>)}</ul>
          </details>
        )}
        <ShelfMap shelf={shelf} onClick={() => openEditor('shelves')} />
      </aside>

      {editing === 'games' && (
        <Games imported={imported} collection={config.collection} onChange={(collection) => setConfig((c) => ({ ...c, collection }))} onClose={closeEditor} />
      )}
      {editing === 'help' && <Help onClose={() => setEditing(null)} />}
      {editing === 'saves' && <Saves saves={saves} unsaved={unsaved} current={current ?? (same(unsaved) ? unsaved : null)} onSave={save} onLoad={load} onCopy={copy} onDelete={remove} onReset={resetAll} onClose={() => setEditing(null)} />}
      {editing === 'shelves' && (
        <Shelves shelf={config.shelf} onChange={(shelf) => setConfig((c) => ({ ...c, shelf }))} onClose={closeEditor} />
      )}
    </main>
  )
}
