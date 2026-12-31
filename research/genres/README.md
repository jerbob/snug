# Genre research

Six ways to group games by genre, tested on the built-in collection. Nothing here ships in Snug.

1. `node --env-file=.env.local research/genres/fetch.ts` reads the facts from BGG into `bgg.json`.
2. `node research/genres/approaches.ts` sorts the games six ways, prints the scores and writes `labels.json`.
3. `sh research/genres/plans.sh 2500` plans the shelves for each approach (about a minute) and writes `plans.json`.
4. `node research/genres/options.ts` sorts the games by eight different ideas (play style, occasion, group size and so on) and writes `options.json`.
5. `LABELS=research/genres/options.json OUT=research/genres/plans-options.json KEYS="style broad fine occasion players size against theme" SEEDS="16 17" sh research/genres/plans.sh 2000` plans the shelves for each idea.
6. `node research/genres/demo-data.ts` writes the data for the page in `demo/`, which compares the eight ideas. To see it, run `npx vite research/genres/demo`.

The ground truth is `PILES` in `approaches.ts`: the games that Jeremiah sorted. `REFERENCE` holds well-known games that Claude sorted.
