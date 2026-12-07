# Snug

Snug packs your board game collection onto your shelves with as little empty space as possible.

See [docs/DESIGN.md](docs/DESIGN.md) for the design.

## Run

```sh
npm install
npm run dev      # open the URL that Vite prints
npm test         # rules and algorithms
BENCH=1 npx vitest run bench   # compare the algorithms in Node
```

## Import a BGG collection

1. Put your BGG API token in `.env.local` as `BGG_TOKEN=...`. Git ignores this file.
2. Run `node scripts/bgg-import.ts <bgg-username>`. It writes `data/<bgg-username>-sizes.tsv`.

If a size is wrong, measure the box and type the size into the file. The next import keeps it.

## Deploy

The app is live at https://snug.jerbob.me, as a static Cloudflare Worker.

1. Log in to the Cloudflare CLI (`cf`).
2. Run `npm run deploy`. It builds the app and uploads `dist/`. `cloudflare.config.ts` sets the Worker name and the domain.
