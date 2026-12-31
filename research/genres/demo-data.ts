// Joins options.json and the packed piles into the demo page's data. group.sh runs it.
import { readFileSync, writeFileSync } from "node:fs";
const read = (f: string) =>
  JSON.parse(readFileSync(`research/genres/${f}.json`, "utf8"));
const O = read("options");
const plans = Object.fromEntries(
  O.options.map((o: any) => [o.key, read(`.old/group-${o.key}`)]),
);
writeFileSync(
  "research/genres/demo/data.json",
  JSON.stringify({ ...O, plans }),
);
