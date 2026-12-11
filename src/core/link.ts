// A plan in a link. The part after # never reaches the server, so a link needs no storage and stays private.
// - https://snug.jerbob.me/#z=<tiny form, in base64url>: what Snug makes (src/core/tiny.ts). A game that Snug's game
//   store (D1, src/games.ts) knows goes in as its short code only: the page gets its name and box size from the store.
// - #p=<short text form, deflated>: links from before the tiny form.
// - #plan=<the plan JSON, deflated, in base64url>, or the JSON itself, URL-encoded (#plan=%7B...): older links and
//   hand-written ones.
import {
  type TextGame,
  type TextPlan,
  type TextShelf,
  turned,
  turnOf,
} from "./text";
import { decodeTiny, encodeTiny } from "./tiny";
import type { Dims } from "./types";

export const SITE = "https://snug.jerbob.me";

/**
 * What the game store knows about a BGG game: enough to rebuild a plan's game from its id. Sizes are in inches.
 * `code` is the game's short number for tiny links, once it has one.
 */
export interface Known {
  id: string;
  name: string;
  common?: string;
  editions: { id: string; size: string }[];
  code?: number;
  genres?: string[];
}
/** Reads the game store by BGG ids or codes. `assign` gives codes to known games that have none. Answers only the games that it knows. */
export type Lookup = (q: {
  ids?: string[];
  codes?: number[];
  assign?: boolean;
}) => Promise<Known[]>;

/** The game store through the Worker, for pages of the site. */
export const siteLookup: Lookup = async (q) => {
  const res = await fetch("/api/games", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(q),
  });
  if (!res.ok) throw new Error(`The game store answered HTTP ${res.status}.`);
  return ((await res.json()) as { games: Known[] }).games;
};

export const cm = (inches: string) =>
  inches.split("x").map((v) => Math.round(+v * 25.4) / 10) as Dims;
// The same box size: the three sides in any order, each within 1 mm (rounded another way).
export const same = (a: number[], b: number[]) => {
  const x = [...a].sort((p, q) => p - q),
    y = [...b].sort((p, q) => p - q);
  return x.every((v, i) => Math.abs(v - y[i]) < 0.11);
};
const clean = (s: string) => s.replace(/[\t\n\r]/g, " ");
const num = (s: string | undefined) => (s ? +s : undefined);

/**
 * The short form: text, deflated well. Line 1: stand height, wall gap, then one field per shelving unit
 * (cols,rows,width,height,depth,stack,name). Then one line per game: ref, cube, name, size, expands, flags.
 * - ref: the BGG id. "id~edition": the size of that BGG edition.
 * - cube: unit, row and column, one base-36 digit each.
 * - name and size: empty when the store gives them.
 * - expands: "@n" for the nth game (from 0), else the base game's name.
 * - flags: "x" when left out, "f" for a favourite, then the colour (#rrggbb).
 * - place: the turn of the box (0-5, see TURNS in text.ts), then x,y and z in cm. Or "p" pile "." level, then the
 *   first letter of `thin` and "l" with the first letter of `long`, when the plan gives them.
 * Fields are split by tabs. Empty fields at the end of a line are left out.
 */
export function shortPlan(p: TextPlan, known: Known[]): string {
  const store = new Map(known.map((k) => [k.id, k]));
  const unit = (s: TextShelf) =>
    [
      s.cols,
      s.rows,
      ...(s.cube ?? ["", "", ""]),
      s.stack ?? "",
      clean(s.name ?? ""),
    ].join(",");
  const head = [
    p.standHeight ?? "",
    p.wallGap ?? "",
    ...(p.shelves ?? []).map(unit),
  ].join("\t");
  const index = new Map(p.games.map((g, i) => [g.name.toLowerCase(), i]));
  const lines = p.games.map((g) => {
    const k = g.bggId ? store.get(g.bggId) : undefined;
    let ref = g.bggId ?? "",
      size = g.size?.join(",") ?? "";
    if (k && g.size) {
      if (k.common && same(g.size, cm(k.common))) size = "";
      else {
        const e = k.editions.find((e) => same(g.size!, cm(e.size)));
        if (e) {
          ref += `~${e.id}`;
          size = "";
        }
      }
    }
    const base =
      g.expands === undefined
        ? ""
        : index.has(g.expands.toLowerCase())
          ? `@${index.get(g.expands.toLowerCase())}`
          : clean(g.expands);
    const cube = g.cube
      ? [g.cube.shelf ?? 1, g.cube.row, g.cube.col]
          .map((n) => n.toString(36))
          .join("")
      : "";
    const place =
      g.at && g.size
        ? `${turnOf(g.size, g.at)}${[g.at.x, g.at.y, ...(g.at.z ? [g.at.z] : [])].join(",")}`
        : g.pile
          ? `p${g.pile}.${g.level ?? ""}${(g.thin ?? (g.upright ? "across" : ""))[0] ?? ""}${g.long ? "l" + g.long[0] : ""}`
          : "";
    return [
      ref,
      cube,
      k?.name === g.name ? "" : clean(g.name),
      size,
      base,
      (g.excluded ? "x" : "") + (g.favourite ? "f" : "") + (g.color ?? ""),
      place,
    ]
      .join("\t")
      .replace(/\t+$/, "");
  });
  return [head, ...lines].join("\n");
}

/** The plan JSON from the short form. Games that the store does not know keep the name and size in the link. */
export async function longPlan(text: string, lookup: Lookup): Promise<string> {
  const [head, ...rows] = text.split("\n");
  const [stand, wall, ...units] = head.split("\t");
  const games = rows.map((r) => r.split("\t"));
  const ids = games.map(([ref]) => ref.split("~")[0]).filter(Boolean);
  const store = new Map(
    (ids.length ? await lookup({ ids }) : []).map((k) => [k.id, k]),
  );
  const out: TextGame[] = games.map(
    ([ref = "", cube = "", name = "", size = "", , flags = "", place = ""]) => {
      const [id, edition] = ref.split("~");
      const k = store.get(id);
      const inches = edition
        ? k?.editions.find((e) => e.id === edition)?.size
        : k?.common;
      const [shelf, row, col] = [...cube].map((c) => parseInt(c, 36));
      const dims = size
        ? (size.split(",").map(Number) as Dims)
        : inches
          ? cm(inches)
          : undefined;
      const pile = place.match(/^p(\d+)\.(\d*)([uad]?)(?:l([uad]))?$/);
      const way = (c?: string) =>
        (({ u: "up", a: "across", d: "deep" }) as const)[c as "u"];
      const [x, y, z] = place.slice(1).split(",").map(Number);
      const marks = flags.split("#")[0];
      return {
        name: name || k?.name || `BGG game ${id}`,
        ...(dims ? { size: dims } : {}),
        ...(id ? { bggId: id } : {}),
        ...(cube ? { cube: { shelf, row, col } } : {}),
        ...(marks.startsWith("x") ? { excluded: true } : {}),
        ...(marks.includes("f") ? { favourite: true } : {}),
        ...(flags.includes("#")
          ? { color: flags.slice(flags.indexOf("#")) }
          : {}),
        ...(pile
          ? {
              pile: +pile[1],
              ...(pile[2] ? { level: +pile[2] } : {}),
              ...(pile[3] ? { thin: way(pile[3]) } : {}),
              ...(pile[4] ? { long: way(pile[4]) } : {}),
            }
          : place && dims
            ? { at: { x, y, ...(z ? { z } : {}), ...turned(dims, +place[0]) } }
            : {}),
      };
    },
  );
  games.forEach(([, , , , base], i) => {
    if (base)
      out[i].expands = base.startsWith("@")
        ? (out[+base.slice(1)]?.name ?? base)
        : base;
  });
  const plan: TextPlan = {
    snug: 1,
    standHeight: num(stand),
    wallGap: num(wall),
    games: out,
    ...(units.length
      ? {
          shelves: units.map((u) => {
            const [cols, rows, w, h, d, stack, ...name] = u.split(",");
            return {
              cols: +cols,
              rows: +rows,
              ...(w ? { cube: [+w, +h, +d] as Dims } : {}),
              ...(stack ? { stack: +stack } : {}),
              ...(name.length && name.join(",")
                ? { name: name.join(",") }
                : {}),
            };
          }),
        }
      : {}),
  };
  return JSON.stringify(plan, null, 1);
}

const squeeze = async (
  bytes: Uint8Array,
  s: CompressionStream | DecompressionStream,
) =>
  new Uint8Array(
    await new Response(
      new Blob([bytes as BlobPart]).stream().pipeThrough(s),
    ).arrayBuffer(),
  );

const b64 = (bytes: Uint8Array) => {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
const unb64 = (s: string) =>
  Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) =>
    c.charCodeAt(0),
  );
/** Older #p= and #plan= links: deflated text. */
export const deflate = async (text: string) =>
  b64(
    await squeeze(
      new TextEncoder().encode(text),
      new CompressionStream("deflate-raw"),
    ),
  );
const inflate = async (s: string) =>
  new TextDecoder().decode(
    await squeeze(unb64(s), new DecompressionStream("deflate-raw")),
  );

/** A tiny link to the plan (#z=, src/core/tiny.ts). If the store does not answer, every game keeps its name and size in the link. */
export async function planLink(
  json: string,
  lookup: Lookup,
  site = SITE,
): Promise<string> {
  const p = JSON.parse(
    json.slice(json.indexOf("{"), json.lastIndexOf("}") + 1),
  ) as TextPlan;
  const ids = [
    ...new Set(p.games.map((g) => g.bggId).filter((id): id is string => !!id)),
  ];
  const known = ids.length
    ? await lookup({ ids, assign: true }).catch(() => [])
    : [];
  return `${site}/#z=${b64(encodeTiny(p, known))}`;
}

/** The plan JSON in a link's hash, or null when the hash holds no plan. Throws for a damaged link. */
export async function readLink(
  hash: string,
  lookup: Lookup,
): Promise<string | null> {
  const tiny = hash.match(/^#z=(.+)$/)?.[1];
  if (tiny)
    return JSON.stringify(await decodeTiny(unb64(tiny), lookup), null, 1);
  const short = hash.match(/^#p=(.+)$/)?.[1];
  if (short) return longPlan(await inflate(short), lookup);
  const v = hash.match(/^#plan=(.+)$/)?.[1];
  if (!v) return null;
  if (/^(%7B|\{)/i.test(v)) return decodeURIComponent(v);
  return inflate(v);
}
