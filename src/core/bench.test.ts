// Compares the algorithms on the real collection. Run with: BENCH=1 npx vitest run bench
import { readFileSync } from "node:fs";
import { describe, it } from "vitest";
import { applyCollection, MY_RULES, myShelf, parseSizes } from "./data";
import { algorithms } from "./algorithms";
import { score } from "./rules";

describe.skipIf(!process.env.BENCH)("bench", () => {
  it("prints scores", () => {
    const games = applyCollection(
      parseSizes(readFileSync("data/jerblob-sizes.tsv", "utf8")),
      { edits: {}, added: [] },
    ).filter((g) => !g.excluded);
    const shelf = myShelf();
    for (const [key, { pack }] of Object.entries(algorithms)) {
      const t = performance.now();
      if (process.env.ONLY && key !== process.env.ONLY) continue;
      const layout = pack({
        games,
        shelf,
        rules: MY_RULES,
        seed: Number(process.env.SEED ?? 1),
        iterations: Number(process.env.ITER ?? 500),
        tidy: Number(process.env.TIDY ?? 0.01),
        weights: { each: Number(process.env.EACH ?? 0.01) },
      });
      const s = score(layout, shelf, games, Number(process.env.TIDY ?? 0.01), {
        each: Number(process.env.EACH ?? 0.01),
      });
      const pct = (v: number) => Math.round(v * 100) + "%";
      console.log(
        key,
        Math.round(performance.now() - t) + " ms",
        "min",
        pct(s.minFill),
        "avg",
        pct(s.avgFill),
        "quality min",
        pct(s.minQuality),
        "extra corners",
        s.totalExtraCorners,
        "unplaced",
        layout.unplaced.length,
        "back",
        layout.placed.filter((p) => p.z).length,
        "hidden",
        s.hidden.toFixed(2),
        "shown",
        Object.values(s.shown).join(","),
        Object.keys(s.fills)
          .map((k) => pct(s.fills[k]) + "/" + s.extraCorners[k])
          .join(" "),
      );
    }
  }, 600_000);
});
