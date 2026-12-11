import {
  type CollectionConfig,
  cubeId,
  KALLAX,
  type ShelfConfig,
} from "./data";
import type { Dims, Game, Layout, Placed } from "./types";

// A plan as text (JSON), for people and AI chat apps. public/llms.txt describes it. Sizes are in cm.

export interface TextShelf {
  name?: string;
  rows: number;
  cols: number;
  cube?: Dims;
  stack?: number;
}
/** A cube: shelving unit (1 is the first in "shelves"), row from the top, column from the left. All count from 1. */
export interface TextCube {
  shelf?: number;
  row: number;
  col: number;
}
/** Where a box is in its cube: cm from the left wall (x), the floor (y) and the front (z, back row only), and its sides across (w), up (h) and deep (d). */
export interface TextAt {
  x: number;
  y: number;
  z?: number;
  w: number;
  h: number;
  d: number;
}
/**
 * A game in a plan. Its place in the cube, if the plan gives one: `at`, exact. Or `pile` (from the left, 1 up),
 * `level` (from the bottom of the pile, 1 up), and its turn: where its thinnest side (`thin`) and its longest side (`long`)
 * point. `thin`: "up" lies flat (the default), "across" stands like a book, "deep" faces out. `upright: true` is `thin: "across"`.
 */
export interface TextGame {
  name: string;
  size?: Dims;
  expands?: string;
  bggId?: string;
  color?: string;
  excluded?: boolean;
  /** Always show this game on the front row of its cube. */
  favourite?: boolean;
  cube?: TextCube;
  at?: TextAt;
  pile?: number;
  level?: number;
  upright?: boolean;
  thin?: Way;
  long?: Way;
}
export type Way = "up" | "across" | "deep";
const WAYS: Way[] = ["up", "across", "deep"];

/** The six ways to turn a box: which of its three sizes goes across, up and deep. */
const TURNS = [
  [0, 1, 2],
  [0, 2, 1],
  [1, 0, 2],
  [1, 2, 0],
  [2, 0, 1],
  [2, 1, 0],
];
/** The turn of a box (an index into TURNS) whose sides come closest to these. */
export function turnOf(
  size: Dims,
  s: { w: number; h: number; d: number },
): number {
  const err = TURNS.map(
    (t) =>
      Math.abs(size[t[0]] - s.w) +
      Math.abs(size[t[1]] - s.h) +
      Math.abs(size[t[2]] - s.d),
  );
  return err.indexOf(Math.min(...err));
}
export const turned = (size: Dims, turn: number) => {
  const t = TURNS[turn];
  return { w: size[t[0]], h: size[t[1]], d: size[t[2]] };
};
export interface TextPlan {
  snug: 1;
  shelves?: TextShelf[];
  standHeight?: number;
  wallGap?: number;
  games: TextGame[];
}

/** The current configuration as text. With a layout, each placed game also gets its cube and its place in it. */
export function writePlan(
  shelf: ShelfConfig,
  games: (Game & { excluded?: boolean })[],
  layout?: Layout,
): string {
  const placed = new Map(layout?.placed.map((p) => [p.gameId, p]));
  const nameOf = new Map(games.map((g) => [g.id, g.name]));
  const where = (id?: string): TextCube | undefined => {
    for (const [i, u] of shelf.units.entries())
      for (let row = 0; row < u.rows; row++)
        for (let col = 0; col < u.cols; col++)
          if (cubeId(u.id, row, col) === id)
            return { shelf: i + 1, row: row + 1, col: col + 1 };
  };
  const r = (n: number) => Math.round(n * 10) / 10;
  const plan: TextPlan = {
    snug: 1,
    // No shelves: left out, so the plan keeps the shelves of whoever reads it.
    shelves: !shelf.units.length
      ? undefined
      : shelf.units.map((u) => ({
          name: u.name,
          rows: u.rows,
          cols: u.cols,
          cube: [u.cube.w, u.cube.h, u.cube.d],
          stack: u.stack,
        })),
    standHeight: shelf.standHeight,
    wallGap: shelf.wallGap,
    games: games.map((g) => ({
      name: g.name,
      size: g.dims.map(r) as Dims,
      ...(g.baseId && nameOf.has(g.baseId)
        ? { expands: nameOf.get(g.baseId) }
        : {}),
      ...(/^\d+$/.test(g.id) ? { bggId: g.id } : {}),
      ...(g.color ? { color: g.color } : {}),
      ...(g.excluded ? { excluded: true } : {}),
      ...(g.favourite ? { favourite: true } : {}),
      ...(() => {
        const p = placed.get(g.id),
          cube = where(p?.cubeId ?? g.cube);
        if (!cube) return {};
        return {
          cube,
          ...(p
            ? {
                at: {
                  x: r(p.x),
                  y: r(p.y),
                  ...(p.z ? { z: r(p.z) } : {}),
                  w: r(p.w),
                  h: r(p.h),
                  d: r(p.d),
                },
              }
            : {}),
        };
      })(),
    })),
  };
  return JSON.stringify(plan, null, 1);
}

const num = (v: unknown, lo: number, hi: number) =>
  typeof v === "number" && v >= lo && v <= hi;
const size = (v: unknown): v is Dims =>
  Array.isArray(v) && v.length === 3 && v.every((x) => num(x, 0.5, 200));

/**
 * Reads a plan from text. A game with no size gets the size of a known game with the same name, else it goes in `missing`.
 * Throws an Error with a plain-English message for text that it cannot use.
 */
export function readPlan(
  text: string,
  known: Game[],
  current: ShelfConfig,
): {
  shelf: ShelfConfig;
  collection: CollectionConfig;
  missing: string[];
  placed: Placed[];
} {
  let p: TextPlan;
  // AI chat apps often wrap the text in ``` fences or add a sentence: read from the first { to the last }.
  try {
    p = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1));
  } catch {
    throw new Error(
      "This is not a Snug plan: the text must be JSON, as https://snug.jerbob.me/llms.txt shows.",
    );
  }
  if (!p || !Array.isArray(p.games))
    throw new Error('The plan has no "games" list.');
  if (p.games.length > 2000)
    throw new Error("The plan has more than 2000 games.");
  if (
    p.shelves &&
    (!Array.isArray(p.shelves) || p.shelves.length < 1 || p.shelves.length > 20)
  )
    throw new Error('"shelves" must list 1 to 20 shelving units.');

  const units = p.shelves?.map((s, i) => {
    if (
      !num(s.rows, 1, 10) ||
      !num(s.cols, 1, 10) ||
      !Number.isInteger(s.rows) ||
      !Number.isInteger(s.cols)
    )
      throw new Error(
        `Shelving unit ${i + 1} needs "rows" and "cols" from 1 to 10.`,
      );
    if (s.cube !== undefined && !size(s.cube))
      throw new Error(
        `Shelving unit ${i + 1}: "cube" must be [width, height, depth] in cm.`,
      );
    const [w, h, d] = s.cube ?? [KALLAX.w, KALLAX.h, KALLAX.d];
    return {
      id: `u${i + 1}`,
      name: String(s.name ?? `Kallax ${s.cols}×${s.rows}`).slice(0, 60),
      rows: s.rows,
      cols: s.cols,
      cube: { w, h, d },
      stack: num(s.stack, 0, 20) ? Math.floor(s.stack!) : 0,
    };
  });
  const shelf: ShelfConfig = {
    units: units ?? current.units,
    standHeight: num(p.standHeight, 0, 200)
      ? p.standHeight!
      : current.standHeight,
    wallGap: num(p.wallGap, 0, 50) ? p.wallGap! : current.wallGap,
  };

  const byName = new Map(known.map((g) => [g.name.toLowerCase(), g]));
  const missing: string[] = [];
  const games: (Game & { excluded?: boolean })[] = [];
  const ids = new Set<string>();
  // Games with a place in their cube: `at` goes straight in; piles are built below.
  const placed: Placed[] = [];
  const piles: {
    id: string;
    dims: Dims;
    cube: string;
    room: { w: number; h: number; d: number };
    pile: number;
    level: number;
    thin: Way;
    long?: Way;
  }[] = [];
  p.games.forEach((g, i) => {
    if (!g || typeof g.name !== "string" || !g.name.trim())
      throw new Error(`Game ${i + 1} has no name.`);
    const name = g.name.trim().slice(0, 120);
    if (g.size !== undefined && !size(g.size))
      throw new Error(
        `${name}: "size" must be the three sides of the box in cm, such as [29.6, 29.6, 7.1].`,
      );
    let cube: string | undefined;
    if (g.cube !== undefined) {
      const { shelf: n = 1, row, col } = g.cube ?? {};
      const u = shelf.units[n - 1];
      if (
        !u ||
        !Number.isInteger(row) ||
        !Number.isInteger(col) ||
        row < 1 ||
        col < 1 ||
        row > u.rows ||
        col > u.cols
      )
        throw new Error(
          `${name}: "cube" must name a cube of the shelves, such as { "shelf": 1, "row": 1, "col": 2 }.`,
        );
      cube = cubeId(u.id, row - 1, col - 1);
    }
    if (
      g.at !== undefined &&
      !(
        g.at &&
        ["x", "y", "w", "h", "d"].every((k) => num(g.at![k as "x"], 0, 200)) &&
        (g.at.z === undefined || num(g.at.z, 0, 200))
      )
    )
      throw new Error(
        `${name}: "at" needs x, y, w, h and d in cm (and z for the back row).`,
      );
    for (const k of ["pile", "level"] as const)
      if (g[k] !== undefined && !(Number.isInteger(g[k]) && num(g[k], 1, 100)))
        throw new Error(`${name}: "${k}" must be a whole number from 1.`);
    for (const k of ["thin", "long"] as const)
      if (g[k] !== undefined && !WAYS.includes(g[k]!))
        throw new Error(`${name}: "${k}" must be "up", "across" or "deep".`);
    const thin: Way = g.thin ?? (g.upright === true ? "across" : "up");
    if (g.long !== undefined && g.long === thin)
      throw new Error(`${name}: "thin" and "long" must point different ways.`);
    const dims = g.size ?? byName.get(name.toLowerCase())?.dims;
    if (!dims) {
      missing.push(name);
      return;
    }
    let id =
      typeof g.bggId === "string" && /^\d{1,9}$/.test(g.bggId)
        ? g.bggId
        : `text-${i + 1}`;
    if (ids.has(id)) id = `text-${i + 1}`;
    ids.add(id);
    games.push({
      id,
      name,
      dims: [...dims] as Dims,
      ...(typeof g.color === "string" && /^#[0-9a-f]{6}$/i.test(g.color)
        ? { color: g.color }
        : {}),
      ...(g.excluded === true ? { excluded: true } : {}),
      ...(g.favourite === true ? { favourite: true } : {}),
      ...(cube ? { cube } : {}),
      ...(typeof g.expands === "string" ? { baseId: g.expands } : {}),
    });
    if (cube && g.at)
      placed.push({
        gameId: id,
        cubeId: cube,
        x: g.at.x,
        y: g.at.y,
        ...(g.at.z ? { z: g.at.z } : {}),
        ...turned(dims as Dims, turnOf(dims as Dims, g.at)),
      });
    else if (cube && g.pile) {
      const u = shelf.units[(g.cube!.shelf ?? 1) - 1];
      piles.push({
        id,
        dims: dims as Dims,
        cube,
        room: u.cube,
        pile: g.pile,
        level: g.level ?? 1e9,
        thin,
        ...(g.long ? { long: g.long } : {}),
      });
    }
  });
  // "expands" names the base game: swap the name for its id. An unknown base game is ignored.
  const idOf = new Map(games.map((g) => [g.name.toLowerCase(), g.id]));
  for (const g of games)
    if (g.baseId) {
      const id = idOf.get(g.baseId.toLowerCase());
      if (id && id !== g.id) g.baseId = id;
      else delete g.baseId;
    }
  if (!games.length) throw new Error("The plan has no game with a box size.");
  // Piles: side by side from the left wall, each as wide as its widest box. Boxes in a pile sit on each other.
  // The thinnest side points where `thin` says. The longest side points where `long` says, else: up for a box that
  // stands, when the cube is tall enough; across for a flat box, when the cube is wide enough; else the other way.
  for (const cube of new Set(piles.map((e) => e.cube))) {
    const inCube = piles.filter((e) => e.cube === cube);
    let x = 0;
    for (const n of [...new Set(inCube.map((e) => e.pile))].sort(
      (a, b) => a - b,
    )) {
      let y = 0,
        wide = 0;
      for (const e of inCube
        .filter((e) => e.pile === n)
        .sort((a, b) => a.level - b.level)) {
        const [big, mid, small] = [...e.dims].sort((a, b) => b - a);
        const axis = { up: "h", across: "w", deep: "d" } as const;
        const room = { up: e.room.h, across: e.room.w, deep: e.room.d };
        // The default for the longest side: up before across before deep.
        const [first, second] = WAYS.filter((w) => w !== e.thin);
        const long = e.long ?? (big <= room[first] ? first : second);
        const s = { w: 0, h: 0, d: 0 };
        s[axis[e.thin]] = small;
        s[axis[long]] = big;
        s[axis[WAYS.find((w) => w !== e.thin && w !== long)!]] = mid;
        placed.push({ gameId: e.id, cubeId: cube, x, y, ...s });
        y += s.h;
        wide = Math.max(wide, s.w);
      }
      x += wide;
    }
  }
  // The games replace the collection. `text` marks it, so the built-in collection does not come back.
  return {
    shelf,
    collection: { edits: {}, added: games, text: true },
    missing,
    placed,
  };
}
