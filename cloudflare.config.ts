// Deploy: npm run deploy
// A static site: Cloudflare serves dist/ at snug.jerbob.me.
export default {
  worker: {
    name: 'snug',
    compatibilityDate: '2026-11-23',
    domains: ['snug.jerbob.me'],
  },
}
