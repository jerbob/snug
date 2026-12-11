import {
  fillOrder,
  placeInCube,
  placeLeftovers,
  rng,
  shortOutside,
} from "./pack";
import {
  checkBox,
  fitsEmptyCube,
  orientations,
  rankLayout,
  score,
} from "./rules";
import type {
  Cube,
  Game,
  Layout,
  Orientation,
  Pack,
  Placed,
  Rules,
  Shelf,
} from "./types";

/**
 * A column in a cube is a pile of layers from the floor up, aligned to the left.
 * A layer is one or more boxes side by side:
 * - flat: boxes lying flat
 * - upright: boxes standing, spine out or lid out, tallest first
 */
interface Layer {
  kind: "flat" | "upright";
  ids: string[];
}
interface Column {
  layers: Layer[];
}

/** Flat: the thinnest side is the height. Upright: any other orientation (spine out or lid out). */
function orientationsFor(kind: Layer["kind"], game: Game): Orientation[] {
  const os = orientations(game.dims);
  const thin = Math.min(...game.dims);
  return os.filter((o) => (kind === "flat") === Math.abs(o.h - thin) < 1e-9);
}

/** Builds one cube from its columns. Games that do not fit are returned as spill. */
function buildCube(
  cube: Cube,
  columns: Column[],
  gameById: Map<string, Game>,
  pref: Map<string, number>,
  rules: Rules,
): { placed: Placed[]; spill: string[] } {
  const spill: string[] = [];
  const orient = (kind: Layer["kind"], id: string) => {
    const os = orientationsFor(kind, gameById.get(id)!).filter((o) =>
      fitsEmptyCube(o, cube, rules),
    );
    return os.length ? os[(pref.get(id) ?? 0) % os.length] : null;
  };

  // Lay out each column on its own, at x = 0.
  const built = columns.map((col) => {
    const boxes: Placed[] = [];
    // The widest layer goes at the bottom, so no layer sticks out over a gap. Depth breaks ties.
    const rowWidth = (items: { o: Orientation | null }[]) =>
      items.reduce((s, it) => s + it.o!.w, 0);
    const area = (items: { o: Orientation | null }[]) =>
      items.reduce((s, it) => s + it.o!.w * it.o!.d, 0);
    const layers = col.layers
      .map((layer) => ({
        layer,
        items: layer.ids
          .map((id) => ({ id, o: orient(layer.kind, id) }))
          .filter((it) => it.o || !spill.push(it.id))
          .sort((a, b) => b.o!.h - a.o!.h),
      }))
      .sort(
        (a, b) =>
          rowWidth(b.items) - rowWidth(a.items) ||
          area(b.items) - area(a.items),
      );
    let y = 0;
    for (const { items } of layers) {
      let x = 0;
      let top = y;
      for (const { id, o } of items) {
        const box: Placed = {
          gameId: id,
          cubeId: cube.id,
          x,
          y,
          ...o!,
          noStackOn: gameById.get(id)!.noStackOn,
        };
        if (
          y + o!.h <= cube.h + 1e-6 &&
          x + o!.w <= cube.w + 1e-6 &&
          !checkBox(box, [...boxes, box], cube, rules)
        ) {
          boxes.push(box);
          x += o!.w;
          top = Math.max(top, y + o!.h);
        } else spill.push(id);
      }
      y = top;
    }
    const width = Math.max(0, ...boxes.map((b) => b.x + b.w));
    const height = Math.max(0, ...boxes.map((b) => b.y + b.h));
    return { boxes, width, height };
  });

  // Tallest column on the left, so the tops step down in one direction.
  built.sort((a, b) => b.height - a.height);
  const placed: Placed[] = [];
  let x = 0;
  for (const col of built) {
    if (x + col.width > cube.w + 1e-6) {
      spill.push(...col.boxes.map((b) => b.gameId));
      continue;
    }
    placed.push(...col.boxes.map((b) => ({ ...b, x: b.x + x })));
    x += col.width;
  }
  return { placed, spill };
}

/**
 * A good start for the search. Fills each cube from left to right with the denser of two columns:
 * a row of standing boxes of nearly the same height, or a pile of flat boxes that narrows upward.
 * Games that do not fit go into the last cube. The search moves them from there.
 */
function constructiveStart(
  main: Cube[],
  games: Game[],
  rules: Rules,
  pin: (g: Game) => string | undefined,
) {
  const cubes = new Map(main.map((c) => [c.id, [] as Column[]]));
  const pref = new Map<string, number>();
  const all = new Set(games);
  const options = (cube: Cube, kind: Layer["kind"], g: Game) =>
    orientationsFor(kind, g).filter((o) => fitsEmptyCube(o, cube, rules));
  const choose = (cube: Cube, kind: Layer["kind"], g: Game, o: Orientation) =>
    pref.set(
      g.id,
      options(cube, kind, g).findIndex(
        (p) => p.w === o.w && p.h === o.h && p.d === o.d,
      ),
    );

  for (const cube of main) {
    // A pinned game goes only in its cube. Its cube takes it first.
    const here = (g: Game) => !pin(g) || pin(g) === cube.id;
    const mine = [...all].filter((g) => pin(g) === cube.id);
    let left = new Set([...mine, ...[...all].filter((g) => !pin(g))]);
    let x = 0;
    for (;;) {
      left = new Set([...left].filter((g) => all.has(g) && here(g)));
      const room = cube.w - x;
      // Standing row: the tallest box that fits, then boxes at most 2 cm shorter.
      const row: { g: Game; o: Orientation }[] = [];
      for (const g of left) {
        const o = options(cube, "upright", g)
          .filter((o) => o.w <= room)
          .sort((a, b) => b.h - a.h)[0];
        if (o && (!row[0] || o.h > row[0].o.h)) row[0] = { g, o };
      }
      if (row[0]) {
        let w = row[0].o.w;
        const rest = [...left]
          .filter((g) => g !== row[0].g)
          .map((g) => ({
            g,
            o: options(cube, "upright", g)
              .filter((o) => o.h <= row[0].o.h && o.h >= row[0].o.h - 2)
              .sort((a, b) => b.h - a.h)[0],
          }))
          .filter((it) => it.o)
          .sort((a, b) => b.o!.h - a.o!.h);
        for (const it of rest)
          if (w + it.o!.w <= room) {
            row.push({ g: it.g, o: it.o! });
            w += it.o!.w;
          }
      }
      // Flat pile: the widest box that fits, then narrower boxes on top while the height allows.
      const pile: { g: Game; o: Orientation }[] = [];
      const flats = [...left]
        .map((g) => ({
          g,
          o: options(cube, "flat", g)
            .filter((o) => o.w <= room)
            .sort((a, b) => b.w - a.w)[0],
        }))
        .filter((it) => it.o)
        .sort((a, b) => b.o!.w - a.o!.w);
      let h = 0;
      for (const it of flats)
        if (
          h + it.o!.h <= cube.h &&
          (!pile.length || it.o!.w <= pile[pile.length - 1].o.w)
        ) {
          pile.push({ g: it.g, o: it.o! });
          h += it.o!.h;
        }

      const density = (items: { o: Orientation }[]) =>
        items.length
          ? items.reduce((s, it) => s + it.o.w * it.o.h, 0) /
            (Math.max(...items.map((it) => it.o.w)) * cube.h)
          : 0;
      const rowDensity = row.length
        ? row.reduce((s, it) => s + it.o.w * it.o.h, 0) /
          (row.reduce((s, it) => s + it.o.w, 0) * cube.h)
        : 0;
      if (!row.length && !pile.length) break;
      if (rowDensity >= density(pile)) {
        cubes.get(cube.id)!.push({
          layers: [{ kind: "upright", ids: row.map((it) => it.g.id) }],
        });
        for (const it of row) {
          choose(cube, "upright", it.g, it.o);
          all.delete(it.g);
        }
        x += row.reduce((s, it) => s + it.o.w, 0);
      } else {
        cubes.get(cube.id)!.push({
          layers: pile.map((it) => ({
            kind: "flat" as const,
            ids: [it.g.id],
          })),
        });
        for (const it of pile) {
          choose(cube, "flat", it.g, it.o);
          all.delete(it.g);
        }
        x += pile[0].o.w;
      }
    }
  }
  for (const g of all)
    cubes
      .get(pin(g) ?? main[main.length - 1].id)!
      .push({ layers: [{ kind: "flat", ids: [g.id] }] });
  return { cubes, pref };
}

/**
 * A start for grouping mode: each game with a `group` goes to a cube with the other games of that group, whole
 * groups at a time, balanced by game count. Games without a group fill the remaining space. The search can still
 * move any game: this only gives it a grouped layout to start from.
 */
function groupAssignment(
  games: Game[],
  cubes: Cube[],
  pin: (g: Game) => string | undefined,
): Map<string, string> {
  const groups = new Map<string, Game[]>();
  const loose: Game[] = [];
  for (const g of games) {
    if (!g.group) loose.push(g);
    else groups.set(g.group, [...(groups.get(g.group) ?? []), g]);
  }
  const cap = Math.max(1, Math.ceil(games.length / cubes.length));
  const count = new Map(cubes.map((c) => [c.id, 0]));
  const where = new Map<string, string>();
  const put = (g: Game, cube: Cube) => {
    where.set(g.id, cube.id);
    count.set(cube.id, count.get(cube.id)! + 1);
  };
  for (const [, group] of [...groups].sort(
    (a, b) => b[1].length - a[1].length,
  )) {
    const pinned = group.map(pin).filter((id): id is string => !!id);
    const target =
      cubes.find((c) => pinned.includes(c.id)) ??
      cubes.find((c) => count.get(c.id)! + group.length <= cap) ??
      cubes.reduce((a, b) => (count.get(a.id)! <= count.get(b.id)! ? a : b));
    for (const g of group) put(g, target);
  }
  for (const g of loose) {
    const target =
      cubes.find((c) => c.id === pin(g)) ??
      cubes.reduce((a, b) => (count.get(a.id)! <= count.get(b.id)! ? a : b));
    put(g, target);
  }
  // A pin in the Games window always wins, even when it splits a group.
  for (const g of games) {
    const p = pin(g);
    if (p) where.set(g.id, p);
  }
  return where;
}

const gameVolume = (g: Game) => g.dims[0] * g.dims[1] * g.dims[2];

/**
 * Packs games into one cube, trying several orders, for the grouping swaps after the search. The orders do not
 * depend on the input order, so the same set of games always gets the same answer. Returns null when no order fits.
 */
function packGames(cube: Cube, games: Game[], rules: Rules): Placed[] | null {
  const by = (cmp: (a: Game, b: Game) => number) =>
    [...games].sort((a, b) => cmp(a, b) || a.id.localeCompare(b.id));
  const maxSide = (g: Game) => Math.max(...g.dims);
  const orders = [
    by((a, b) => gameVolume(b) - gameVolume(a)),
    by((a, b) => gameVolume(a) - gameVolume(b)),
    by((a, b) => maxSide(b) - maxSide(a)),
    by((a, b) => maxSide(a) - maxSide(b)),
    by((a, b) => b.dims[1] - a.dims[1]),
    by((a, b) => a.id.localeCompare(b.id)),
  ];
  const flatFirst = (g: Game) =>
    [...orientations(g.dims)].sort((a, b) => a.h - b.h);
  const tallFirst = (g: Game) =>
    [...orientations(g.dims)].sort((a, b) => b.h - a.h);
  const smallFace = (g: Game) =>
    [...orientations(g.dims)].sort((a, b) => a.w * a.h - b.w * b.h);
  for (const order of orders)
    for (const oris of [
      (g: Game) => orientations(g.dims),
      flatFirst,
      tallFirst,
      smallFace,
    ]) {
      const placed: Placed[] = [];
      for (const g of order) {
        const at = placeInCube(cube, placed, g, oris(g), rules);
        if (!at) break;
        placed.push(at);
      }
      if (placed.length === games.length) return placed;
    }
  return null;
}

/**
 * A layout built group by group, largest first: each whole group goes into one cube when it fits. This gives the
 * search a candidate that keeps every group together. Returns null when the pinned games cannot share their cube.
 */
function groupedLayout(
  shelf: Shelf,
  games: Game[],
  rules: Rules,
  pin: (g: Game) => string | undefined,
  variant: number,
): Layout | null {
  const groups = new Map<string, Game[]>();
  const loose: Game[] = [];
  for (const g of games) {
    if (g.group) groups.set(g.group, [...(groups.get(g.group) ?? []), g]);
    else loose.push(g);
  }
  const assigned = new Map<string, Game[]>(shelf.cubes.map((c) => [c.id, []]));
  const placements = new Map<string, Placed[]>(
    shelf.cubes.map((c) => [c.id, []]),
  );
  const unplaced: Layout["unplaced"] = [];
  // Pinned games stay in their cube. Their cube must pack first.
  for (const g of games) {
    const p = pin(g);
    if (p) assigned.get(p)!.push(g);
  }
  for (const cube of shelf.cubes) {
    const pinned = assigned.get(cube.id)!;
    if (!pinned.length) continue;
    const packed = packGames(cube, pinned, rules);
    if (!packed) return null;
    placements.set(cube.id, packed);
  }
  const used = (id: string) =>
    assigned.get(id)!.reduce((sum, g) => sum + gameVolume(g), 0);
  const capacity = (cube: Cube) => cube.w * cube.h * cube.d;
  const tryAssign = (extra: Game[], preferred: string[] = []) => {
    const cubes = [...shelf.cubes].sort((a, b) => {
      const pa = preferred.includes(a.id) ? 0 : 1;
      const pb = preferred.includes(b.id) ? 0 : 1;
      if (pa !== pb) return pa - pb;
      const free = capacity(a) - used(a.id) - (capacity(b) - used(b.id));
      return variant & 2 ? free : -free;
    });
    for (const cube of cubes) {
      const packed = packGames(
        cube,
        [...assigned.get(cube.id)!, ...extra],
        rules,
      );
      if (!packed) continue;
      assigned.set(cube.id, [...assigned.get(cube.id)!, ...extra]);
      placements.set(cube.id, packed);
      return true;
    }
    return false;
  };
  const byVolume = (a: Game, b: Game) => gameVolume(b) - gameVolume(a);
  const large = [...groups].sort((a, b) =>
    variant & 1
      ? b[1].length - a[1].length
      : b[1].reduce((sum, g) => sum + gameVolume(g), 0) -
        a[1].reduce((sum, g) => sum + gameVolume(g), 0),
  );
  for (const [, group] of large) {
    const movable = group.filter((g) => !pin(g)).sort(byVolume);
    if (!movable.length) continue;
    const preferred = group
      .map((g) => pin(g))
      .filter((id): id is string => !!id);
    if (tryAssign(movable, preferred)) continue;
    // Too big for one cube: fill the cubes that already have this group first.
    for (const g of movable) {
      const withGroup = shelf.cubes
        .filter((c) => assigned.get(c.id)!.some((x) => x.group === g.group))
        .map((c) => c.id);
      if (!tryAssign([g], [...preferred, ...withGroup]))
        unplaced.push({ gameId: g.id, reason: "no room left" });
    }
  }
  for (const g of loose.sort(byVolume)) {
    if (pin(g)) continue;
    if (!tryAssign([g]))
      unplaced.push({ gameId: g.id, reason: "no room left" });
  }
  const out: Layout = {
    placed: [...placements.values()].flat(),
    unplaced,
  };
  return shortOutside(
    placeLeftovers(out, shelf, games, rules),
    shelf,
    rules,
    games,
  );
}

/**
 * After the search, makes the grouping promise stronger: it tries to put every game of a group in one cube by
 * swapping the games that are in the way into other cubes. A swap happens only when every cube still packs, so
 * no game leaves the shelf. Groups that cannot fit stay as they are.
 */
function polishGroups(
  layout: Layout,
  shelf: Shelf,
  games: Game[],
  rules: Rules,
): Layout {
  if (layout.unplaced.length) return layout;
  const byId = new Map(games.map((g) => [g.id, g]));
  const cubeGames = new Map<string, Game[]>();
  let placements = new Map<string, Placed[]>();
  for (const cube of shelf.cubes) {
    cubeGames.set(cube.id, []);
    placements.set(cube.id, []);
  }
  for (const p of layout.placed) {
    cubeGames.get(p.cubeId)!.push(byId.get(p.gameId)!);
    placements.get(p.cubeId)!.push(p);
  }
  const groups = new Map<string, Game[]>();
  for (const g of games)
    if (g.group) groups.set(g.group, [...(groups.get(g.group) ?? []), g]);
  // Groups already put together stay together: later swaps cannot use their games as filler.
  const settled = new Set<string>();
  const split = (group: Game[]) => {
    const ids = new Set(group.map((g) => g.id));
    return shelf.cubes.filter((c) =>
      cubeGames.get(c.id)!.some((g) => ids.has(g.id)),
    ).length;
  };
  const order = [...groups].sort(
    (a, b) => split(b[1]) - split(a[1]) || b[1].length - a[1].length,
  );
  for (const [, group] of order) {
    const ids = new Set(group.map((g) => g.id));
    for (let pass = 0; pass < 4; pass++) {
      const withGroup = shelf.cubes.filter((c) =>
        cubeGames.get(c.id)!.some((g) => ids.has(g.id)),
      );
      if (withGroup.length < 2) break;
      const targets = [...shelf.cubes].sort(
        (a, b) =>
          cubeGames.get(b.id)!.filter((g) => ids.has(g.id)).length -
          cubeGames.get(a.id)!.filter((g) => ids.has(g.id)).length,
      );
      let done = false;
      for (const target of targets) {
        const moving = group.filter(
          (g) => !cubeGames.get(target.id)!.includes(g),
        );
        if (!moving.length) continue;
        const targetGames = cubeGames.get(target.id)!;
        const targetOthers = targetGames.filter(
          (g) => !ids.has(g.id) && !settled.has(g.id),
        );
        const kMax = Math.min(targetOthers.length, 4);
        for (let k = 0; k <= kMax && !done; k++) {
          const combos = (items: Game[], n: number): Game[][] =>
            n === 0
              ? [[]]
              : items.flatMap((g, i) =>
                  combos(items.slice(i + 1), n - 1).map((rest) => [g, ...rest]),
                );
          for (const evicted of combos(targetOthers, k)) {
            const evictIds = new Set(evicted.map((g) => g.id));
            const nextTarget = [
              ...targetGames.filter(
                (g) => !ids.has(g.id) && !evictIds.has(g.id),
              ),
              ...targetGames.filter((g) => ids.has(g.id)),
              ...moving,
            ];
            const pt = packGames(target, nextTarget, rules);
            if (!pt) continue;
            const nextCubeGames = new Map(
              [...cubeGames].map(([id, gs]) => [
                id,
                gs.filter((g) => !ids.has(g.id)),
              ]),
            );
            const nextPlacements = new Map(
              [...placements].map(([id, ps]) => [
                id,
                ps.filter((p) => !ids.has(p.gameId)),
              ]),
            );
            nextCubeGames.set(target.id, nextTarget);
            nextPlacements.set(target.id, pt);
            let ok = true;
            for (const g of evicted) {
              let placed = false;
              for (const dest of shelf.cubes) {
                if (dest.id === target.id) continue;
                const gs = [...nextCubeGames.get(dest.id)!, g];
                const p = packGames(dest, gs, rules);
                if (!p) continue;
                nextCubeGames.set(dest.id, gs);
                nextPlacements.set(dest.id, p);
                placed = true;
                break;
              }
              if (!placed) {
                ok = false;
                break;
              }
            }
            if (!ok) continue;
            cubeGames.clear();
            placements = new Map(nextPlacements);
            for (const [id, gs] of nextCubeGames) cubeGames.set(id, gs);
            for (const g of group) settled.add(g.id);
            done = true;
            break;
          }
        }
        if (done) break;
      }
      if (!done) break;
    }
  }
  const out: Layout = {
    placed: [...placements.values()].flat(),
    unplaced: [],
  };
  // Never lose a game to a bug in the swap: the same games must come out as went in.
  const before = new Set(layout.placed.map((p) => p.gameId));
  if (
    out.placed.length !== before.size ||
    out.placed.some((p) => !before.has(p.gameId))
  )
    return layout;
  return shortOutside(out, shelf, rules, games);
}

// The help window (src/ui/Help.tsx) explains this in plain English. When this changes, update it in the same commit.
/** Annealing over columns of layers. Each layer is flat boxes or standing boxes side by side. */
export const stacks: Pack = ({
  games,
  shelf,
  rules,
  seed,
  iterations,
  tidy,
  weights,
  groupGenres = false,
  onProgress,
}) => {
  const rand = rng(seed);
  const pickOne = <T>(xs: T[]) => xs[Math.floor(rand() * xs.length)];
  const gameById = new Map(games.map((g) => [g.id, g]));
  const cubes = fillOrder(shelf);
  const main = cubes;

  interface State {
    cubes: Map<string, Column[]>;
    pref: Map<string, number>;
  }

  const kind = (): Layer["kind"] => (rand() < 0.5 ? "flat" : "upright");
  const allGroups = [
    ...new Set(
      games.map((g) => g.group).filter((g): g is string => g !== undefined),
    ),
  ];
  /**
   * Grouping move: take every game of one group out of one cube, into a cube that has most of that group.
   * One such move removes a cube from the group, where single-game moves need several steps.
   */
  const gatherGroup = (next: State): boolean => {
    if (!allGroups.length) return false;
    const group = pickOne(allGroups);
    const has = (cols: Column[]) =>
      cols.some((c) =>
        c.layers.some((l) =>
          l.ids.some((id) => gameById.get(id)?.group === group),
        ),
      );
    const withGroup = [...next.cubes]
      .filter(([, cols]) => has(cols))
      .map(([id]) => id);
    if (withGroup.length < 2) return false;
    const count = (id: string) =>
      next.cubes
        .get(id)!
        .flatMap((c) => c.layers)
        .flatMap((l) => l.ids)
        .filter((id) => gameById.get(id)?.group === group).length;
    const byCount = withGroup
      .map((id) => ({ id, n: count(id) }))
      .sort((a, b) => b.n - a.n);
    // The smallest part moves into the biggest: that empties a cube of this group with the fewest games.
    const target = byCount[0].id;
    const source = byCount[byCount.length - 1].id;
    const moving: string[] = [];
    for (const col of next.cubes.get(source)!) {
      for (const layer of col.layers) {
        const keep: string[] = [];
        for (const id of layer.ids)
          (gameById.get(id)?.group === group ? moving : keep).push(id);
        layer.ids = keep;
      }
    }
    if (!moving.length) return false;
    next.cubes
      .get(target)!
      .push({ layers: moving.map((id) => ({ kind: kind(), ids: [id] })) });
    return true;
  };
  // Pins to cubes that the shelves have. A move that takes a pinned game out of its cube is not tried.
  const ids = new Set(main.map((c) => c.id));
  const pin = (g: Game) => (g.cube && ids.has(g.cube) ? g.cube : undefined);
  const pins = games.filter((g) => pin(g));
  const assigned = groupGenres ? groupAssignment(games, main, pin) : undefined;
  // A grouped layout with every game placed and every group in one cube cannot be beaten, so skip the search.
  // Four packings try different group and cube orders. They take a fraction of a second, and the best one wins.
  let quick: Layout | null = null;
  let quickRank = -Infinity;
  if (groupGenres)
    for (const variant of [0, 1, 2, 3]) {
      const candidate = groupedLayout(shelf, games, rules, pin, variant);
      if (!candidate) continue;
      const value = score(candidate, shelf, games, tidy, weights).value;
      const rank = rankLayout(candidate, value, true, games);
      if (rank > quickRank) {
        quick = candidate;
        quickRank = rank;
      }
    }
  if (quick && quickRank === score(quick, shelf, games, tidy, weights).value)
    return quick;
  const start = constructiveStart(
    main,
    games,
    rules,
    assigned ? (g) => assigned.get(g.id) : pin,
  );

  const decode = (s: State): Layout => {
    const layout: Layout = { placed: [], unplaced: [] };
    const spill: string[] = [];
    for (const cube of main) {
      const r = buildCube(cube, s.cubes.get(cube.id)!, gameById, s.pref, rules);
      layout.placed.push(...r.placed);
      spill.push(...r.spill);
    }
    for (const id of spill)
      layout.unplaced.push({ gameId: id, reason: "no room left" });
    // Anything still left goes into gaps in the main cubes: every game must fit.
    // Shorter piles to the outer side here too, so that the search scores the layout as it will look.
    return shortOutside(
      placeLeftovers(layout, shelf, games, rules),
      shelf,
      rules,
      games,
    );
  };

  const neighbor = (s: State): State => {
    const next: State = {
      cubes: new Map(
        [...s.cubes].map(([k, cols]) => [
          k,
          cols.map((c) => ({
            layers: c.layers.map((l) => ({ kind: l.kind, ids: [...l.ids] })),
          })),
        ]),
      ),
      pref: new Map(s.pref),
    };
    const allCols = [...next.cubes.values()].flat();
    const allLayers = allCols.flatMap((c) => c.layers);
    const layer = pickOne(allLayers);
    const i = Math.floor(rand() * layer.ids.length);
    const r = rand();
    if (groupGenres && r < 0.2 && gatherGroup(next)) {
      // The whole genre moved: no single-game move this step.
    } else if (r < 0.3) {
      // Move a game into another layer, a new layer, or a new column.
      const id = layer.ids.splice(i, 1)[0];
      const target = next.cubes.get(
        pin(gameById.get(id)!) ?? pickOne(main).id,
      )!;
      const q = rand();
      if (target.length && q < 0.5)
        pickOne(target.flatMap((c) => c.layers)).ids.push(id);
      else if (target.length && q < 0.8)
        pickOne(target).layers.push({ kind: kind(), ids: [id] });
      else target.push({ layers: [{ kind: kind(), ids: [id] }] });
    } else if (r < 0.5) {
      // Swap two games.
      const other = pickOne(allLayers);
      const j = Math.floor(rand() * other.ids.length);
      [layer.ids[i], other.ids[j]] = [other.ids[j], layer.ids[i]];
    } else if (r < 0.6) {
      // Lay a layer flat, or stand it up.
      layer.kind = layer.kind === "flat" ? "upright" : "flat";
    } else if (r < 0.75) {
      // Turn a box.
      next.pref.set(layer.ids[i], Math.floor(rand() * 4));
    } else if (r < 0.9) {
      // Move a whole layer to another column.
      const from = allCols.find((c) => c.layers.includes(layer))!;
      from.layers.splice(from.layers.indexOf(layer), 1);
      const target = next.cubes.get(pickOne(main).id)!;
      if (target.length && rand() < 0.7) pickOne(target).layers.push(layer);
      else target.push({ layers: [layer] });
    } else {
      // Move a whole column to another cube.
      const col = allCols.find((c) => c.layers.includes(layer))!;
      const from = [...next.cubes.values()].find((cols) => cols.includes(col))!;
      from.splice(from.indexOf(col), 1);
      next.cubes.get(pickOne(main).id)!.push(col);
    }
    for (const [k, cols] of next.cubes)
      next.cubes.set(
        k,
        cols
          .map((c) => ({ layers: c.layers.filter((l) => l.ids.length) }))
          .filter((c) => c.layers.length),
      );
    if (pins.length) {
      const cubeOf = new Map(
        [...next.cubes].flatMap(([k, cols]) =>
          cols.flatMap((c) =>
            c.layers.flatMap((l) => l.ids.map((id) => [id, k] as const)),
          ),
        ),
      );
      if (pins.some((g) => cubeOf.get(g.id) !== g.cube)) return s;
    }
    return next;
  };

  const evaluate = (s: State) => {
    const layout = decode(s);
    const value = score(layout, shelf, games, tidy, weights).value;
    return {
      state: s,
      layout,
      value: rankLayout(layout, value, groupGenres, games),
    };
  };
  let current = evaluate(start);
  let best = current;
  // A low start temperature keeps the good start. 0.05 threw it away (74% average fill, against 81% here).
  const t0 = 0.003,
    t1 = 0.0002;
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
  if (!groupGenres) return best.layout;
  const rank = (layout: Layout) =>
    rankLayout(
      layout,
      score(layout, shelf, games, tidy, weights).value,
      true,
      games,
    );
  let chosen = best.layout;
  let chosenRank = best.value;
  for (const candidate of [
    polishGroups(best.layout, shelf, games, rules),
    quick,
  ]) {
    if (!candidate) continue;
    const value = rank(candidate);
    if (value > chosenRank) {
      chosen = candidate;
      chosenRank = value;
    }
  }
  return chosen;
};
