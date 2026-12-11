import {
  backCube,
  checkBox,
  fitsEmptyCube,
  frontRow,
  orientations,
  score,
  supporters,
} from "./rules";
import type {
  Cube,
  Game,
  Layout,
  Orientation,
  Pack,
  PackInput,
  Placed,
  Rules,
  Shelf,
} from "./types";

/** Seeded random numbers (mulberry32), so that runs repeat. */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The cubes in the order they fill: shelf order. */
export const fillOrder = (shelf: Shelf) => shelf.cubes;

/** The lowest valid position of a box in one orientation, then the leftmost, or null. */
function firstPosition(
  cube: Cube,
  inCube: Placed[],
  game: Game,
  o: Orientation,
  rules: Rules,
): Placed | null {
  // Boxes cannot overlap: no room when the free front area is smaller than the box face.
  if (
    inCube.reduce((a, p) => a + p.w * p.h, 0) + o.w * o.h >
    cube.w * cube.h + 1e-6
  )
    return null;
  const xs = new Set([0, cube.w - o.w]);
  // Line up with the walls and with the edges of other boxes, on both sides.
  for (const p of inCube) {
    xs.add(p.x);
    xs.add(p.x + p.w);
    xs.add(p.x - o.w);
    xs.add(p.x + p.w - o.w);
  }
  const ys = [...new Set([0, ...inCube.map((p) => p.y + p.h)])].sort(
    (a, b) => a - b,
  );
  const sortedXs = [...xs]
    .filter((x) => x >= 0 && x + o.w <= cube.w + 1e-6)
    .sort((a, b) => a - b);
  for (const y of ys) {
    if (y + o.h > cube.h + 1e-6) break; // ys go up
    for (const x of sortedXs) {
      // Fast reject before the full check: most spots overlap a box.
      if (
        inCube.some(
          (p) =>
            x < p.x + p.w - 1e-6 &&
            p.x < x + o.w - 1e-6 &&
            y < p.y + p.h - 1e-6 &&
            p.y < y + o.h - 1e-6,
        )
      )
        continue;
      const box: Placed = {
        gameId: game.id,
        cubeId: cube.id,
        x,
        y,
        ...o,
        noStackOn: game.noStackOn,
      };
      if (!checkBox(box, inCube, cube, rules)) return box; // checkBox skips the box itself, so inCube need not hold it
    }
  }
  return null;
}

/** The lowest valid spot for a game, trying orientations in the given order. */
export function placeInCube(
  cube: Cube,
  inCube: Placed[],
  game: Game,
  oris: readonly Orientation[],
  rules: Rules,
): Placed | null {
  for (const o of oris) {
    if (!fitsEmptyCube(o, cube, rules)) continue;
    const p = firstPosition(cube, inCube, game, o, rules);
    if (p) return p;
  }
  return null;
}

function unplacedReason(game: Game, shelf: Shelf, rules: Rules): string {
  const fitsAny = shelf.cubes.some((c) =>
    orientations(game.dims).some((o) => fitsEmptyCube(o, c, rules)),
  );
  return fitsAny ? "no room left" : "too large for a cube";
}

/** A pile counts as shorter only when it is at least this much lower, in cm. Piles of almost the same height keep their order. */
const SHORTER = 0.5;

// The help window (src/ui/Help.tsx) explains this in plain English. When this changes, update it in the same commit.
/**
 * In a cube at the left or right side of its unit, shorter piles go to that outer side.
 * A pile is a box and everything that rests on it. This works on the cube floor, then on top of each box,
 * so a short box that stands on a flat box also moves outward. Piles move flush to the inner side.
 * Middle cubes, and units one cube wide, keep their order. A move that breaks a rule is undone.
 * With games: then, in each pile, boxes of one family (a base game and its expansions) move next to each other.
 */
// ponytail: one cache for all runs, emptied when full; key by shelf and rules too if they change during a run.
const arranged = new Map<string, Placed[]>();

export function shortOutside(
  layout: Layout,
  shelf: Shelf,
  rules: Rules,
  games?: Game[],
): Layout {
  const family = games && new Map(games.map((g) => [g.id, g.baseId ?? g.id]));
  const placed = [...layout.placed];
  const put = (boxes: Placed[]) => {
    for (const p of boxes)
      placed[placed.findIndex((q) => q.gameId === p.gameId)] = p;
  };
  for (const cube of shelf.cubes) {
    const cols = shelf.units.find((u) => u.id === cube.unitId)?.cols ?? 1;
    // -1: the outer side is left. 0: no outer side (a middle cube, or a unit one cube wide): center the piles.
    const side =
      cols < 2 ? 0 : cube.col === 0 ? -1 : cube.col === cols - 1 ? 1 : 0;
    let front = placed.filter((p) => p.cubeId === cube.id && !p.z);
    // One search step changes one or two cubes: reuse the result for a cube whose boxes did not change.
    const key =
      `${cube.w},${cube.h},${cube.d},${side},${rules.heightTol},${!!family}|` +
      front
        .map((p) => `${p.gameId},${p.x},${p.y},${p.w},${p.h},${p.d}`)
        .join(";");
    const hit = arranged.get(key);
    // The key holds no cube id, so a result can come from another cube with the same boxes: give them this cube.
    if (hit) {
      put(hit.map((p) => ({ ...p, cubeId: cube.id })));
      continue;
    }

    front = settle(front, cube, rules);
    // What each box rests on. Moves keep this, so it is worked out again only after a move.
    const restsOn = () =>
      new Map(
        front.map((b) => [
          b.gameId,
          b.y <= 1e-6
            ? [null as string | null]
            : supporters(b, front, rules).map((s) => s.gameId),
        ]),
      );
    let on = restsOn();
    const carries = (id: string) =>
      [...on.values()].some((ss) => ss.includes(id));
    // Bases: the floor (null), then every box that carries something, from the bottom up. A pass can move a box that
    // a lower base already judged: a top box that slides flush can close a slot. So pass again until nothing moves.
    const line = () => {
      for (let pass = 0, moved = true; moved && pass < 4; pass++) {
        moved = false;
        for (const baseId of [
          null,
          ...[...front].sort((a, b) => a.y - b.y).map((p) => p.gameId),
        ]) {
          if (baseId !== null && !carries(baseId)) continue;
          const next = reorderPiles(
            baseId,
            front,
            on,
            cube,
            side,
            rules,
            family,
          );
          if (next) {
            front = next;
            on = restsOn();
            moved = true;
          }
        }
      }
    };
    line();
    if (family) {
      // Restacking a family keeps each box's left and right position: line the piles up again on their new bases.
      const before = front;
      front = familiesTogether(front, on, family, cube, rules);
      if (front !== before) {
        on = restsOn();
        line();
      }
    }
    if (arranged.size > 20000) arranged.clear();
    arranged.set(key, front);
    put(front);
  }
  return { ...layout, placed };
}

/**
 * Slides each box that sticks out past what it rests on back over its support, when nothing rests on it.
 * The rules allow a little overhang, but an overhanging box can block a whole pile from moving.
 */
function settle(front: Placed[], cube: Cube, rules: Rules): Placed[] {
  for (const [i, b] of front.entries()) {
    if (
      b.y <= 1e-6 ||
      front.some((o) => supporters(o, front, rules).includes(b))
    )
      continue;
    const sups = supporters(b, front, rules);
    const lo = Math.min(...sups.map((s) => s.x)),
      hi = Math.max(...sups.map((s) => s.x + s.w));
    if (!sups.length || b.w > hi - lo) continue;
    const x = Math.min(Math.max(b.x, lo), hi - b.w);
    if (x === b.x) continue;
    const next = front.map((o, j) => (j === i ? { ...o, x } : o));
    if (!checkBox(next[i], next, cube, rules)) front = next;
  }
  return front;
}

/**
 * Reorders the piles on one base (a box, or the floor when null). Null when nothing changes.
 * A pile is the boxes that rest on each other above the base: a box that rests on two boxes joins their piles.
 * The order with the fewest clearly-taller piles on the outer side wins. Among those, the most boxes of one family
 * (a base game and its expansions) that touch, then the bottom-box rule for full piles, then the fewest slots.
 */
function reorderPiles(
  baseId: string | null,
  front: Placed[],
  on: Map<string, (string | null)[]>,
  cube: Cube,
  side: number,
  rules: Rules,
  family?: Map<string, string>,
  deep = true,
): Placed[] | null {
  // Everything above the base.
  const above = new Set<string>();
  for (let grew = true; grew;) {
    grew = false;
    for (const o of front)
      if (
        !above.has(o.gameId) &&
        on
          .get(o.gameId)!
          .some((s) => s === baseId || (s !== null && above.has(s)))
      ) {
        above.add(o.gameId);
        grew = true;
      }
  }
  // A box that also rests on something outside would come apart: leave this base.
  if (
    [...above].some((id) =>
      on.get(id)!.some((s) => s !== baseId && !(s !== null && above.has(s))),
    )
  )
    return null;
  // Join boxes that rest on each other into piles.
  const root = new Map([...above].map((id) => [id, id]));
  const find = (id: string): string =>
    root.get(id) === id ? id : find(root.get(id)!);
  for (const id of above)
    for (const s of on.get(id)!)
      if (s !== null && above.has(s)) root.set(find(id), find(s));
  const groups = new Map<string, Placed[]>();
  for (const o of front)
    if (above.has(o.gameId))
      groups.set(find(o.gameId), [...(groups.get(find(o.gameId)) ?? []), o]);
  const piles = [...groups.values()]
    .map((boxes) => {
      // How tall the pile is: only its top counts, not the boxes it is made of.
      const top = Math.max(...boxes.map((o) => o.y + o.h));
      return {
        boxes,
        lo: Math.min(...boxes.map((o) => o.x)),
        hi: Math.max(...boxes.map((o) => o.x + o.w)),
        top,
      };
    })
    .sort((a, b) => a.lo - b.lo);
  if (!piles.length || piles.some((p, i) => i && p.lo < piles[i - 1].hi - 1e-6))
    return null; // piles that reach over each other

  type Pile = (typeof piles)[number];
  // Shorter piles that are not on the outer side.
  const wrong = (order: Pile[]) =>
    !side
      ? 0
      : order.reduce(
          (n, l, i) =>
            n +
            order.slice(i + 1).filter((r) => side * (r.top - l.top) > SHORTER)
              .length,
          0,
        );
  // Line the piles up on one side of the base: 1 left, -1 right, 0 centered.
  const base = front.find((o) => o.gameId === baseId);
  let [lo, hi] = base ? [base.x, base.x + base.w] : [0, cube.w];
  // A box beside the base that sticks out over it, above the base, is the edge: the piles go flush against it.
  // Monikers (10.11 cm) on My Favourite Things (10.01 cm) reaches 1 mm over Galaxy Trucker beside it.
  const floor = base ? base.y + base.h : 0;
  for (const o of front) {
    if (o === base || above.has(o.gameId) || o.y + o.h <= floor + 1e-6)
      continue;
    if (o.x < lo - 1e-6 && o.x + o.w > lo) lo = o.x + o.w;
    if (o.x + o.w > hi + 1e-6 && o.x < hi) hi = o.x;
  }
  const total = piles.reduce((a, p) => a + p.hi - p.lo, 0);
  const lay = (order: Pile[], align: number) => {
    let x =
      align === 1 ? lo : align === -1 ? hi - total : (lo + hi - total) / 2;
    const shift = new Map<string, number>();
    for (const p of order) {
      for (const o of p.boxes) shift.set(o.gameId, x - p.lo);
      x += p.hi - p.lo;
    }
    return front.map((o) =>
      shift.has(o.gameId) ? { ...o, x: o.x + shift.get(o.gameId)! } : o,
    );
  };
  // The inner side (toward the middle of the unit) first, so that it wins ties. The outer side can close a slot.
  // Not deep: only line the piles up on the inner side (centered in a middle cube), in their order.
  const aligns = !deep ? [side] : side ? [side, -side] : [0, 1, -1];
  // ponytail: every order up to 5 piles (120), else only the sorted order; enough for one cube.
  const orders = !deep
    ? [piles]
    : piles.length <= 5
      ? permutations(piles)
      : [sortedByRule(piles, side)];
  // Best: the fewest clearly-taller piles on the outer side, then the fewest slots between boxes.
  // The current order and the inner side come first, so they win ties.
  // Families count only when the cube holds two boxes of one family.
  const fams = family && front.map((o) => family.get(o.gameId) ?? o.gameId);
  const together =
    fams && new Set(fams).size < fams.length
      ? (next: Placed[]) => familyPairs(next, family!)
      : () => 0;
  // Best: the fewest shorter piles inside, then the most family contacts, then the fewest steps that face the inner
  // side (a straight inner edge matters more than a slot at the other end), then the fewest slots. The current order and the inner side come first, so they win ties.
  // Each order is judged as it is, and with every level above it lined up on the inner side (not deep): else a swap
  // looks worse than it is, with the boxes higher up still lined up for the old order.
  let best: { key: number[]; front: Placed[] } | null = null;
  const beats = (a: number[], b: number[]) => {
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] < b[i];
    return false;
  };
  for (const order of orders) {
    const w = wrong(order);
    if (best && w > best.key[0]) continue;
    for (const align of aligns) {
      const laid = lay(order, align);
      for (const next of deep
        ? [laid, lineUpAbove(laid, above, on, cube, side, rules, family)]
        : [laid]) {
        const key = [
          w,
          -together(next),
          innerSteps(next, on, side),
          slots(next),
        ];
        if (
          (!best || beats(key, best.key)) &&
          !next.some((o) => checkBox(o, next, cube, rules))
        )
          best = { key, front: next };
      }
    }
  }
  return best && best.front.some((o, i) => Math.abs(o.x - front[i].x) > 1e-6)
    ? best.front
    : null;
}

/** Lines up the piles on each box in `ids` that carries boxes on its inner side, from the bottom up. A move that breaks a rule is skipped. */
function lineUpAbove(
  front: Placed[],
  ids: Set<string>,
  on: Map<string, (string | null)[]>,
  cube: Cube,
  side: number,
  rules: Rules,
  family?: Map<string, string>,
): Placed[] {
  // Again until nothing moves (up to 3 passes): a box wider than the one under it lines its pile up first, and
  // only the next pass moves the narrower box under it flush.
  const bases = [...front]
    .filter(
      (o) =>
        ids.has(o.gameId) &&
        [...on.values()].some((ss) => ss.includes(o.gameId)),
    )
    .sort((a, c) => a.y - c.y)
    .map((o) => o.gameId);
  for (let pass = 0, moved = true; moved && pass < 3; pass++) {
    moved = false;
    for (const id of bases) {
      const next = reorderPiles(
        id,
        front,
        on,
        cube,
        side,
        rules,
        family,
        false,
      );
      if (next) {
        front = next;
        moved = true;
      }
    }
  }
  return front;
}

/**
 * Steps that face the inner side: a box whose boxes on top stop more than STEP short of its inner edge.
 * Flat boxes of different widths look neat flush against a standing box, with their uneven ends at the outer wall.
 * Small steps add up: Tsuro 0.9 cm in from Modern Art, Battleship 0.5 cm more, then 0.5 cm more, by the wall.
 */
const STEP = 0.3;
function innerSteps(
  front: Placed[],
  on: Map<string, (string | null)[]>,
  side: number,
): number {
  if (!side) return 0;
  let n = 0;
  for (const b of front) {
    const top = front.filter((o) => on.get(o.gameId)!.includes(b.gameId));
    // The top of a pile counts nothing: one box on top can go flush against its neighbor (Deep Sea Adventure against Startups).
    if (
      !top.some((t) => front.some((o) => on.get(o.gameId)!.includes(t.gameId)))
    )
      continue;
    const short =
      side < 0
        ? b.x + b.w - Math.max(...top.map((o) => o.x + o.w))
        : Math.min(...top.map((o) => o.x)) - b.x;
    if (short > STEP) n++;
  }
  return n;
}

/** Boxes that touch: one on the other, or side by side, with some overlap. */
function touch(a: Placed, b: Placed): boolean {
  const overlap = (a0: number, a1: number, b0: number, b1: number) =>
    Math.min(a1, b1) - Math.max(a0, b0) > 1e-6;
  const near = (u: number, v: number) => Math.abs(u - v) < 0.1;
  return (
    ((near(a.y + a.h, b.y) || near(b.y + b.h, a.y)) &&
      overlap(a.x, a.x + a.w, b.x, b.x + b.w)) ||
    ((near(a.x + a.w, b.x) || near(b.x + b.w, a.x)) &&
      overlap(a.y, a.y + a.h, b.y, b.y + b.h))
  );
}

/**
 * Reorders the boxes inside each stack so that boxes of one family touch, for example a base game and its expansion.
 * A stack is a run of boxes in which each box rests only on the one below, and carries only the one above.
 * The run keeps its height, so the boxes above it stay where they are. Each box keeps its left edge.
 * An order that breaks a rule is skipped. Ties keep the current order.
 */
/** Pairs of boxes of one family that touch. */
function familyPairs(boxes: Placed[], family: Map<string, string>): number {
  const fam = (p: Placed) => family.get(p.gameId) ?? p.gameId;
  return boxes.reduce(
    (n, a, i) =>
      n +
      boxes.slice(i + 1).filter((b) => fam(a) === fam(b) && touch(a, b)).length,
    0,
  );
}

function familiesTogether(
  front: Placed[],
  on: Map<string, (string | null)[]>,
  family: Map<string, string>,
  cube: Cube,
  rules: Rules,
): Placed[] {
  const fam = (p: Placed) => family.get(p.gameId) ?? p.gameId;
  const pairs = (boxes: Placed[]) => familyPairs(boxes, family);
  // A family of one game has nothing to join.
  const counts = new Map<string, number>();
  for (const p of front) counts.set(fam(p), (counts.get(fam(p)) ?? 0) + 1);
  if (![...counts.values()].some((n) => n > 1)) return front;

  const carried = (id: string) =>
    front.filter((o) => on.get(o.gameId)!.includes(id));
  const done = new Set<string>();
  for (const start of [...front].sort((a, b) => a.y - b.y)) {
    if (done.has(start.gameId)) continue;
    // The run upward from this box.
    const run = [start];
    for (;;) {
      const top = run[run.length - 1],
        up = carried(top.gameId);
      if (up.length !== 1 || on.get(up[0].gameId)!.length !== 1) break;
      run.push(up[0]);
    }
    for (const b of run) done.add(b.gameId);
    // ponytail: every order up to 6 boxes (720); a taller run keeps its order.
    if (
      run.length < 2 ||
      run.length > 6 ||
      !run.some((b) => counts.get(fam(b))! > 1)
    )
      continue;
    let best = { n: pairs(front), front };
    for (const order of permutations(run).slice(1)) {
      let y = run[0].y;
      const moved = new Map(
        order.map((b) => {
          const p = { ...b, y };
          y += b.h;
          return [b.gameId, p];
        }),
      );
      const next = front.map((o) => moved.get(o.gameId) ?? o);
      const n = pairs(next);
      if (n > best.n && !next.some((o) => checkBox(o, next, cube, rules)))
        best = { n, front: next };
    }
    front = best.front;
  }
  return front;
}

/** A gap wider than this is open space, not a slot. */
const SLOT = 3;
/** A slot shorter than this does not show, for example the 1 mm notch under a box that reaches over its neighbor. */
const LOW_SLOT = 1;

/** Narrow gaps between boxes side by side at the same height, with no box between them. A gap at a wall is fine, and so is one too low to show (LOW_SLOT). */
function slots(front: Placed[]): number {
  const ys = (a: Placed, b: Placed) => [
    Math.max(a.y, b.y),
    Math.min(a.y + a.h, b.y + b.h),
  ];
  let n = 0;
  for (const l of front)
    for (const r of front) {
      const gap = r.x - (l.x + l.w),
        [y0, y1] = ys(l, r);
      if (gap <= 0.05 || gap > SLOT || y1 - y0 < LOW_SLOT) continue;
      // Another box in the gap, at the same height, closes it.
      if (
        !front.some(
          (c) =>
            c.x < r.x - 1e-6 &&
            c.x + c.w > l.x + l.w + 1e-6 &&
            c.y < y1 - 1e-6 &&
            c.y + c.h > y0 + 1e-6,
        )
      )
        n++;
    }
  return n;
}

function permutations<T>(xs: T[]): T[][] {
  if (xs.length < 2) return [xs];
  return xs.flatMap((x, i) =>
    permutations([...xs.slice(0, i), ...xs.slice(i + 1)]).map((rest) => [
      x,
      ...rest,
    ]),
  );
}

/** Swaps neighbors until no pile is clearly taller than the one on its inner side. */
function sortedByRule<T extends { top: number }>(
  piles: T[],
  side: number,
): T[] {
  const order = [...piles];
  for (let swapped = true; swapped;) {
    swapped = false;
    for (let i = 0; i + 1 < order.length; i++)
      if (side * (order[i + 1].top - order[i].top) > SHORTER) {
        [order[i], order[i + 1]] = [order[i + 1], order[i]];
        swapped = true;
      }
  }
  return order;
}

/**
 * Every game must fit on the shelves, so this runs after every algorithm. Each unplaced game goes to:
 * 1. the first gap in the front row of a cube, in shelf order;
 * 2. else the back row of a cube, behind its deepest front box, where it does not show.
 */
export function placeLeftovers(
  layout: Layout,
  shelf: Shelf,
  games: Game[],
  rules: Rules,
): Layout {
  if (!layout.unplaced.length) return layout;
  const gameById = new Map(games.map((g) => [g.id, g]));
  const cubes = shelf.cubes;
  const placed = [...layout.placed];
  const unplaced: Layout["unplaced"] = [];
  for (const u of layout.unplaced) {
    const g = gameById.get(u.gameId)!;
    // A pinned game goes only in its cube.
    const mine = cubes.filter((c) => c.id === g.cube);
    const allowed = mine.length ? mine : cubes;
    let p: Placed | null = null;
    for (const cube of allowed) {
      if (placed.some((b) => b.cubeId === cube.id && b.z)) continue; // a deeper front box could hit the back row
      p = placeInCube(
        cube,
        frontRow(placed.filter((b) => b.cubeId === cube.id)),
        g,
        orientations(g.dims),
        rules,
      );
      if (p) break;
    }
    // A favourite must show on the front face: leave it unplaced rather than hide it in the back row.
    if (!p && !g.favourite) p = placeBehind(g, allowed, placed, rules);
    if (p) placed.push(p);
    else unplaced.push(u);
  }
  return { placed, unplaced };
}

/** Places a game in the back row of the cube with the most room behind its front row. Shallowest orientation first. */
export function placeBehind(
  g: Game,
  cubes: Cube[],
  placed: Placed[],
  rules: Rules,
): Placed | null {
  if (g.favourite) return null;
  const oris = [...orientations(g.dims)].sort((a, b) => a.d - b.d);
  const room = cubes
    .map((cube) => {
      const inCube = placed.filter((b) => b.cubeId === cube.id);
      const z = Math.max(0, ...frontRow(inCube).map((b) => b.d));
      return { cube, z, back: inCube.filter((b) => b.z) };
    })
    .sort((a, b) => a.z - b.z);
  for (const { cube, z, back } of room) {
    const p = placeInCube(backCube(cube, z), back, g, oris, rules);
    if (p) return { ...p, z };
  }
  return null;
}

/** Places games in the given order. Each game goes in the first cube with room (first fit). */
export function decode(
  order: Game[],
  oris: Map<string, readonly Orientation[]>,
  shelf: Shelf,
  rules: Rules,
): Layout {
  const cubes = fillOrder(shelf);
  const byCube = new Map(cubes.map((c) => [c.id, [] as Placed[]]));
  const layout: Layout = { placed: [], unplaced: [] };
  for (const game of order) {
    let placed: Placed | null = null;
    for (const cube of cubes) {
      placed = placeInCube(
        cube,
        byCube.get(cube.id)!,
        game,
        oris.get(game.id)!,
        rules,
      );
      if (placed) {
        byCube.get(cube.id)!.push(placed);
        layout.placed.push(placed);
        break;
      }
    }
    if (!placed)
      layout.unplaced.push({
        gameId: game.id,
        reason: unplacedReason(game, shelf, rules),
      });
  }
  return layout;
}

const largestFace = (g: Game) => orientations(g.dims)[0];

/** Largest front face first, each box turned to show its largest face where it fits. */
export const greedy: Pack = ({ games, shelf, rules }) => {
  const order = [...games].sort(
    (a, b) =>
      largestFace(b).w * largestFace(b).h - largestFace(a).w * largestFace(a).h,
  );
  return decode(
    order,
    new Map(games.map((g) => [g.id, orientations(g.dims)])),
    shelf,
    rules,
  );
};

/**
 * Fills one cube at a time. At each step it takes the lowest free spot and puts
 * the game and orientation there that covers the most front area.
 */
export const bestFit: Pack = ({ games, shelf, rules }) => {
  const left = new Set(games);
  const layout: Layout = { placed: [], unplaced: [] };
  for (const cube of fillOrder(shelf)) {
    const inCube: Placed[] = [];
    for (;;) {
      let best: Placed | null = null;
      let bestGame: Game | null = null;
      for (const game of left)
        for (const o of orientations(game.dims)) {
          if (!fitsEmptyCube(o, cube, rules)) continue;
          const p = firstPosition(cube, inCube, game, o, rules);
          if (
            p &&
            (!best ||
              p.y < best.y - 1e-6 ||
              (Math.abs(p.y - best.y) < 1e-6 && p.w * p.h > best.w * best.h))
          ) {
            best = p;
            bestGame = game;
          }
        }
      if (!best || !bestGame) break;
      inCube.push(best);
      layout.placed.push(best);
      left.delete(bestGame);
    }
  }
  for (const game of left)
    layout.unplaced.push({
      gameId: game.id,
      reason: unplacedReason(game, shelf, rules),
    });
  return layout;
};

/**
 * Simulated annealing over the order of the games and the preferred orientation of each.
 * Each candidate is decoded with first fit and scored with the shared score.
 */
export const annealing: Pack = ({
  games,
  shelf,
  rules,
  seed,
  iterations,
  tidy,
  weights,
  onProgress,
}) => {
  const rand = rng(seed);
  const all = new Map(games.map((g) => [g.id, orientations(g.dims)]));
  // Start from the greedy order.
  let order = [...games].sort(
    (a, b) =>
      largestFace(b).w * largestFace(b).h - largestFace(a).w * largestFace(a).h,
  );
  let pref = new Map(games.map((g) => [g.id, 0]));

  const orisFor = (p: Map<string, number>) =>
    new Map(
      games.map((g) => {
        const os = all.get(g.id)!;
        const k = p.get(g.id)!;
        return [g.id, [os[k], ...os.filter((_, i) => i !== k)]];
      }),
    );
  const evaluate = (o: Game[], p: Map<string, number>) => {
    const layout = decode(o, orisFor(p), shelf, rules);
    return { layout, value: score(layout, shelf, games, tidy, weights).value };
  };

  let current = evaluate(order, pref);
  let best = current;
  const t0 = 0.05,
    t1 = 0.0005;
  for (let i = 0; i < iterations; i++) {
    const temp = t0 * Math.pow(t1 / t0, i / iterations);
    const nextOrder = [...order];
    const nextPref = new Map(pref);
    const r = rand();
    const a = Math.floor(rand() * games.length);
    const b = Math.floor(rand() * games.length);
    if (r < 0.5) [nextOrder[a], nextOrder[b]] = [nextOrder[b], nextOrder[a]];
    else if (r < 0.85) {
      const g = nextOrder[a];
      nextPref.set(g.id, Math.floor(rand() * all.get(g.id)!.length));
    } else nextOrder.splice(b, 0, nextOrder.splice(a, 1)[0]);

    const next = evaluate(nextOrder, nextPref);
    const delta = next.value - current.value;
    if (delta >= 0 || rand() < Math.exp(delta / temp)) {
      order = nextOrder;
      pref = nextPref;
      current = next;
      if (current.value > best.value) best = current;
    }
    if (onProgress && i % 50 === 0) onProgress(i, best.layout);
  }
  return best.layout;
};

/**
 * Simulated annealing over the contents of each cube. Each cube keeps its own list of games.
 * A game that does not fit its cube goes to the last cube.
 */
export const annealCubes: Pack = (input) => {
  const { games, shelf, rules, seed, iterations, tidy, weights, onProgress } =
    input;
  const rand = rng(seed);
  const cubes = fillOrder(shelf);
  const overflowId = cubes[cubes.length - 1].id;
  const gameById = new Map(games.map((g) => [g.id, g]));
  const all = new Map(games.map((g) => [g.id, orientations(g.dims)]));
  const pick = <T>(xs: T[]) => xs[Math.floor(rand() * xs.length)];

  interface State {
    lists: Map<string, string[]>;
    pref: Map<string, number>;
  }

  // Start from the best fit layout.
  const start = bestFit(input);
  let state: State = {
    lists: new Map(
      cubes.map((c) => [
        c.id,
        start.placed.filter((p) => p.cubeId === c.id).map((p) => p.gameId),
      ]),
    ),
    pref: new Map(
      start.placed.map((p) => [
        p.gameId,
        all
          .get(p.gameId)!
          .findIndex((o) => o.w === p.w && o.h === p.h && o.d === p.d),
      ]),
    ),
  };
  for (const u of start.unplaced) state.lists.get(overflowId)!.push(u.gameId);

  const decodeState = (s: State): Layout => {
    const layout: Layout = { placed: [], unplaced: [] };
    const spill: string[] = [];
    for (const cube of cubes) {
      const ids =
        cube.id === overflowId
          ? [...s.lists.get(cube.id)!, ...spill]
          : s.lists.get(cube.id)!;
      const inCube: Placed[] = [];
      for (const id of ids) {
        const os = all.get(id)!;
        const k = Math.max(0, s.pref.get(id) ?? 0);
        const p = placeInCube(
          cube,
          inCube,
          gameById.get(id)!,
          [os[k], ...os.filter((_, i) => i !== k)],
          rules,
        );
        if (p) {
          inCube.push(p);
          layout.placed.push(p);
        } else if (cube.id !== overflowId) spill.push(id);
        else
          layout.unplaced.push({
            gameId: id,
            reason: unplacedReason(gameById.get(id)!, shelf, rules),
          });
      }
    }
    return layout;
  };

  const neighbor = (s: State): State => {
    const lists = new Map([...s.lists].map(([k, v]) => [k, [...v]]));
    const pref = new Map(s.pref);
    const full = [...lists.keys()].filter((k) => lists.get(k)!.length > 0);
    const from = lists.get(pick(full))!;
    const i = Math.floor(rand() * from.length);
    const r = rand();
    if (r < 0.35) {
      // Move a game to another cube.
      const to = lists.get(pick(cubes).id)!;
      to.splice(Math.floor(rand() * (to.length + 1)), 0, from.splice(i, 1)[0]);
    } else if (r < 0.6) {
      // Swap two games between cubes.
      const other = lists.get(pick(full))!;
      const j = Math.floor(rand() * other.length);
      [from[i], other[j]] = [other[j], from[i]];
    } else if (r < 0.8) {
      // Reorder a cube.
      from.splice(Math.floor(rand() * from.length), 0, from.splice(i, 1)[0]);
    } else {
      // Turn a box.
      pref.set(from[i], Math.floor(rand() * all.get(from[i])!.length));
    }
    return { lists, pref };
  };

  const evaluate = (s: State) => {
    const layout = decodeState(s);
    return {
      state: s,
      layout,
      value: score(layout, shelf, games, tidy, weights).value,
    };
  };
  let current = evaluate(state);
  let best = current;
  const t0 = 0.05,
    t1 = 0.0005;
  for (let i = 0; i < iterations; i++) {
    const temp = t0 * Math.pow(t1 / t0, i / iterations);
    const next = evaluate(neighbor(current.state));
    const delta = next.value - current.value;
    if (delta >= 0 || rand() < Math.exp(delta / temp)) {
      current = next;
      if (current.value > best.value) best = current;
    }
    if (onProgress && i % 50 === 0) onProgress(i, best.layout);
  }
  return best.layout;
};

/** Edges this close count as touching: plans round places to 1 mm, and photos are rough. */
const SNAP = 0.2;
/**
 * The rules that a real shelf cannot break. The others (support, weight, standing on standing boxes) are what the
 * planner prefers: real shelves break them, and a photo is the truth.
 */
const PHYSICAL = [
  "outside the cube",
  "too deep",
  "overlaps another box",
  "floats",
];
const fits = (box: Placed, others: Placed[], cube: Cube, rules: Rules) => {
  const r = checkBox(box, others, cube, rules);
  return !r || !PHYSICAL.includes(r);
};

/**
 * A layout that a plan describes (exact places, or piles from a photo), made valid with as few changes as it can.
 * Boxes go from the bottom up. Each box keeps its place when it fits there (PHYSICAL rules only). Else, in its own cube: the same spot
 * turned another way, then moved left until it is inside the cube, then the lowest free spot. Else any free spot
 * on the shelves (placeLeftovers). Games without a place go in the first free spot too.
 */
export function fitPlan(
  given: Placed[],
  shelf: Shelf,
  games: Game[],
  rules: Rules,
): Layout {
  const gameById = new Map(games.map((g) => [g.id, g]));
  const cubeById = new Map(shelf.cubes.map((c) => [c.id, c]));
  const placed: Placed[] = [];
  const unplaced: Layout["unplaced"] = [];
  const order = given
    .filter((p) => gameById.has(p.gameId))
    .sort((a, b) => (a.z ? 1 : 0) - (b.z ? 1 : 0) || a.y - b.y || a.x - b.x);
  for (const p of order) {
    const g = gameById.get(p.gameId)!,
      cube = cubeById.get(p.cubeId);
    const inCube = placed.filter((b) => b.cubeId === p.cubeId);
    let q: Placed | null = null;
    if (cube && p.z) {
      // Back row: only where the plan says, behind the deepest front box. Else it goes in a free spot below.
      const depth = Math.max(0, ...frontRow(inCube).map((b) => b.d));
      const box = { ...p, z: Math.max(p.z, depth), noStackOn: g.noStackOn };
      if (
        box.z - depth < SNAP &&
        fits(
          box,
          inCube.filter((b) => b.z),
          backCube(cube, depth),
          rules,
        )
      )
        q = box;
    } else if (cube) {
      const front = frontRow(inCube);
      const snap = (b: Placed): Placed => {
        let { x, y } = b;
        for (const o of front) {
          const beside = o.y < y + b.h - SNAP && y < o.y + o.h - SNAP;
          // Only a small overlap moves the box: a real gap stays.
          if (beside && o.x + o.w > x && o.x + o.w - x < SNAP) x = o.x + o.w;
          else if (beside && x + b.w > o.x && x + b.w - o.x < SNAP)
            x = o.x - b.w;
        }
        for (const o of front)
          if (Math.abs(o.y + o.h - y) < SNAP && o.x < x + b.w && x < o.x + o.w)
            y = o.y + o.h;
        if (Math.abs(x + b.w - cube.w) < SNAP) x = cube.w - b.w;
        if (y < SNAP) y = 0;
        return { ...b, x: Math.max(0, x), y };
      };
      const turns = [
        { w: p.w, h: p.h, d: p.d },
        ...orientations(g.dims).filter(
          (o) =>
            Math.abs(o.w - p.w) + Math.abs(o.h - p.h) + Math.abs(o.d - p.d) >
            SNAP,
        ),
      ];
      const tries = [
        ...turns.map((o) => snap({ ...p, ...o, noStackOn: g.noStackOn })),
        ...turns.map((o) =>
          snap({
            ...p,
            ...o,
            x: Math.max(0, Math.min(p.x, cube.w - o.w)),
            noStackOn: g.noStackOn,
          }),
        ),
      ];
      q =
        tries.find((b) => fits(b, front, cube, rules)) ??
        placeInCube(cube, front, g, turns, rules);
    }
    if (q) placed.push(q);
    else unplaced.push({ gameId: g.id, reason: "no room left" });
  }
  const has = new Set(placed.map((p) => p.gameId));
  for (const g of games)
    if (!has.has(g.id) && !unplaced.some((u) => u.gameId === g.id))
      unplaced.push({ gameId: g.id, reason: "no room left" });
  return placeLeftovers({ placed, unplaced }, shelf, games, rules);
}
