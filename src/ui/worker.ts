import { algorithms } from '../core/pack'
import { score } from '../core/rules'
import type { Layout } from '../core/types'
import { games, rules, shelf } from './collection'

export interface RunRequest { algo: string; seed: number; iterations: number }
export type RunMessage =
  | { type: 'progress'; done: number; total: number; layout: Layout; score: ReturnType<typeof score> }
  | { type: 'done'; layout: Layout; score: ReturnType<typeof score>; ms: number }

const post = (m: RunMessage) => postMessage(m)

onmessage = ({ data }: MessageEvent<RunRequest>) => {
  const t = performance.now()
  let last = 0
  const layout = algorithms[data.algo].pack({
    games, shelf, rules, seed: data.seed, iterations: data.iterations,
    onProgress: (done, best) => {
      if (performance.now() - last < 200) return
      last = performance.now()
      post({ type: 'progress', done, total: data.iterations, layout: best, score: score(best, shelf, games) })
    },
  })
  post({ type: 'done', layout, score: score(layout, shelf, games), ms: performance.now() - t })
}
