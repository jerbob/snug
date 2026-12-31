// Reads BGG facts for the built-in collection, plus popular games as background, into research/genres/bgg.json.
// Run: node --env-file=<path to .env.local> research/genres/fetch.ts
import { readFileSync, writeFileSync } from "node:fs";
import { bggGet, unescape } from "../../src/core/bgg.ts";

const get = bggGet(process.env.BGG_TOKEN!);
const mine = readFileSync("data/jerblob-sizes.tsv", "utf8")
  .trim()
  .split("\n")
  .slice(1)
  .map((l) => l.split("\t"));
const baseOf = new Map(mine.map((r) => [r[0], r[3]]));
// Well-known games of every kind, to learn which mechanics go together, and to try the rules on games that Jeremiah does not own.
const POPULAR =
  "13 822 9209 30549 36218 68448 178900 129622 133473 148228 167791 174430 161936 169786 187645 224517 233078 220308 182028 173346 12333 2651 3076 31260 35677 28143 34635 40692 70323 98778 110327 128882 131357 134352 150376 156129 157354 158899 163412 163745 172081 172225 181304 188834 193738 194655 199792 203993 204583 205059 205637 209010 218603 225694 230802 237182 244521 244522 245654 246784 251247 254640 262543 266192 266524 271324 284083 285774 291457 295947 297562 312484 316554 324856 342942 366013 1406 171 188 2083 2719 1927 2243 1294 5 42 45 463 478 50 54043 65244 10547 14996 15062 15987 18602 21050 25613 27833 37111 39463 39856 43015 46213 54625 55690 62219 63888 72125 84876 92828 96848 102794 120677 124361 124742 125618 126163 127023 129437 136063 138161 143741 144733 146508 147020 148949 150145 155821 160477 164153 164928 166384 170216 171623 175914 176494 183394 184267 192291 192135 198773 199478 201808 216132 219215 221107 223040 225244 236457 239188 240980 252328 256916 258779 265736 269385 274364 276025 281259 283355 295770 1111 74 50381 891 1353 2281 147151 329839 2381 163 20100 33604 156546 224037 8098 63268 194626 147949 38159 41114 925 214887 135779 139030 11971 281866 340466 2453 8203 7854 31999 2389 681 197405 526 2386 9674 2448 36235 6887 12942 432 1465 215 11 140934 161417 372 1258 307002 367220 5782 56692 172 70919 153938 15512 41 2653 28023 209778 91514 143884 699 146021 113924 255984 167355".split(
    " ",
  );
const ids = [...new Set([...mine.map((r) => r[0]), ...POPULAR])];
const games: Record<string, unknown>[] = [];
for (let i = 0; i < ids.length; i += 20) {
  if (i) await new Promise((r) => setTimeout(r, 1500));
  const xml = await get(`/thing?id=${ids.slice(i, i + 20).join(",")}&stats=1`);
  for (const x of xml.split(/<item type="boardgame(?:expansion)?"/).slice(1)) {
    const id = x.match(/^\s*id="(\d+)"/)![1];
    const links = (t: string) =>
      [
        ...x.matchAll(
          new RegExp(`<link type="${t}"[^>]*\\bvalue="([^"]*)"`, "g"),
        ),
      ].map((m) => unescape(m[1]));
    const num = (tag: string) =>
      +(x.match(new RegExp(`<${tag}[^>]*value="([\\d.]+)"`))?.[1] ?? 0);
    games.push({
      id,
      name: unescape(x.match(/<name type="primary"[^>]*value="([^"]*)"/)![1]),
      mine: baseOf.has(id),
      base: baseOf.get(id) || undefined,
      year: num("yearpublished"),
      min: num("minplayers"),
      max: num("maxplayers"),
      time: num("playingtime"),
      age: num("minage"),
      weight: num("averageweight"),
      rated: num("usersrated"),
      categories: links("boardgamecategory"),
      mechanics: links("boardgamemechanic"),
      families: links("boardgamefamily"),
      // BGG's subdomains: the ranks that voters gave the game, best rank first.
      domains: [
        ...x.matchAll(
          /<rank type="family"[^>]*name="([^"]*)"[^>]*value="([^"]*)"/g,
        ),
      ]
        .map((m) => [m[1], +m[2] || 1e9] as const)
        .sort((a, b) => a[1] - b[1])
        .map((m) => m[0].replace(/ Rank$/, "").replace("&#039;", "'")),
      best: x.match(/<result name="bestwith" value="([^"]*)"/)?.[1],
    });
  }
  console.log(games.length, "of", ids.length);
}
writeFileSync(
  "research/genres/bgg.json",
  "[\n" + games.map((g) => JSON.stringify(g)).join(",\n") + "\n]\n",
);
