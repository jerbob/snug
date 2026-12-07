import { useEffect, useMemo, useRef, useState } from 'react'
import { applyCollection, buildShelf, rulesFor } from '../core/data'
import type { Score } from '../core/rules'
import type { Layout } from '../core/types'
import { canonical, type Config, imported, useConfig } from './config'
import { Games } from './Games'
import { Help } from './Help'
import { ShelfMap, Shelves } from './Shelves'
import { View3D } from './View3D'
import type { RunMessage, RunRequest } from './worker'

interface Result {
  layout: Layout
  score: Score
  ms?: number
  progress?: number
}

const pct = (v: number) => `${Math.round(v * 100)}%`

/** Seeds that run at once, one worker each. The best result wins: seeds differ more than extra steps help. */
const PARALLEL = Math.max(1, Math.min(4, (navigator.hardwareConcurrency ?? 2) - 1))

/** The shelf on the left. All settings and results on the right. */
export function App() {
  const [tidy, setTidy] = useState(3)
  const [seed, setSeed] = useState(1)
  const [iterations, setIterations] = useState(10000)
  const [runId, setRunId] = useState(0)
  const [result, setResult] = useState<Result | null>(null)
  const [running, setRunning] = useState(false)
  const workers = useRef<Worker[]>([])
  const [config, setConfig] = useConfig()
  const [editing, setEditing] = useState<'games' | 'shelves' | 'help' | null>(null)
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
  const rules = useMemo(() => rulesFor(config.shelf), [config.shelf])

  const openEditor = (which: 'games' | 'shelves') => { before.current = config; setEditing(which) }
  // Plan again when an editor closes with changes. Changes that were undone do not count: compare the contents.
  const closeEditor = () => { setEditing(null); if (canonical(before.current) !== canonical(config)) setRunId((n) => n + 1) }

  const stop = () => { workers.current.forEach((w) => w.terminate()); workers.current = []; setRunning(false) }

  const run = () => {
    stop()
    setRunning(true)
    const t = performance.now()
    const done = Array<number>(PARALLEL).fill(0)
    let best: Result | null = null
    let left = PARALLEL
    workers.current = done.map((_, i) => {
      const w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
      w.onmessage = ({ data }: MessageEvent<RunMessage>) => {
        done[i] = data.type === 'progress' ? data.done / data.total : 1
        if (!best || data.score.value > best.score.value) best = { layout: data.layout, score: data.score }
        const progress = done.reduce((a, b) => a + b) / PARALLEL
        if (data.type === 'done' && --left === 0) { setResult({ ...best, ms: performance.now() - t }); stop() }
        else setResult({ ...best, progress })
      }
      w.postMessage({ algo: 'stacks', seed: seed + i, iterations, tidy: tidy / 100, games, shelf, rules } satisfies RunRequest)
      return w
    })
  }

  // Run again when the tidiness changes, or when "Run" is pressed.
  useEffect(() => { run(); return stop }, [tidy, runId])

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
          <p>{games.length} games · {shelf.cubes.length} cubes · {rules.maxBackOverhang} cm gap to the wall</p>
          <button className="help" onClick={() => setEditing('help')} aria-label="How Snug plans the shelves" title="How Snug plans the shelves">?</button>
        </header>
        <div className="row">
          <button onClick={() => openEditor('games')}>Games…</button>
          <button onClick={() => openEditor('shelves')}>Shelves…</button>
        </div>

        <label className="field">
          <span>Tidiness: one extra gap corner costs <b>{tidy}%</b> fill</span>
          <input type="range" min={0} max={5} step={0.5} value={tidy} onChange={(e) => setTidy(+e.target.value)} style={{ '--fill': `${(tidy / 5) * 100}%` } as React.CSSProperties} />
        </label>
        <div className="row">
          <label className="field">First seed <input type="number" value={seed} onChange={(e) => setSeed(+e.target.value)} /></label>
          <label className="field">Annealing steps <input type="number" step={500} min={100} value={iterations} onChange={(e) => setIterations(+e.target.value)} /></label>
        </div>
        {running
          ? <button onClick={stop}>Stop</button>
          : <button className="primary" onClick={() => setRunId((n) => n + 1)}>Run</button>}

        {behind.length > 0 && (
          <details className="behind">
            <summary>{behind.length} games in the back row, hidden</summary>
            <ul>{behind.map((p) => <li key={p.gameId} className="pair"><span title={gameById.get(p.gameId)?.name}>{to(p.cubeId, gameById.get(p.gameId)?.name, p.gameId)}</span>{to(p.cubeId, cubeName(p.cubeId))}</li>)}</ul>
          </details>
        )}

        {result && result.layout.unplaced.length > 0 && (
          <details className="unplaced" open>
            <summary>{result.layout.unplaced.length} games not placed</summary>
            <ul>{result.layout.unplaced.map((u) => <li key={u.gameId}>{gameById.get(u.gameId)?.name}: {u.reason}</li>)}</ul>
          </details>
        )}
        <ShelfMap shelf={shelf} onClick={() => openEditor('shelves')} />
      </aside>

      {editing === 'games' && (
        <Games imported={imported} collection={config.collection} onChange={(collection) => setConfig((c) => ({ ...c, collection }))} onClose={closeEditor} />
      )}
      {editing === 'help' && <Help onClose={() => setEditing(null)} />}
      {editing === 'shelves' && (
        <Shelves shelf={config.shelf} onChange={(shelf) => setConfig((c) => ({ ...c, shelf }))} onClose={closeEditor} />
      )}
    </main>
  )
}
