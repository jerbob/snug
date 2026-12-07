<p align="center">
  <img src="public/favicon.svg" width="96" height="96" alt="Snug logo: a meeple in a Kallax cube">
</p>

<h1 align="center">Snug</h1>

<p align="center">
  Snug packs your board games onto your Kallax shelves. Every cube looks full and tidy.
</p>

<p align="center">
  <a href="https://snug.jerbob.me">Open Snug</a> ·
  <a href="docs/DESIGN.md">Design</a> ·
  <a href="#run-it-on-your-computer">Run it</a>.
</p>

---

## What it does

- **Plans every cube.** Snug tries thousands of arrangements and keeps the best one. A good cube is full, has one plain gap, and shows several games.
- **Keeps piles stable.** Each box rests on enough of the box below it, so you can take a game out and put it back.
- **Shows the result in 3D.** Turn the shelf, look inside a cube, and point at a box to see its name. A person stands beside the shelf for scale.
- **Lets you draw your shelves.** Drag units, resize them, stack them, or hang them on the wall.
- **Keeps your work.** Your games, shelves, settings and plan stay in your browser. Named saves let you try ideas and go back.

The "?" button in the app explains how the planner scores a layout and how the search works.

## Run it on your computer

```sh
npm install
npm run dev                    # open the URL that Vite prints
npm test                       # rules and algorithms
BENCH=1 npx vitest run bench   # compare the algorithms in Node
```

## Import a BGG collection

1. Put your BGG API token in `.env.local` as `BGG_TOKEN=...`. Git ignores this file.
2. Run `node scripts/bgg-import.ts <bgg-username>`. It writes `data/<bgg-username>-sizes.tsv`.

If a size is wrong, measure the box and type the size into the file. The next import keeps it.

## Deploy

Snug is live at https://snug.jerbob.me, as a static Cloudflare Worker named `snug`.

- **Automatic:** each push to `main` starts a Cloudflare Workers Build. It runs `npm run build`, then `npx cf deploy dist`. To see the build, open the Cloudflare dashboard, then Workers > snug > Deployments.
- **By hand:** log in to the Cloudflare CLI (`cf`) and run `npm run deploy`.

`cloudflare.config.ts` sets the Worker name and the domain.

## Saved data

Saved data lives in each person's browser. If a change alters the shape of saved data, add a migration step in `src/ui/migrate.ts`. [AGENTS.md](AGENTS.md) explains the rule.
