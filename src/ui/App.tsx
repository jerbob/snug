import { useEffect, useRef, useState } from 'react'
import { algorithms } from '../core/algorithms'
import type { Score } from '../core/rules'
import type { Layout } from '../core/types'
import { gameById, games, rules, shelf } from './collection'
import { FrontView } from './FrontView'
import { View3D } from './View3D'
import type { RunMessage, RunRequest } from './worker'

interface Result {
  layout: Layout
  score: Score
  ms?: number
  progress?: number
}

const pct = (v: number) => `${Math.round(v * 100)}%`

function Panel({ initialAlgo, initialTidy, seed, iterations, runId }: { initialAlgo: string; initialTidy: number; seed: number; iterations: number; runId: number }) {
  const [algo, setAlgo] = useState(initialAlgo)
  const [tidy, setTidy] = useState(initialTidy)
  const [view, setView] = useState<'front' | '3d'>('front')
  const [result, setResult] = useState<Result | null>(null)
  const [running, setRunning] = useState(false)
  const worker = useRef<Worker | null>(null)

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
    w.postMessage({ algo, seed, iterations, tidy: tidy / 100 } satisfies RunRequest)
  }

  // Run again when the algorithm changes or when "Run both" is pressed.
  useEffect(() => { run(); return stop }, [algo, tidy, runId])

  const s = result?.score
  return (
    <section className="panel">
      <header>
        <select value={algo} onChange={(e) => setAlgo(e.target.value)} aria-label="Algorithm">
          {Object.entries(algorithms).map(([key, a]) => <option key={key} value={key}>{a.name}</option>)}
        </select>
        <div className="toggle" role="group" aria-label="View">
          <button className={view === 'front' ? 'on' : ''} onClick={() => setView('front')}>Front</button>
          <button className={view === '3d' ? 'on' : ''} onClick={() => setView('3d')}>3D</button>
        </div>
        {running && <button onClick={stop}>Stop</button>}
      </header>
      <label className="tidy">
        <span>Tidiness: one extra gap corner costs <b>{tidy}%</b> fill</span>
        <input type="range" min={0} max={5} step={0.5} value={tidy} onChange={(e) => setTidy(+e.target.value)} />
      </label>

      <dl className="stats">
        <div><dt>Worst main cube</dt><dd>{s ? pct(s.minFill) : '…'}</dd></div>
        <div><dt>Average main cube</dt><dd>{s ? pct(s.avgFill) : '…'}</dd></div>
        <div><dt>Extra gap corners</dt><dd>{s?.totalExtraCorners ?? '…'}</dd></div>
        <div><dt>Not placed</dt><dd>{result?.layout.unplaced.length ?? '…'}</dd></div>
        <div><dt>Time</dt><dd>{running ? `${pct(result?.progress ?? 0)} done` : result?.ms ? `${(result.ms / 1000).toFixed(1)} s` : '…'}</dd></div>
      </dl>

      {result && (view === 'front'
        ? <FrontView shelf={shelf} layout={result.layout} fills={result.score.fills} corners={result.score.extraCorners} />
        : <View3D shelf={shelf} layout={result.layout} rules={rules} />)}

      {result && result.layout.unplaced.length > 0 && (
        <details className="unplaced">
          <summary>{result.layout.unplaced.length} games not placed</summary>
          <ul>
            {result.layout.unplaced.map((u) => <li key={u.gameId}>{gameById.get(u.gameId)!.name}: {u.reason}</li>)}
          </ul>
        </details>
      )}
    </section>
  )
}

export function App() {
  const [seed, setSeed] = useState(1)
  const [iterations, setIterations] = useState(15000)
  const [runId, setRunId] = useState(0)

  return (
    <main>
      <header className="top">
        <h1>Snug</h1>
        <p>{games.length} games · {shelf.cubes.length} Kallax cubes · {rules.maxBackOverhang} cm gap to the wall</p>
        <div className="controls">
          <label>Seed <input type="number" value={seed} onChange={(e) => setSeed(+e.target.value)} /></label>
          <label>Annealing steps <input type="number" step={500} min={100} value={iterations} onChange={(e) => setIterations(+e.target.value)} /></label>
          <button className="primary" onClick={() => setRunId((n) => n + 1)}>Run both</button>
        </div>
      </header>
      <div className="compare">
        <Panel initialAlgo="annealCubes" initialTidy={5} seed={seed} iterations={iterations} runId={runId} />
        <Panel initialAlgo="stacks" initialTidy={3} seed={seed} iterations={iterations} runId={runId} />
      </div>
    </main>
  )
}
