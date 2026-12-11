// Reads a BGG user's owned games and their box sizes from the BGG XML API, and writes data/<user>-sizes.tsv.
// Usage: node scripts/bgg-import.ts [username]   (needs BGG_TOKEN in .env.local)
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { bggGet, formatGenres, readCollection } from "../src/core/bgg.ts";

process.loadEnvFile(".env.local");
const user = process.argv[2] ?? "jerblob";
const out = `data/${user}-sizes.tsv`;
// Sizes already in the file: an earlier pick or a hand-measured fix. Keep them.
const old = existsSync(out)
  ? readFileSync(out, "utf8")
      .trim()
      .split("\n")
      .slice(1)
      .map((l) => l.split("\t"))
  : [];
const known = new Map(old.map(([id, , size]) => [id, size]));
// Colors already in the file: an earlier pick or a hand-typed fix. Keep them.
const knownColor = new Map(old.filter((r) => r[5]).map((r) => [r[0], r[5]]));
const tmp = mkdtempSync(`${tmpdir()}/snug-`);

/** The background color of the cover: the most common color in a ring along its edges, where the background usually shows. */
async function coverColor(url: string): Promise<string> {
  const res = await fetch(url);
  if (!res.ok) return "";
  writeFileSync(`${tmp}/c.jpg`, Buffer.from(await res.arrayBuffer()));
  // ponytail: sips is macOS only. Use sharp on other systems.
  execFileSync(
    "sips",
    [
      "-s",
      "format",
      "bmp",
      "-z",
      "24",
      "24",
      `${tmp}/c.jpg`,
      "--out",
      `${tmp}/c.bmp`,
    ],
    { stdio: "ignore" },
  );
  const bmp = readFileSync(`${tmp}/c.bmp`);
  const start = bmp.readUInt32LE(10),
    w = bmp.readInt32LE(18),
    h = Math.abs(bmp.readInt32LE(22)),
    row = Math.ceil((w * 3) / 4) * 4;
  const RING = 3; // pixels of the 24 × 24 image
  // Group similar colors: 8 levels for each channel.
  const bins = new Map<
    number,
    { n: number; r: number; g: number; b: number }
  >();
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      if (x >= RING && x < w - RING && y >= RING && y < h - RING) continue;
      const i = start + y * row + x * 3;
      const [b, g, r] = [bmp[i], bmp[i + 1], bmp[i + 2]];
      const key = ((r >> 5) << 6) | ((g >> 5) << 3) | (b >> 5);
      const bin = bins.get(key) ?? { n: 0, r: 0, g: 0, b: 0 };
      bin.n++;
      bin.r += r;
      bin.g += g;
      bin.b += b;
      bins.set(key, bin);
    }
  const top = [...bins.values()].sort((a, b) => b.n - a.n)[0];
  const [r, g, b] = [top.r, top.g, top.b].map((v) => v / top.n);
  return (
    "#" +
    [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")
  );
}
const games = await readCollection(user, bggGet(process.env.BGG_TOKEN!));
console.log(`${games.length} owned items`);

const rows: string[] = [];
for (const g of games) {
  // Order: the user's own version, the size already in the file, then the most common size.
  const size = g.mine ?? known.get(g.id) ?? g.common;
  if (!size) {
    console.warn(`no box size: ${g.name} (${g.id})`);
    continue;
  }
  const color =
    knownColor.get(g.id) ?? (g.thumb ? await coverColor(g.thumb) : "");
  rows.push(
    [
      g.id,
      g.name,
      size,
      g.baseId,
      g.versions,
      color,
      g.genres?.length ? formatGenres(g.genres) : "",
    ]
      .join("\t")
      .replace(/\t+$/, ""),
  );
}

rows.sort((a, b) => a.split("\t")[1].localeCompare(b.split("\t")[1]));
rmSync(tmp, { recursive: true });
writeFileSync(
  out,
  [
    "bgg_id\tname\tsize_in\tbase_id\tversions_with_size\tcolor\tgenres",
    ...rows,
  ].join("\n") + "\n",
);
console.log(`wrote ${rows.length} games to ${out}`);
