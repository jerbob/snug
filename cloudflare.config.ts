// Deploy: npm run deploy
// Cloudflare serves the static site at snug.jerbob.me. The Worker in src/worker.ts answers /api/* only.
import { bindings, defineConfig } from 'cf/config'

export default defineConfig({
  worker: {
    name: 'snug',
    compatibilityDate: '2026-11-23',
    domains: ['snug.jerbob.me'],
    entrypoint: './src/worker.ts',
    assets: { runWorkerFirst: ['/api/*'] },
    env: { BGG_TOKEN: bindings.secret() },
  },
})
