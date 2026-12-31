// Joins labels.json and plans.json into the demo page's data. Run after approaches.ts and plans.sh: node research/genres/demo-data.ts
import { readFileSync, writeFileSync } from "node:fs";
const read = (f: string) =>
  JSON.parse(readFileSync(`research/genres/${f}.json`, "utf8"));
const L = read("labels"),
  P = read("plans");
const owned = new Set(P.none.boxes.map((b: any) => b.root));
const plans = Object.fromEntries(
  Object.entries<any>(P).map(([k, p]) => [
    k,
    {
      fill: p.fill,
      hidden: p.hidden,
      unplaced: p.unplaced,
      boxes: p.boxes.map((b: any) => [
        p.cubes.findIndex((c: any) => c.id === b.cube),
        b.root,
        b.name,
        b.x,
        b.y,
        b.w,
        b.h,
        b.back ? 1 : 0,
      ]),
    },
  ]),
);
writeFileSync(
  "research/genres/demo/data.json",
  JSON.stringify({
    genres: L.genres,
    rules: L.rules,
    weights: L.weights,
    reference: L.reference,
    plans,
    games: L.games.map((g: any) => ({ ...g, owned: owned.has(g.id) })),
  }),
);
