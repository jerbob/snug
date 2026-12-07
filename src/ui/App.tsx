import { useEffect, useMemo, useRef, useState } from 'react'
import { algorithms } from '../core/algorithms'
import { applyCollection, buildShelf, rulesFor } from '../core/data'
import type { Score } from '../core/rules'
import type { Layout } from '../core/types'
import { type Config, imported, useConfig } from './config'
import { Games } from './Games'
import { Shelves } from './Shelves'
import { View3D } from './View3D'
import type { RunMessage, RunRequest } from './worker'

interface Result {
  layout: Layout
  score: Score
  ms?: number
  progress?: number
}

const pct = (v: number) => `${Math.round(v * 100)}%`

/** The shelf on the left. All settings and results on the right. */
export function App() {
  const [algo, setAlgo] = useState('stacks')
  const [tidy, setTidy] = useState(3)
  const [seed, setSeed] = useState(1)
  const [iterations, setIterations] = useState(15000)
  const [runId, setRunId] = useState(0)
  const [result, setResult] = useState<Result | null>(null)
  const [running, setRunning] = useState(false)
  const worker = useRef<Worker | null>(null)
  const [config, setConfig] = useConfig()
  const [editing, setEditing] = useState<'games' | 'shelves' | null>(null)
  const before = useRef<Config | null>(null)

  const all = useMemo(() => applyCollection(imported, config.collection), [config.collection])
  const games = useMemo(() => all.filter((g) => !g.excluded), [all])
  const gameById = useMemo(() => new Map(all.map((g) => [g.id, g])), [all])
  const shelf = useMemo(() => buildShelf(config.shelf), [config.shelf])
  const rules = useMemo(() => rulesFor(config.shelf), [config.shelf])

  const openEditor = (which: 'games' | 'shelves') => { before.current = config; setEditing(which) }
  // Plan again when an editor closes with changes.
  const closeEditor = () => { setEditing(null); if (before.current !== config) setRunId((n) => n + 1) }

  const stop = () => { worker.current?.terminate(); worker.current = null; setRunning(false) }

  const run = () => {
    stop()
    const w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
    worker.current = w
    setRunning(true)
    w.onmessage = ({ data }: MessageEvent<RunMessage>) => {
      if (data.type === 'progress') setResult({ layout: data.layout, score: data.score, progress: data.done / data.total })
      else { setResult({ layout: data.layout, score: data.score, ms: data.ms }); stop() }
    }
    w.postMessage({ algo, seed, iterations, tidy: tidy / 100, games, shelf, rules } satisfies RunRequest)
  }

  // Run again when the algorithm or tidiness changes, or when "Run" is pressed.
  useEffect(() => { run(); return stop }, [algo, tidy, runId])

  const s = result?.score
  const behind = result?.layout.placed.filter((p) => p.z) ?? []
  return (
    <main className="app">
      {running && <progress className="progress" value={result?.progress ?? 0} aria-label="Progress" />}
      <div className="stage">{result && <View3D shelf={shelf} layout={result.layout} rules={rules} gameById={gameById} progress={running ? result?.progress ?? 0 : undefined} />}</div>

      <aside className="side">
        <header className="top">
          <p>{games.length} games · {shelf.cubes.length} cubes · {rules.maxBackOverhang} cm gap to the wall</p>
        </header>
        <div className="row">
          <button onClick={() => openEditor('games')}>Games…</button>
          <button onClick={() => openEditor('shelves')}>Shelves…</button>
        </div>

        <label className="field">Algorithm
          <select value={algo} onChange={(e) => setAlgo(e.target.value)}>
            {Object.entries(algorithms).map(([key, a]) => <option key={key} value={key}>{a.name}</option>)}
          </select>
        </label>
        <label className="field">
          <span>Tidiness: one extra gap corner costs <b>{tidy}%</b> fill</span>
          <input type="range" min={0} max={5} step={0.5} value={tidy} onChange={(e) => setTidy(+e.target.value)} />
        </label>
        <div className="row">
          <label className="field">Seed <input type="number" value={seed} onChange={(e) => setSeed(+e.target.value)} /></label>
          <label className="field">Annealing steps <input type="number" step={500} min={100} value={iterations} onChange={(e) => setIterations(+e.target.value)} /></label>
        </div>
        {running
          ? <button onClick={stop}>Stop</button>
          : <button className="primary" onClick={() => setRunId((n) => n + 1)}>Run</button>}

        <dl className="stats">
          <div><dt>Worst cube</dt><dd>{s ? pct(s.minFill) : '…'}</dd></div>
          <div><dt>Average</dt><dd>{s ? pct(s.avgFill) : '…'}</dd></div>
          <div><dt>Extra corners</dt><dd>{s?.totalExtraCorners ?? '…'}</dd></div>
          <div><dt>Unplaced</dt><dd>{result?.layout.unplaced.length ?? '…'}</dd></div>
          <div><dt>Back row</dt><dd>{result ? behind.length : '…'}</dd></div>
          <div><dt>Fewest games in a cube</dt><dd>{s?.fewestShown ?? '…'}</dd></div>
          <div><dt>Time</dt><dd>{running ? `${pct(result?.progress ?? 0)} done` : result?.ms ? `${(result.ms / 1000).toFixed(1)} s` : '…'}</dd></div>
        </dl>

        {behind.length > 0 && (
          <details className="behind">
            <summary>{behind.length} games in the back row, hidden behind the front</summary>
            <ul>{behind.map((p) => <li key={p.gameId}>{gameById.get(p.gameId)?.name}: {p.cubeId}</li>)}</ul>
          </details>
        )}

        {result && result.layout.unplaced.length > 0 && (
          <details className="unplaced" open>
            <summary>{result.layout.unplaced.length} games not placed</summary>
            <ul>{result.layout.unplaced.map((u) => <li key={u.gameId}>{gameById.get(u.gameId)?.name}: {u.reason}</li>)}</ul>
          </details>
        )}
      </aside>

      {editing === 'games' && (
        <Games imported={imported} collection={config.collection} onChange={(collection) => setConfig((c) => ({ ...c, collection }))} onClose={closeEditor} />
      )}
      {editing === 'shelves' && (
        <Shelves shelf={config.shelf} onChange={(shelf) => setConfig((c) => ({ ...c, shelf }))} onClose={closeEditor} />
      )}
    </main>
  )
}
