import type {
  Cube,
  Dims,
  Game,
  Layout,
  Orientation,
  Placed,
  Rules,
  Shelf,
} from "./types";

const EPS = 1e-6;

const orientationCache = new Map<string, readonly Orientation[]>();

/** The different orientations of a box, largest front face first. Cached: the search asks for them on every step. */
export function orientations(dims: Dims): readonly Orientation[] {
  const key = dims.join();
  let os = orientationCache.get(key);
  if (!os) orientationCache.set(key, (os = allOrientations(dims)));
  return os;
}

function allOrientations([a, b, c]: Dims): Orientation[] {
  const all: Dims[] = [
    [a, b, c],
    [a, c, b],
    [b, a, c],
    [b, c, a],
    [c, a, b],
    [c, b, a],
  ];
  const seen = new Set<string>();
  return all
    .filter((o) => !seen.has(o.join()) && !!seen.add(o.join()))
    .map(([w, h, d]) => ({ w, h, d }))
    .sort((p, q) => q.w * q.h - p.w * p.h);
}

export const fitsEmptyCube = (o: Orientation, cube: Cube, rules: Rules) =>
  o.w <= cube.w + EPS &&
  o.h <= cube.h + EPS &&
  o.d <= cube.d + rules.maxBackOverhang + EPS;

const overlapX = (a: Placed, b: Placed) =>
  a.x < b.x + b.w - EPS && b.x < a.x + a.w - EPS;
const overlaps = (a: Placed, b: Placed) =>
  overlapX(a, b) && a.y < b.y + b.h - EPS && b.y < a.y + a.h - EPS;

/** The boxes whose top faces carry `box`. */
export function supporters(
  box: Placed,
  others: Placed[],
  rules: Rules,
): Placed[] {
  return others.filter(
    (o) =>
      o !== box &&
      Math.abs(o.y + o.h - box.y) <= rules.heightTol &&
      overlapX(o, box),
  );
}

/** How far back the support reaches at position x. All boxes start at the front (z = 0). */
const supportDepthAt = (x: number, sups: Placed[]) =>
  Math.max(
    0,
    ...sups
      .filter((s) => s.x - EPS <= x && x <= s.x + s.w + EPS)
      .map((s) => s.d),
  );

/** Share of the bottom face (width x depth) of `box` that rests on `sups`. */
export function supportShare(box: Placed, sups: Placed[]): number {
  const edges = [box.x, box.x + box.w, ...sups.flatMap((s) => [s.x, s.x + s.w])]
    .filter((x) => x >= box.x && x <= box.x + box.w)
    .sort((a, b) => a - b);
  let area = 0;
  for (let i = 0; i + 1 < edges.length; i++) {
    const [x0, x1] = [edges[i], edges[i + 1]];
    if (x1 - x0 > EPS)
      area += (x1 - x0) * Math.min(box.d, supportDepthAt((x0 + x1) / 2, sups));
  }
  return area / (box.w * box.d);
}

const volume = (p: Placed) => p.w * p.h * p.d;

/** A box stands when its height is not its thinnest side (spine out or lid out). */
export const standing = (p: Placed) => p.h > Math.min(p.w, p.d) + EPS;

/** How far a box may stick out sideways past the boxes under it: measurement noise only. */
const SIDE_OVERHANG = 0.5;

/**
 * Checks one box against the cube and the other boxes in that cube.
 * Returns null when the box is valid, or the reason when it is not.
 */
export function checkBox(
  box: Placed,
  others: Placed[],
  cube: Cube,
  rules: Rules,
): string | null {
  if (
    box.x < -EPS ||
    box.y < -EPS ||
    box.x + box.w > cube.w + EPS ||
    box.y + box.h > cube.h + EPS
  )
    return "outside the cube";
  if (box.d > cube.d + rules.maxBackOverhang + EPS) return "too deep";
  if (others.some((o) => o !== box && overlaps(o, box)))
    return "overlaps another box";
  if (box.y <= EPS) return null; // on the cube floor

  const sups = supporters(box, others, rules);
  if (sups.length === 0) return "floats";
  // Never wider on top of narrower: a box must not stick out sideways past what it rests on.
  // A box across two stacks is fine when the stacks span its width.
  const left = Math.min(...sups.map((s) => s.x)),
    right = Math.max(...sups.map((s) => s.x + s.w));
  if (box.x < left - SIDE_OVERHANG || box.x + box.w > right + SIDE_OVERHANG)
    return "sticks out past what it rests on";
  if (sups.some((s) => s.noStackOn)) return 'rests on a "do not stack on" box';
  if (standing(box) && sups.some(standing)) return "stands on a standing box";
  if (supportShare(box, sups) < rules.minSupport - EPS)
    return "not enough support";
  if (supportDepthAt(box.x + box.w / 2, sups) < box.d / 2 - EPS)
    return "tips over";
  if (
    sups.reduce((v, s) => v + volume(s), 0) <
    rules.minSupportVolume * volume(box) - EPS
  )
    return "supports too light";
  return null;
}

/** Every rule break in a layout. An empty list means that the layout is valid. */
export function validate(layout: Layout, shelf: Shelf, rules: Rules): string[] {
  const errors: string[] = [];
  for (const cube of shelf.cubes) {
    const inCube = layout.placed.filter((p) => p.cubeId === cube.id);
    const front = inCube.filter((p) => !p.z),
      back = inCube.filter((p) => p.z);
    for (const p of front) {
      const reason = checkBox(p, front, cube, rules);
      if (reason) errors.push(`${p.gameId} in ${cube.id}: ${reason}`);
    }
    // The back row stands behind the deepest front box, on the floor or on other back boxes.
    const frontDepth = Math.max(0, ...front.map((p) => p.d));
    for (const p of back) {
      const reason =
        p.z! < frontDepth - EPS
          ? "hits a front box"
          : checkBox(p, back, backCube(cube, frontDepth), rules);
      if (reason) errors.push(`${p.gameId} in ${cube.id} (back): ${reason}`);
    }
  }
  return errors;
}

/** The space behind the front row, as a cube of its own. */
export const backCube = (cube: Cube, frontDepth: number): Cube => ({
  ...cube,
  d: cube.d - frontDepth,
});

/** The boxes that show from the front. Back-row boxes do not count toward fill or tidiness. */
export const frontRow = (boxes: Placed[]) => boxes.filter((p) => !p.z);

export interface Score {
  value: number;
  /** Covered share of the front of each cube. */
  fills: Record<string, number>;
  /** Corners of the empty space in each cube, above the 4 corners of one rectangular gap. */
  extraCorners: Record<string, number>;
  /** Fill minus the cost of extra corners, for each cube. */
  quality: Record<string, number>;
  minFill: number;
  avgFill: number;
  minQuality: number;
  avgQuality: number;
  /** Extra corners in all main cubes together. */
  totalExtraCorners: number;
  /** Expansions in the same cube as their base game. */
  together: number;
  /** Games that show at the front of each cube. */
  shown: Record<string, number>;
  /** The fewest games that any main cube shows at the front. */
  fewestShown: number;
  /** Front faces of back-row games, hidden by the front row, in cube fronts: 1.0 is one whole cube front. */
  hidden: number;
  /** Games outside the main genre of their cube, in all cubes. 0 when the genre setting is off. */
  offGenre?: number;
  /** What each rule adds to `value`: the parts add up to it. Results saved before this field have none. */
  parts?: ScoreParts;
}

/** Each rule's share of the score, in fill (0.01 is 1%). Costs are negative. */
export interface ScoreParts {
  /** The average fill of the main cubes. */
  fill: number;
  /** The extra gap corners, at the tidiness price. */
  corners: number;
  /** Games below the minimum a cube should show. */
  few: number;
  /** The bonus for each game a cube shows. */
  each: number;
  /** Steps in the sides of piles. */
  steps: number;
  /** The emptiest cube, at its weight. */
  worst: number;
  /** Expansions in the same cube as their base game. */
  together: number;
  /** Games outside the main genre of their cube. */
  genre: number;
  /** Back-row games that the front row hides. */
  hidden: number;
  /** Games that did not fit. */
  unplaced: number;
}

/**
 * Corners of the empty space in a cube front, on a 1 cm grid.
 * A full cube has 0. One rectangular gap has 4. Steps and perched boxes add more.
 */
export function gapCorners(cube: Cube, boxes: Placed[]): number {
  const W = Math.round(cube.w),
    H = Math.round(cube.h);
  // The grid has a border of full cells: the walls count as full.
  const S = W + 2;
  const full = new Uint8Array(S * (H + 2)).fill(1);
  for (let y = 1; y <= H; y++) full.fill(0, y * S + 1, y * S + 1 + W);
  for (const b of boxes) {
    const x0 = Math.round(b.x),
      x1 = Math.min(W, Math.round(b.x + b.w));
    for (let y = Math.round(b.y); y < Math.min(H, Math.round(b.y + b.h)); y++)
      full.fill(1, (y + 1) * S + 1 + x0, (y + 1) * S + 1 + x1);
  }
  // Each grid point looks at its 4 cells: a, b above; c, d below.
  let corners = 0;
  for (let y = 0; y <= H; y++)
    for (let x = 0, i = y * S; x <= W; x++, i++) {
      const a = full[i],
        b = full[i + 1],
        c = full[i + S],
        d = full[i + S + 1];
      const n = a + b + c + d;
      if (n === 1 || n === 3) corners++;
      else if (n === 2 && a === d) corners += 2; // two gaps touch at one point
    }
  return corners;
}

/** A side of a pile counts as a step when the boxes on top stop more than this short of the box below, in cm. */
const STEP = 1;

/**
 * Steps in the sides of the piles in a cube front. For each box that carries boxes, its left side and its right side
 * each count 1 when the boxes on it stop clearly short of that side. A pile of boxes of one width has none.
 * The top of a pile, and a box that carries nothing, count nothing.
 */
export function pileSteps(boxes: Placed[]): number {
  let steps = 0;
  for (const a of boxes) {
    const on = boxes.filter(
      (b) =>
        b !== a &&
        Math.abs(a.y + a.h - b.y) < 0.1 &&
        Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 1e-6,
    );
    if (!on.length) continue;
    if (Math.min(...on.map((b) => b.x)) > a.x + STEP) steps++;
    if (Math.max(...on.map((b) => b.x + b.w)) < a.x + a.w - STEP) steps++;
  }
  return steps;
}

/**
 * One shared score for all algorithms. Higher is better.
 * `tidy` is the fill that one extra corner costs, for example 0.01 for 1%.
 */
/** Every game must fit: one missing game costs more than any gain in fill or tidiness can make up. */
export const UNPLACED_COST = 10;
/** A main cube should show at least this many games. A cube of one or two big boxes looks bare. */
export const MIN_SHOWN = 3;
/** Fill that each game below MIN_SHOWN costs its cube. */
export const FEW_COST = 0.05;
/** Average fill that hiding one whole cube front of game faces in the back row costs. */
export const HIDDEN_COST = 0.05;

/** The weights of the score that the user can change. The defaults are the constants above. */
/**
 * Fill that each game a cube shows adds to it. More, smaller fronts beat one big lid that covers the cube.
 * The user prefers more games in view to a slightly fuller cube.
 */
export const EACH_SHOWN = 0.01;
export interface Weights {
  /** How much the worst main cube counts, next to the average of the main cubes (which counts 1). */
  worst: number;
  /** A main cube should show at least this many games. */
  minShown: number;
  /** Fill that each game below minShown costs its cube. */
  few: number;
  /** Average fill that hiding one whole cube front of game faces in the back row costs. */
  hidden: number;
  /** Average fill that each expansion in the same cube as its base game adds. */
  together: number;
  /** Fill that each game a cube shows adds to it. */
  each: number;
  /** Fill that each step in the side of a pile costs its cube (pileSteps). 0: off. */
  steps: number;
  /** Fill that each game outside the main genre of its cube costs the cube (offGenre). 0: off. */
  genre: number;
}
export const DEFAULT_WEIGHTS: Weights = {
  worst: 0.5,
  minShown: MIN_SHOWN,
  few: FEW_COST,
  hidden: HIDDEN_COST,
  together: 0.001,
  each: EACH_SHOWN,
  steps: 0,
  genre: 0,
};

/**
 * Games outside the main genre of their cube: the genre that the most of its games have. A game with several genres
 * counts in each of them, so it is outside only when it shares none with the main genre.
 * Games with no known genre count nothing. A cube of party games and one strategy game has 1.
 */
export function offGenre(cube: (string[] | undefined)[]): number {
  return (
    cube.filter((g) => g?.length).length - (genreCounts(cube)[0]?.[1] ?? 0)
  );
}

/** The cubes that each genre uses, by game, for the genres that `which` gives. */
function genreCubes(
  layout: Layout,
  games: Game[],
  which: (g: Game) => string[] | undefined,
) {
  const byId = new Map(games.map((g) => [g.id, which(g)]));
  const cubes = new Map<string, Map<string, number>>();
  for (const p of layout.placed)
    for (const g of new Set(byId.get(p.gameId) ?? [])) {
      const count = cubes.get(g) ?? new Map<string, number>();
      count.set(p.cubeId, (count.get(p.cubeId) ?? 0) + 1);
      cubes.set(g, count);
    }
  return cubes;
}

const spreadOf = (cubes: Map<string, Map<string, number>>) =>
  [...cubes.values()].reduce((n, c) => n + c.size - 1, 0);

const splitOf = (cubes: Map<string, Map<string, number>>) => {
  let split = 0;
  for (const count of cubes.values()) {
    const all = [...count.values()].reduce((a, b) => a + b, 0);
    split += all - Math.max(...count.values());
  }
  return split;
};

/** Extra cubes that the genres use: 0 when every genre is in one cube. */
export function genreSpread(layout: Layout, games: Game[]): number {
  return spreadOf(genreCubes(layout, games, (g) => g.genres));
}

/** The grouping search uses each game's one `group` category, so it can put every group in one cube. */
const groupCubes = (layout: Layout, games: Game[]) =>
  genreCubes(layout, games, (g) => (g.group ? [g.group] : undefined));

/**
 * The order of the search: unplaced games first, then grouping, then the score. Grouping is a separate step,
 * not a fill weight: one game outside its group's main cube costs more than any gain in fill, and an unplaced game
 * costs most. Extra cubes break ties between layouts with the same number of grouped games.
 */
export const GROUP_SPLIT = 100;
export const GROUP_SPREAD = 1;
export const GROUP_UNPLACED = 1_000_000;
export function rankLayout(
  layout: Layout,
  value: number,
  group: boolean,
  games: Game[],
): number {
  if (!group) return value;
  const cubes = groupCubes(layout, games);
  return (
    value -
    GROUP_UNPLACED * layout.unplaced.length -
    GROUP_SPLIT * splitOf(cubes) -
    GROUP_SPREAD * spreadOf(cubes)
  );
}

/** How many of a cube's games have each genre, the most common first. The first is the cube's main genre. */
export function genreCounts(
  cube: (string[] | undefined)[],
): [string, number][] {
  const n = new Map<string, number>();
  for (const g of cube)
    for (const x of new Set(g ?? [])) n.set(x, (n.get(x) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1]);
}

// The help window (src/ui/Help.tsx) explains this in plain English. When this changes, update it in the same commit.
export function score(
  layout: Layout,
  shelf: Shelf,
  games: Game[],
  tidy = 0.01,
  weights: Partial<Weights> = {},
): Score {
  const w = { ...DEFAULT_WEIGHTS, ...weights };
  const fills: Record<string, number> = {};
  const extraCorners: Record<string, number> = {};
  const quality: Record<string, number> = {};
  const shown: Record<string, number> = {};
  const parts = { corners: 0, few: 0, each: 0, steps: 0, genre: 0 };
  let offGenres = 0;
  const genres = w.genre ? new Map(games.map((g) => [g.id, g.genres])) : null;
  for (const cube of shelf.cubes) {
    const inCube = layout.placed.filter((p) => p.cubeId === cube.id);
    const boxes = frontRow(inCube);
    fills[cube.id] =
      boxes.reduce((a, b) => a + b.w * b.h, 0) / (cube.w * cube.h);
    extraCorners[cube.id] = Math.max(0, gapCorners(cube, boxes) - 4);
    shown[cube.id] = boxes.length;
    const few = Math.max(0, w.minShown - boxes.length);
    const part = {
      corners: -tidy * extraCorners[cube.id],
      few: -w.few * few,
      each: w.each * boxes.length,
      steps: w.steps ? -w.steps * pileSteps(boxes) : 0,
      genre: 0,
    };
    if (genres) {
      const off = offGenre(inCube.map((p) => genres.get(p.gameId)));
      offGenres += off;
      part.genre = -w.genre * off;
    }
    quality[cube.id] =
      fills[cube.id] +
      part.corners +
      part.few +
      part.each +
      part.steps +
      part.genre;
    for (const k of Object.keys(parts) as (keyof typeof parts)[])
      parts[k] += part[k] / shelf.cubes.length;
  }
  const main = shelf.cubes.map((c) => c.id);
  const min = (r: Record<string, number>) =>
    Math.min(...main.map((id) => r[id]));
  const avg = (r: Record<string, number>) =>
    main.reduce((a, id) => a + r[id], 0) / main.length;

  const cubeOf = new Map(layout.placed.map((p) => [p.gameId, p.cubeId]));
  const together = games.filter(
    (g) =>
      g.baseId && cubeOf.get(g.id) && cubeOf.get(g.id) === cubeOf.get(g.baseId),
  ).length;

  // Order of importance: the worst-looking main cube, then the average, then small bonuses.
  const minQuality = min(quality),
    avgQuality = avg(quality);
  const area = shelf.cubes[0].w * shelf.cubes[0].h;
  const hidden =
    layout.placed.filter((p) => p.z).reduce((a, p) => a + p.w * p.h, 0) / area;
  const value =
    avgQuality +
    w.worst * minQuality +
    w.together * together -
    w.hidden * hidden -
    UNPLACED_COST * layout.unplaced.length;
  return {
    value,
    parts: {
      fill: avg(fills),
      ...parts,
      worst: w.worst * minQuality,
      together: w.together * together,
      hidden: -w.hidden * hidden,
      unplaced: -UNPLACED_COST * layout.unplaced.length,
    },
    fills,
    extraCorners,
    quality,
    minFill: min(fills),
    avgFill: avg(fills),
    minQuality,
    avgQuality,
    totalExtraCorners: main.reduce((a, id) => a + extraCorners[id], 0),
    together,
    shown,
    fewestShown: min(shown),
    hidden,
    offGenre: offGenres,
  };
}
