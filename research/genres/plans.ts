// Plans the shelves once for each approach in labels.json, and writes plans.json for the demo page.
// It uses the planner from before genres were removed (22737dc), because its score has a cost for a game outside
// the main genre of its cube. Run: sh research/genres/plans.sh
import { readFileSync, writeFileSync } from "node:fs";
import {
  applyCollection,
  MY_RULES,
  myShelf,
  parseSizes,
} from "./.old/src/core/data";
import { algorithms } from "./.old/src/core/algorithms";
import { score } from "./.old/src/core/rules";

const [key, seedText, iterations, cost, full] = process.argv.slice(2);
const seed = +seedText;
const { games: labels } = JSON.parse(
  readFileSync(process.env.LABELS ?? "research/genres/labels.json", "utf8"),
);
const labelOf = new Map<string, string>(
  labels.map((g: any) => [g.id, key === "none" ? "" : g.labels[key]]),
);
const all = applyCollection(
  parseSizes(readFileSync("data/jerblob-sizes.tsv", "utf8")),
  { edits: {}, added: [] },
);
const byId = new Map(all.map((g) => [g.id, g]));
const root = (g: (typeof all)[0]): (typeof all)[0] =>
  g.baseId && byId.has(g.baseId) ? root(byId.get(g.baseId)!) : g;
const games = all
  .filter((g) => !g.excluded)
  .map((g) => {
    const l = labelOf.get(root(g).id);
    return { ...g, genres: l ? [l] : undefined };
  });
const shelf = myShelf();
// The settings that Snug starts with. A game outside its cube's genre costs a whole cube front of fill (100%): with
// the 20% of the old slider, only about half the games shared a cube with their own genre.
const base = {
  worst: 0.5,
  minShown: 4,
  few: 0.05,
  hidden: 0.08,
  together: 0.2,
  each: 0.03,
  steps: 0.035,
};
const weights = { ...base, genre: key === "none" ? 0 : +(cost ?? 1) };

/**
 * Genres first, boxes second: gives every game a cube before the packing starts, by swapping and moving games
 * between cubes. It wants few games outside their cube's main genre, expansions with their base game, a genre's
 * cubes next to each other, and no cube more than `FULL` full. A game needs the front area that it took in the
 * plan with no genres.
 */
function assign(
  free: (typeof games)[number][],
  area: Map<string, number>,
  full: number,
) {
  let s = seed * 7919;
  const rand = () => (s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  const n = shelf.cubes.length,
    cap = shelf.cubes[0].w * shelf.cubes[0].h * full;
  const genre = free.map((g) => g.genres?.[0] ?? ""),
    names = [...new Set(genre)];
  const where = free.map(() => Math.floor(rand() * n));
  const bases = free.map((g) =>
    g.baseId ? free.findIndex((b) => b.id === root(g).id) : -1,
  );
  const next = (a: number, b: number) => {
    const [p, q] = [shelf.cubes[a], shelf.cubes[b]];
    return (
      Math.abs(p.col - q.col) +
      Math.abs(
        (p.unitId === "top" ? p.row - 1 : p.row) -
          (q.unitId === "top" ? q.row - 1 : q.row),
      )
    );
  };
  const cost = () => {
    const used = new Array(n).fill(0),
      count = shelf.cubes.map(() => new Map<string, number>());
    where.forEach((c, i) => {
      used[c] += area.get(free[i].id)!;
      count[c].set(genre[i], (count[c].get(genre[i]) ?? 0) + 1);
    });
    let out = 0;
    count.forEach((m) => {
      const v = [...m.values()];
      if (v.length) out += v.reduce((a, b) => a + b) - Math.max(...v);
    });
    let v = out;
    for (const u of used)
      v += 12 * Math.max(0, u / cap - 1) + 6 * Math.max(0, 0.8 - u / cap);
    bases.forEach((b, i) => {
      if (b >= 0 && where[b] !== where[i]) v += 1.5;
    });
    for (const g of names) {
      const cs = shelf.cubes
        .map((_, c) => c)
        .filter((c) => (count[c].get(g) ?? 0) >= 2);
      for (let i = 1; i < cs.length; i++)
        v +=
          0.15 * (Math.min(...cs.slice(0, i).map((c) => next(c, cs[i]))) - 1);
    }
    return v;
  };
  let now = cost(),
    best = now,
    kept = [...where];
  const STEPS = 60000;
  for (let k = 0; k < STEPS; k++) {
    const i = Math.floor(rand() * free.length),
      j = Math.floor(rand() * free.length),
      [a, b] = [where[i], where[j]];
    if (rand() < 0.5) where[i] = Math.floor(rand() * n);
    else [where[i], where[j]] = [b, a];
    const v = cost();
    if (
      v <= now ||
      rand() < Math.exp((now - v) / (1.5 * (1 - k / STEPS) + 0.02))
    ) {
      now = v;
      if (v < best) {
        best = v;
        kept = [...where];
      }
    } else {
      where[i] = a;
      where[j] = b;
    }
  }
  return new Map(free.map((g, i) => [g.id, shelf.cubes[kept[i]].id]));
}
const pack = (gs: typeof games, steps: number, sd = seed) =>
  algorithms.stacks.pack({
    games: gs,
    shelf,
    rules: MY_RULES,
    seed: sd,
    iterations: steps,
    tidy: 0.045,
    weights,
  });
let layout: ReturnType<typeof pack>;
if (key === "none") layout = pack(games, +iterations);
else {
  const none = JSON.parse(
    readFileSync("research/genres/.old/plan-none-16.json", "utf8"),
  );
  const area = new Map<string, number>(
    none.boxes.map((b: any) => [b.id, b.w * b.h]),
  );
  const cube = assign(games, area, +(full ?? 0.92));
  const pinned = () => games.map((g) => ({ ...g, cube: cube.get(g.id) }));
  const small = [...games].sort(
    (a, b) =>
      a.dims[0] * a.dims[1] * a.dims[2] - b.dims[0] * b.dims[1] * b.dims[2],
  );
  layout = pack(pinned(), 800);
  // Release the games that did not fit, and the smallest games one by one to make gaps, until every game is placed.
  for (let round = 1; layout.unplaced.length && round <= 14; round++) {
    for (const u of layout.unplaced) cube.delete(u.gameId);
    for (const g of small.filter((g) => cube.has(g.id)).slice(0, 2))
      cube.delete(g.id);
    layout = pack(pinned(), 1200, seed + round);
  }
  // Fix everything where it is now, and polish each cube.
  if (!layout.unplaced.length) {
    for (const p of layout.placed) cube.set(p.gameId, p.cubeId);
    const last = pack(pinned(), +iterations);
    if (!last.unplaced.length) layout = last;
  }
  console.log(
    key,
    seed,
    "released",
    games.length - cube.size,
    "unplaced",
    layout.unplaced.length,
  );
}
const s = score(layout, shelf, games, 0.045, weights);
writeFileSync(
  `research/genres/.old/plan-${key}-${seed}.json`,
  JSON.stringify({
    key,
    seed,
    value: s.value,
    fill: s.avgFill,
    unplaced: layout.unplaced.length,
    hidden: layout.placed.filter((p) => p.z).length,
    cubes: shelf.cubes.map((c) => ({ id: c.id, w: c.w, h: c.h })),
    boxes: layout.placed.map((p) => ({
      cube: p.cubeId,
      id: p.gameId,
      root: root(byId.get(p.gameId)!).id,
      name: byId.get(p.gameId)!.name,
      x: +p.x.toFixed(1),
      y: +p.y.toFixed(1),
      w: +p.w.toFixed(1),
      h: +p.h.toFixed(1),
      ...(p.z ? { back: 1 } : {}),
    })),
  }),
);
