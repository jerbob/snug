<p align="center">
  <img src="public/favicon.svg" width="96" height="96" alt="Snug logo: a meeple in a Kallax cube">
</p>

<h1 align="center">Snug</h1>

<p align="center">
  A free board game shelf planner. <br> Snug packs your board game collection onto custom shelves, in 3D. Every cube looks full and tidy.
</p>

<p align="center">
  <a href="https://snug.jerbob.me">Open Snug</a> ·
  <a href="#run-it-on-your-computer">Run it</a>
</p>

<p align="center">
  <img src="docs/screenshot.png" alt="Snug: a Kallax shelf packed with 68 board games, shown in 3D beside a person for scale, with the planner's settings on the right">
</p>

---

## What it does

- **Plans every cube.** Snug tries thousands of arrangements and keeps the best one.
- **Keeps piles stable.** Each box rests on enough of the box below it, so you can take a game out and put it back.
- **Shows the result in 3D.** Turn the shelf, look inside a cube, and point at a box to see its name.
- **Lets you draw your shelves.** Drag units, resize them, stack them, or hang them on the wall.
- **Keeps your work.** Your games, shelves, settings and plan stay in your browser.

The "?" button in the app explains how the planner scores a layout and how the search works.

## Run it on your computer

```sh
npm install
npm run dev                    # open the URL that Vite prints
npm test                       # rules and algorithms
BENCH=1 npx vitest run bench   # compare the algorithms in Node
```

## Import a BGG collection

Anyone can read their own collection in the app: open **Games…**, type a BGG username, and click **Read from BGG**. The Worker route `/api/bgg?user=<name>` (`src/worker.ts`) asks BGG with the token and keeps each answer for an hour. Only Snug's own pages can use `/api/bgg`: the Worker checks the browser's `Sec-Fetch-Site` header, and a Cloudflare Turnstile token (`src/ui/turnstile.ts`) that proves a person in a browser. The Turnstile secret is the Worker secret `TURNSTILE_SECRET`. For development, put Cloudflare's test secret `1x0000000000000000000000000000000AA` in `.env.local`. Two limits protect the token: each visitor gets 5 lookups a minute, and the whole site gets 600 requests to BGG an hour and 3000 a day (`BUDGET` in `src/worker.ts`). Games with no box size on BGG are listed, so that the user can add them by hand. **Use the default** goes back to the built-in collection.

The built-in collection (mine, the default) comes from a file:

1. Put your BGG API token in `.env.local` as `BGG_TOKEN=...`. Git ignores this file.
2. Run `node scripts/bgg-import.ts <bgg-username>`. It writes `data/<bgg-username>-sizes.tsv`.

If a size is wrong, measure the box and type the size into the file. The next import keeps it.

## Deploy

Snug is live at https://snug.jerbob.me, as a Cloudflare Worker named `snug`. Cloudflare serves the static files. The Worker code runs only for `/api/*`.

- **Automatic:** each push to `main` starts a Cloudflare Workers Build. It runs `npm run build`, then `npx cf deploy --prebuilt`. The build writes to `.cloudflare/output`. To see the build, open the Cloudflare dashboard, then Workers > snug > Deployments.
- **By hand:** log in to the Cloudflare CLI (`cf`) and run `npm run deploy`.

`cloudflare.config.ts` sets the Worker name, the domain, the code and the secret `BGG_TOKEN`. To set the secret, run `npx cf workers secrets update BGG_TOKEN --worker snug --type secret_text --text <token>`. In development, `npm run dev` runs the Worker too, and reads `BGG_TOKEN` from `.env.local`.

## Plans as text

In Saves, "Plan as text" reads games and shelves from JSON, and copies the current ones as JSON (`src/core/text.ts`). [public/llms.txt](public/llms.txt) describes the format for AI chat apps, so a person can turn a photo of their shelves into a Snug plan. Change both files together.

A link can carry a plan (`src/core/link.ts`). Snug makes tiny links: `/#z=` and a bit-packed form in base64url (`src/core/tiny.ts`). A game that the game store knows goes in as its link code, a short number from the `codes` table, and the page asks `POST /api/games` for its name and size. Whatever repeats from the game before costs 1 bit. A 48-game plan from a photo makes a link of about 150 characters. Older links, `/#p=` (compact text, deflated) and `/#plan=` (the JSON, deflated or URL-encoded), still open. Saves opens a link, and "Copy a link to it" makes one.

The game store is the D1 database `snug-games` (binding `GAMES`, schema in `migrations/`, code in `src/games.ts`). It keeps public BGG facts: each game's name, most common size, base games and genres, each edition with a size, and name searches. It also gives each game in a link a short code, which never changes. The table `bgg_names` holds every game's primary name from BGG's data dump, so most name lookups need no BGG search. To load or update it, download `boardgames_ranks.csv` (logged in, from https://boardgamegeek.com/data_dumps/bg_ranks) and run `node scripts/load-bgg-dump.ts <file.csv or .zip>`. Each game is one written row, and D1's free plan allows 100,000 a day, so the script loads games with at least 10 ratings by default; see the script for the other parts. BGG reads go through it: facts younger than 30 days come from D1, so repeat imports and lookups cost few BGG requests. To change the schema, add a file to `migrations/` and run `npx cf d1 migrations apply 63df7383-9549-45f7-b9e5-cdcd09f9e9ec`.

`/mcp` is an MCP server for AI apps (`src/mcp.ts`), with no sign-in: `snug_plan_format`, `find_box_sizes` (sizes by game name, for people without a BGG account), `get_bgg_collection`, `make_snug_link` and `check_snug_link`. Add it in Claude or ChatGPT as a custom connector with the URL `https://snug.jerbob.me/mcp`. [/connector/](public/connector/index.html) explains it for users, and [/privacy/](public/privacy/index.html) is the privacy policy. `public/icon-512.png` is the icon for directory listings. Its BGG tools share the visitor limit and the site's BGG budget with `/api/bgg`. Sizes by name come from the game store.

## Saved data

Saved data lives in each person's browser. If a change alters the shape of saved data, add a migration step in `src/ui/migrate.ts`. [AGENTS.md](AGENTS.md) explains the rule.

## Licence

MIT. See [LICENSE](LICENSE). Game data comes from [BoardGameGeek](https://boardgamegeek.com), under its XML API terms of use.
