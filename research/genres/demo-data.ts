// Joins options.json and plans-options.json into the demo page's data: node research/genres/demo-data.ts
import { readFileSync, writeFileSync } from "node:fs";
const read = (f: string) =>
  JSON.parse(readFileSync(`research/genres/${f}.json`, "utf8"));
const O = read("options"),
  P = read("plans-options");
writeFileSync(
  "research/genres/demo/data.json",
  JSON.stringify({
    ...O,
    plans: Object.fromEntries(
      Object.entries<any>(P).map(([k, p]) => [
        k,
        p.boxes.map((b: any) => [
          p.cubes.findIndex((c: any) => c.id === b.cube),
          b.root,
          b.name,
          b.x,
          b.y,
          b.w,
          b.h,
          b.back ? 1 : 0,
        ]),
      ]),
    ),
  }),
);
for (const [k, p] of Object.entries<any>(P))
  console.log(
    k,
    "fill",
    p.fill.toFixed(2),
    "unplaced",
    p.unplaced,
    "back",
    p.hidden,
  );
