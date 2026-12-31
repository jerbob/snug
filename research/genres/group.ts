// Packs every pile of one option into cubes of its own: the fewest cubes that show all its boxes in the front row.
// No cube holds two piles, so an option can need more cubes than the shelf has. Run: sh research/genres/group.sh
import { readFileSync, writeFileSync } from "node:fs";
import {
  applyCollection,
  buildShelf,
  DEFAULT_SHELF,
  MY_RULES,
  parseSizes,
} from "../../src/core/data";
import { algorithms } from "../../src/core/algorithms";

const key = process.argv[2];
const { options, games: sorted } = JSON.parse(
  readFileSync("research/genres/options.json", "utf8"),
);
const pileOf = new Map<string, string>(
  sorted.map((g: any) => [g.id, g.labels[key]]),
);
const games = applyCollection(
  parseSizes(readFileSync("data/jerblob-sizes.tsv", "utf8")),
  { edits: {}, added: [] },
);
const byId = new Map(games.map((g) => [g.id, g]));
type Game = (typeof games)[number];
const root = (g: Game): Game =>
  g.baseId && byId.has(g.baseId) ? root(byId.get(g.baseId)!) : g;
const cube = DEFAULT_SHELF.units[0].cube;

const piles = options
  .find((o: any) => o.key === key)
  .piles.map((pile: string) => {
    const own = games.filter(
      (g) => !g.excluded && pileOf.get(root(g).id) === pile,
    );
    for (let n = 1; n <= own.length; n++) {
      const shelf = buildShelf({
        ...DEFAULT_SHELF,
        units: [{ id: "u", name: "", rows: n, cols: 1, cube, stack: 0 }],
      });
      for (let seed = 1; seed <= 6; seed++) {
        const l = algorithms.stacks.pack({
          games: own,
          shelf,
          rules: MY_RULES,
          seed,
          iterations: 500,
          tidy: 0.045,
          weights: { hidden: 5 },
        });
        if (l.unplaced.length || l.placed.some((p) => p.z)) continue;
        return {
          pile,
          cubes: shelf.cubes
            .map((c) =>
              l.placed
                .filter((p) => p.cubeId === c.id)
                .map((p) => [
                  root(byId.get(p.gameId)!).id,
                  byId.get(p.gameId)!.name,
                  ...[p.x, p.y, p.w, p.h].map((v) => +v.toFixed(1)),
                ]),
            )
            .filter((c) => c.length),
        };
      }
    }
    throw new Error(`${key}: ${pile} does not fit`);
  });
writeFileSync(`research/genres/.old/group-${key}.json`, JSON.stringify(piles));
console.log(
  key,
  piles.reduce((s: number, p: any) => s + p.cubes.length, 0),
  "cubes,",
  piles.flatMap((p: any) => p.cubes.flat()).length,
  "boxes:",
  piles.map((p: any) => `${p.pile} ${p.cubes.length}`).join(", "),
);
