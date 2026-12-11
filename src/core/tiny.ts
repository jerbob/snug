// The tiny link format (#z=): a plan in as few bits as it can, for links. Built for plans whose games the game
// store knows (src/games.ts): such a game costs its store code (about 10 bits) and a few bits for its place.
// Anything that repeats from the game before costs 1 bit. Order carries the rest: games go by cube, then pile
// and level (or place), so levels need no bits. Sizes and places are in mm (0.1 cm).
import type { Known, Lookup } from "./link";
import { cm, same } from "./link";
import {
  type TextCube,
  type TextGame,
  type TextPlan,
  type TextShelf,
  turned,
  turnOf,
  type Way,
} from "./text";
import type { Dims } from "./types";

const VERSION = 2;
const WAYS: (Way | undefined)[] = [undefined, "up", "across", "deep"];

class Writer {
  bytes: number[] = [];
  private n = 0;
  put(v: number, width: number) {
    for (let i = width - 1; i >= 0; i--) {
      if (this.n % 8 === 0) this.bytes.push(0);
      if (Math.floor(v / 2 ** i) % 2)
        this.bytes[this.bytes.length - 1] |= 0x80 >> (this.n % 8);
      this.n++;
    }
  }
  flag(b: boolean) {
    this.put(b ? 1 : 0, 1);
  }
  /** A whole number of any size: its width in 5 bits, then the number. */
  uv(v: number) {
    const w = v > 0 ? Math.floor(Math.log2(v)) + 1 : 0;
    this.put(w, 5);
    this.put(v, w);
  }
  /** A small number from 1: as many 0 bits as its width less 1, then the number. 1 costs 1 bit, 2-3 cost 3, 4-7 cost 5. */
  gamma(v: number) {
    const w = Math.floor(Math.log2(v));
    this.put(0, w);
    this.put(v, w + 1);
  }
  /** A link code, after the one before: the difference when that is shorter (codes in a row cost 4 bits), else the code. */
  code(v: number, before: number) {
    const d = v - before,
      zz = d >= 0 ? 2 * d : -2 * d - 1;
    const near = 2 * Math.floor(Math.log2(zz + 1)) + 1,
      far = 5 + Math.floor(Math.log2(v)) + 1;
    this.flag(near <= far);
    if (near <= far) this.gamma(zz + 1);
    else this.uv(v);
  }
  mm(v: number, width = 11) {
    this.put(Math.min(2 ** width - 1, Math.max(0, Math.round(v * 10))), width);
  }
  str(s: string) {
    const b = new TextEncoder().encode(s);
    this.uv(b.length);
    for (const x of b) this.put(x, 8);
  }
}

class Reader {
  private i = 0;
  constructor(private b: Uint8Array) {}
  get(width: number) {
    // A damaged link reads past its end: stop there, before a huge count builds a huge plan.
    if (this.i + width > this.b.length * 8)
      throw new Error("The link ends too soon.");
    let v = 0;
    for (let k = 0; k < width; k++, this.i++)
      v = v * 2 + ((this.b[this.i >> 3] >> (7 - (this.i & 7))) & 1);
    return v;
  }
  flag() {
    return this.get(1) === 1;
  }
  uv() {
    return this.get(this.get(5));
  }
  gamma() {
    let w = 0;
    while (w < 32 && this.get(1) === 0) w++;
    return 2 ** w + this.get(w);
  }
  code(before: number) {
    if (!this.flag()) return this.uv();
    const zz = this.gamma() - 1;
    return before + (zz % 2 ? -(zz + 1) / 2 : zz / 2);
  }
  mm(width = 11) {
    return this.get(width) / 10;
  }
  str() {
    const n = this.uv();
    return new TextDecoder().decode(
      Uint8Array.from({ length: n }, () => this.get(8)),
    );
  }
}

const r1 = (v: number) => Math.round(v * 10) / 10;
/** The cube after this one, reading each shelving unit by rows from the top left. */
const nextCube = (c: TextCube, shelves?: TextShelf[]) => {
  const cols = shelves?.[(c.shelf ?? 1) - 1]?.cols ?? 2;
  return c.col < cols
    ? { shelf: c.shelf ?? 1, row: c.row, col: c.col + 1 }
    : { shelf: c.shelf ?? 1, row: c.row + 1, col: 1 };
};
const sameCube = (a?: TextCube, b?: TextCube) =>
  !!a &&
  !!b &&
  (a.shelf ?? 1) === (b.shelf ?? 1) &&
  a.row === b.row &&
  a.col === b.col;
const cubeKey = (g: TextGame) =>
  g.cube ? ((g.cube.shelf ?? 1) * 100 + g.cube.row) * 100 + g.cube.col : 1e9;
/** Games by cube; in a cube, piles by pile and level, then exact places by row (z), x and y, then the rest. */
function order(games: TextGame[]): number[] {
  const key = (g: TextGame) => [
    cubeKey(g),
    g.pile ? 0 : g.at ? 1 : 2,
    g.pile ?? g.at?.z ?? 0,
    g.pile ? (g.level ?? 1e9) : (g.at?.x ?? 0),
    g.at?.y ?? 0,
  ];
  return games
    .map((_, i) => i)
    .sort((a, b) => {
      const x = key(games[a]),
        y = key(games[b]);
      for (let k = 0; k < x.length; k++) if (x[k] !== y[k]) return x[k] - y[k];
      return a - b;
    });
}

/** What a game's record says: the parts that are often the same from one game to the next. */
interface Rec {
  kind: number;
  named: boolean;
  cube: boolean;
  place: number;
  excluded: boolean;
  color: boolean;
  favourite: boolean;
  expands: number;
}
const recKey = (r: Rec) => Object.values(r).join();
/** Kinds: 0 a store game at its common size, 1 a store game at one edition's size, 2 a BGG id with its own size, 3 no BGG id. */

interface Box {
  cube: number;
  z: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

export function encodeTiny(p: TextPlan, known: Known[]): Uint8Array {
  const b = new Writer();
  b.put(VERSION, 3);
  b.flag(!!p.shelves?.length);
  if (p.shelves?.length) {
    b.put(p.shelves.length - 1, 5);
    for (const s of p.shelves) {
      b.put(s.cols, 4);
      b.put(s.rows, 4);
      b.put(s.stack ?? 0, 5);
      b.flag(!!s.cube);
      if (s.cube) for (const v of s.cube) b.mm(v);
      b.flag(!!s.name);
      if (s.name) b.str(s.name);
    }
  }
  b.flag(p.standHeight !== undefined);
  if (p.standHeight !== undefined) b.mm(p.standHeight);
  b.flag(p.wallGap !== undefined);
  if (p.wallGap !== undefined) b.mm(p.wallGap, 9);

  const store = new Map(
    known.filter((k) => k.code !== undefined).map((k) => [k.id, k]),
  );
  const idx = order(p.games);
  const at = new Map(idx.map((i, n) => [p.games[i].name.toLowerCase(), n]));
  b.uv(idx.length);
  let rec = "",
    cube = -1,
    pile = -1,
    turn = "",
    prev: Box | undefined,
    code = 0,
    lastCube: TextCube | undefined;
  const boxes: Box[] = [];
  for (const i of idx) {
    const g = p.games[i];
    const k = g.bggId ? store.get(g.bggId) : undefined;
    const edition =
      k && g.size && !(k.common && same(g.size, cm(k.common)))
        ? k.editions.find((e) => same(g.size!, cm(e.size)))
        : undefined;
    const kind =
      k && (!g.size || (k.common && same(g.size, cm(k.common))))
        ? 0
        : k && edition
          ? 1
          : g.bggId
            ? 2
            : 3;
    // The size that the reader will get, for places that follow from the box before.
    const size = (
      kind === 0
        ? k!.common
          ? cm(k!.common)
          : undefined
        : kind === 1
          ? cm(edition!.size)
          : g.size?.map(r1)
    ) as Dims | undefined;
    const r: Rec = {
      kind,
      named: kind < 2 ? k!.name !== g.name : true,
      cube: !!g.cube,
      place: g.cube && g.pile ? 1 : g.cube && g.at && size ? 2 : 0,
      excluded: !!g.excluded,
      color: !!g.color,
      favourite: !!g.favourite,
      expands:
        g.expands === undefined ? 0 : at.has(g.expands.toLowerCase()) ? 1 : 2,
    };
    b.flag(recKey(r) === rec);
    if (recKey(r) !== rec) {
      b.put(r.kind, 2);
      b.flag(r.named);
      b.flag(r.cube);
      b.put(r.place, 2);
      b.flag(r.excluded);
      b.flag(r.color);
      b.flag(r.favourite);
      b.put(r.expands, 2);
      rec = recKey(r);
    }
    if (kind < 2) {
      b.code(k!.code!, code);
      code = k!.code!;
    }
    if (kind === 1) b.uv(+edition!.id);
    if (kind === 2) b.uv(+g.bggId!);
    if (kind >= 2) {
      b.flag(!!g.size);
      if (g.size) for (const v of g.size) b.mm(v);
    }
    if (r.named) b.str(g.name);
    const c = cubeKey(g);
    if (g.cube) {
      // The same cube as the game before: 1 bit. The next cube along: 2 bits. Else written out.
      b.flag(c === cube);
      if (c !== cube) {
        const next =
          !!lastCube && sameCube(g.cube, nextCube(lastCube, p.shelves));
        if (lastCube) b.flag(next);
        if (!next) {
          b.put((g.cube.shelf ?? 1) - 1, 5);
          b.put(g.cube.row - 1, 4);
          b.put(g.cube.col - 1, 4);
        }
        pile = -1;
        prev = undefined;
      }
      cube = c;
      lastCube = g.cube;
    }
    if (r.place === 1) {
      b.flag(g.pile === pile);
      if (g.pile !== pile) b.gamma(g.pile!);
      pile = g.pile!;
      const t = `${WAYS.indexOf(g.thin ?? (g.upright ? "across" : undefined))},${WAYS.indexOf(g.long)}`;
      b.flag(t === turn);
      if (t !== turn) {
        const [a, l] = t.split(",").map(Number);
        b.put(a, 2);
        b.put(l, 2);
        turn = t;
      }
    }
    if (r.place === 2) {
      const tn = turnOf(size!, g.at!);
      const { w, h } = turned(size!, tn);
      const z = r1(g.at!.z ?? 0),
        x = r1(g.at!.x),
        y = r1(g.at!.y);
      b.put(tn, 3);
      const near = (u: number, v: number) => Math.abs(u - v) < 0.051;
      const row = boxes.filter((o) => o.cube === c && o.z === z);
      // 1: on top of the box before. 2: front row, on the floor, beside every box so far. 0: written out.
      const code =
        prev &&
        prev.cube === c &&
        prev.z === z &&
        near(prev.x, x) &&
        near(prev.y + prev.h, y)
          ? 1
          : z === 0 &&
              row.length &&
              near(y, 0) &&
              near(Math.max(...row.map((o) => o.x + o.w)), x)
            ? 2
            : 0;
      b.put(code, 2);
      const box: Box =
        code === 1
          ? { cube: c, z, x: prev!.x, y: prev!.y + prev!.h, w, h }
          : code === 2
            ? {
                cube: c,
                z,
                x: Math.max(...row.map((o) => o.x + o.w)),
                y: 0,
                w,
                h,
              }
            : { cube: c, z, x, y, w, h };
      if (code === 0) {
        b.mm(x);
        b.mm(y);
        b.flag(z > 0);
        if (z > 0) b.mm(z);
      }
      boxes.push(box);
      prev = box;
    }
    if (r.expands === 1) b.uv(at.get(g.expands!.toLowerCase())!);
    if (r.expands === 2) b.str(g.expands!);
    // Colours in 12 bits (4 per channel): close enough to draw a box.
    if (g.color) {
      const v = parseInt(g.color.slice(1), 16) || 0;
      for (const s of [16, 8, 0]) b.put(Math.round(((v >> s) & 255) / 17), 4);
    }
  }
  return Uint8Array.from(b.bytes);
}

export async function decodeTiny(
  bytes: Uint8Array,
  lookup: Lookup,
): Promise<TextPlan> {
  const b = new Reader(bytes);
  const version = b.get(3);
  if (version > VERSION) throw new Error("This link is from a newer Snug.");
  const plan: TextPlan = { snug: 1, games: [] };
  if (b.flag()) {
    plan.shelves = Array.from({ length: b.get(5) + 1 }, () => {
      const cols = b.get(4),
        rows = b.get(4),
        stack = b.get(5);
      const cube = b.flag() ? ([b.mm(), b.mm(), b.mm()] as Dims) : undefined;
      const name = b.flag() ? b.str() : undefined;
      return {
        cols,
        rows,
        ...(stack ? { stack } : {}),
        ...(cube ? { cube } : {}),
        ...(name ? { name } : {}),
      };
    });
  }
  if (b.flag()) plan.standHeight = b.mm();
  if (b.flag()) plan.wallGap = b.mm(9);

  // First pass: read the bits. Sizes from the store come after one lookup, so places that need them wait.
  type Raw = {
    r: Rec;
    code?: number;
    edition?: string;
    bggId?: string;
    size?: Dims;
    name?: string;
    cube?: TextGame["cube"];
    pile?: number;
    level?: number;
    thin?: Way;
    long?: Way;
    turn?: number;
    pos?: number;
    x?: number;
    y?: number;
    z?: number;
    expands?: number | string;
    color?: string;
  };
  const raws: Raw[] = [];
  let r: Rec | undefined,
    cube: TextGame["cube"],
    pile = -1,
    turn: [Way | undefined, Way | undefined] = [undefined, undefined],
    code = 0;
  const levels = new Map<string, number>();
  for (let n = b.uv(); n > 0; n--) {
    if (!b.flag())
      r = {
        kind: b.get(2),
        named: b.flag(),
        cube: b.flag(),
        place: b.get(2),
        excluded: b.flag(),
        color: b.flag(),
        favourite: version >= 2 ? b.flag() : false,
        expands: b.get(2),
      };
    const x: Raw = { r: r! };
    if (r!.kind < 2) x.code = code = b.code(code);
    if (r!.kind === 1) x.edition = String(b.uv());
    if (r!.kind === 2) x.bggId = String(b.uv());
    if (r!.kind >= 2 && b.flag()) x.size = [b.mm(), b.mm(), b.mm()];
    if (r!.named) x.name = b.str();
    if (r!.cube) {
      if (!b.flag()) {
        cube =
          cube && b.flag()
            ? nextCube(cube, plan.shelves)
            : { shelf: b.get(5) + 1, row: b.get(4) + 1, col: b.get(4) + 1 };
        pile = -1;
      }
      x.cube = cube;
    }
    if (r!.place === 1) {
      if (!b.flag()) pile = b.gamma();
      x.pile = pile;
      const key = `${cube?.shelf},${cube?.row},${cube?.col},${pile}`;
      x.level = (levels.get(key) ?? 0) + 1;
      levels.set(key, x.level);
      if (!b.flag()) turn = [WAYS[b.get(2)], WAYS[b.get(2)]];
      [x.thin, x.long] = turn;
    }
    if (r!.place === 2) {
      x.turn = b.get(3);
      x.pos = b.get(2);
      if (x.pos === 0) {
        x.x = b.mm();
        x.y = b.mm();
        if (b.flag()) x.z = b.mm();
      }
    }
    if (r!.expands === 1) x.expands = b.uv();
    if (r!.expands === 2) x.expands = b.str();
    if (r!.color)
      x.color =
        "#" + [0, 1, 2].map(() => b.get(4).toString(16).repeat(2)).join("");
    raws.push(x);
  }

  const codes = raws.filter((x) => x.code !== undefined).map((x) => x.code!);
  const store = new Map(
    (codes.length ? await lookup({ codes }) : []).map((k) => [k.code, k]),
  );
  const boxes: Box[] = [];
  let prev: Box | undefined;
  plan.games = raws.map((x) => {
    const k = x.code !== undefined ? store.get(x.code) : undefined;
    const inches = x.edition
      ? k?.editions.find((e) => e.id === x.edition)?.size
      : k?.common;
    const size = x.size ?? (inches ? cm(inches) : undefined);
    const g: TextGame = {
      name: x.name ?? k?.name ?? "A game that Snug no longer knows",
      ...(size ? { size } : {}),
      ...(k ? { bggId: k.id } : x.bggId ? { bggId: x.bggId } : {}),
      ...(x.cube ? { cube: x.cube } : {}),
      ...(x.r.excluded ? { excluded: true } : {}),
      ...(x.r.favourite ? { favourite: true } : {}),
      ...(x.color ? { color: x.color } : {}),
      ...(x.pile
        ? {
            pile: x.pile,
            level: x.level,
            ...(x.thin ? { thin: x.thin } : {}),
            ...(x.long ? { long: x.long } : {}),
          }
        : {}),
    };
    if (x.turn !== undefined && size && x.cube) {
      const c = cubeKey(g),
        { w, h, d } = turned(size, x.turn);
      const z = x.pos === 0 ? (x.z ?? 0) : x.pos === 1 ? (prev?.z ?? 0) : 0;
      const row = boxes.filter((o) => o.cube === c && o.z === z);
      const box: Box =
        x.pos === 1 && prev
          ? { cube: c, z, x: prev.x, y: prev.y + prev.h, w, h }
          : x.pos === 2
            ? {
                cube: c,
                z,
                x: Math.max(0, ...row.map((o) => o.x + o.w)),
                y: 0,
                w,
                h,
              }
            : { cube: c, z, x: x.x ?? 0, y: x.y ?? 0, w, h };
      boxes.push(box);
      prev = box;
      g.at = { x: r1(box.x), y: r1(box.y), ...(z ? { z } : {}), w, h, d };
    }
    return g;
  });
  raws.forEach((x, i) => {
    if (x.expands !== undefined)
      plan.games[i].expands =
        typeof x.expands === "number"
          ? (plan.games[x.expands]?.name ?? "")
          : x.expands;
  });
  return plan;
}
