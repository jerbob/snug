// Compares the algorithms on the real collection. Run with: BENCH=1 npx vitest run bench
import { readFileSync } from 'node:fs'
import { describe, it } from 'vitest'
import { MY_EXCLUDED, MY_RULES, myShelf, parseSizes } from './data'
import { algorithms } from './pack'
import { score } from './rules'

describe.skipIf(!process.env.BENCH)('bench', () => {
  it('prints scores', () => {
    const games = parseSizes(readFileSync('data/jerblob-sizes.tsv', 'utf8'), MY_EXCLUDED)
    const shelf = myShelf()
    for (const [key, { pack }] of Object.entries(algorithms)) {
      const t = performance.now()
      const layout = pack({ games, shelf, rules: MY_RULES, seed: 1, iterations: Number(process.env.ITER ?? 500) })
      const s = score(layout, shelf, games)
      const pct = (v: number) => Math.round(v * 100) + '%'
      console.log(key, Math.round(performance.now() - t) + ' ms', 'min', pct(s.minFill), 'avg', pct(s.avgFill), 'gaps', s.gaps,
        'unplaced', layout.unplaced.length, Object.values(s.fills).map(pct).join(' '))
    }
  }, 600_000)
})
