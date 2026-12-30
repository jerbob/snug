// Deploy: npm run deploy
// Cloudflare serves the static site at snug.jerbob.me. The Worker in src/worker.ts answers /api/* only.
import { bindings, defineConfig, exports } from "cf/config";

export default defineConfig({
  worker: {
    name: "snug",
    compatibilityDate: "2026-11-23",
    domains: ["snug.jerbob.me"],
    entrypoint: "./src/worker.ts",
    // The Google file goes through the Worker, because the asset server redirects *.html to the name without .html.
    // Any other address with no file gets public/404.html.
    assets: {
      runWorkerFirst: ["/api/*", "/mcp", "/google*.html"],
      notFoundHandling: "404-page",
    },
    env: {
      BGG_TOKEN: bindings.secret(),
      // Checks the Turnstile tokens from the Games window.
      TURNSTILE_SECRET: bindings.secret(),
      // BGG lookups per visitor: 5 a minute. Answers from the cache do not count.
      VISITOR_LIMIT: bindings.rateLimit({
        namespace: "1001",
        simple: { limit: 5, period: 60 },
      }),
      // Requests to BGG for the whole site: see BUDGET in src/worker.ts.
      BGG_BUDGET: bindings.durableObject({
        worker: "snug",
        exportName: "BggBudget",
      }),
      // Public facts about BGG games (migrations/, src/games.ts).
      GAMES: bindings.d1({
        name: "snug-games",
        id: "63df7383-9549-45f7-b9e5-cdcd09f9e9ec",
      }),
    },
    exports: { BggBudget: exports.durableObject({ storage: "sqlite" }) },
  },
});
