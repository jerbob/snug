import { isGenreFamily, parseGenres } from "./bgg";
import type { Cube, Dims, Game, Rules, Shelf, Unit } from "./types";

const INCH = 2.54;

/** Reads data/*-sizes.tsv (sizes in inches, from scripts/bgg-import.ts) into games with sizes in centimeters. */
export function parseSizes(tsv: string, exclude: string[] = []): Game[] {
  return tsv
    .trim()
    .split("\n")
    .slice(1)
    .map((line) => line.split("\t"))
    .filter(([, name]) => !exclude.includes(name))
    .map(([id, name, size, baseId, , color, genres]) => ({
      id,
      name,
      dims: size.split("x").map((v) => +v * INCH) as Dims,
      ...(baseId ? { baseId } : {}),
      ...(color ? { color } : {}),
      ...(genres ? { genres: parseGenres(genres) } : {}),
    }));
}

/**
 * The games with their genres (BGG families): their own, else from `known` (by BGG id), else their base game's.
 * A game that the user added by hand has none. Every genre stays for the facts and the links.
 * `group` is the one genre used by the grouping search. Game and Series families come before other families,
 * and the Traitor Game mechanism (with Game: Werewolf / Mafia) comes before them, so base games, expansions and
 * social-deduction games get the same group. Otherwise the most common genre wins, so games that share a broad
 * genre get the same group. Games left out of the plan do not count. Ties go to BGG's order.
 */
export function withGenres<G extends Game & { excluded?: boolean }>(
  games: G[],
  known: Record<string, string[]>,
): G[] {
  const own = (g: G) => (g.genres ?? known[g.id])?.filter(isGenreFamily);
  const byId = new Map(games.map((g) => [g.id, g]));
  const withG = games.map((g) => {
    const genres =
      own(g) ??
      (g.baseId && byId.has(g.baseId) ? own(byId.get(g.baseId)!) : undefined);
    if (!genres || g.genres?.length === genres.length) return g;
    return { ...g, genres };
  });
  const n = new Map<string, number>();
  for (const g of withG)
    if (!g.excluded)
      for (const x of new Set(g.genres ?? [])) n.set(x, (n.get(x) ?? 0) + 1);
  return withG.map((g) => {
    if (!g.genres?.length) return g;
    // Social-deduction games share one group, whatever their other families say. Saboteur has no Werewolf
    // family, but its Traitor Game mechanism puts it with Blood on the Clocktower, Avalon and Werewolves.
    if (
      g.genres.includes("Mechanism: Traitor Game") ||
      g.genres.includes("Game: Werewolf / Mafia")
    ) {
      const group = "Mechanism: Traitor Game";
      return g.group === group ? g : { ...g, group };
    }
    const priority = (name: string) =>
      name.startsWith("Game:") ? 3 : name.startsWith("Series:") ? 2 : 1;
    const group = g.genres.reduce((a, b) => {
      const pa = priority(a),
        pb = priority(b);
      if (pa !== pb) return pb > pa ? b : a;
      return (n.get(b) ?? 0) > (n.get(a) ?? 0) ? b : a;
    });
    return g.group === group ? g : { ...g, group };
  });
}

export const KALLAX = { w: 33.5, h: 33.5, d: 39 };

/** The shelves as the user sets them up. */
export interface ShelfConfig {
  units: Unit[];
  /** Height of the stand under the bottom unit of each stack, in cm. 0: on the floor. */
  standHeight: number;
  /** Gap between the back of the shelves and the wall, in cm. Boxes may stick out into it. */
  wallGap: number;
}

/** A 1x2 Kallax on top of a 2x4 Kallax (2 columns, 4 rows), on a 21 cm Kallax stand. */
export const DEFAULT_SHELF: ShelfConfig = {
  units: [
    { id: "top", name: "Kallax 1×2", rows: 1, cols: 2, cube: KALLAX, stack: 0 },
    {
      id: "main",
      name: "Kallax 2×4",
      rows: 4,
      cols: 2,
      cube: KALLAX,
      stack: 0,
    },
  ],
  standHeight: 21,
  wallGap: 2.6, // measured
};

export const cubeId = (unitId: string, row: number, col: number) =>
  `${unitId}-r${row + 1}c${col + 1}`;

/** The cubes of a shelf setup, in fill order: unit by unit, row by row. */
export function buildShelf(c: ShelfConfig): Shelf {
  const cubes: Cube[] = c.units.flatMap((unit) =>
    Array.from({ length: unit.rows * unit.cols }, (_, i) => {
      const row = Math.floor(i / unit.cols),
        col = i % unit.cols;
      return {
        id: cubeId(unit.id, row, col),
        unitId: unit.id,
        row,
        col,
        ...unit.cube,
      };
    }),
  );
  return { units: c.units, cubes, standHeight: c.standHeight };
}

export const myShelf = () => buildShelf(DEFAULT_SHELF);

export const rulesFor = (c: ShelfConfig): Rules => ({
  maxBackOverhang: c.wallGap,
  minSupport: 0.7,
  heightTol: 0.1, // a box rests only on the highest tops below it; 1 mm allows for measurement noise
  minSupportVolume: 0.3,
});

export const MY_RULES = rulesFor(DEFAULT_SHELF);

/** Owned on BGG, but not planned on the shelves. */
export const MY_EXCLUDED = [
  "Chess", // not kept in the Kallax
  // Soft bags: they go into any gap. BGG calls Hive Carbon "Hive Pocket".
  "Hive Pocket",
  "Hive Ultimate",
  "Love Letter", // the tiny bag version
  "Escape the Dark Sector", // its contents are in the Collector's Box
  "The Quacks of Quedlinburg: The Herb Witches", // its contents are in the Quacks box
  // Left out in the saved setup "My favourite setup", which is the default.
  "Skull",
  "Arkham Horror: The Card Game – The Drowned City: Investigator Expansion",
  // No longer owned.
  "Coup",
  "Coup: Reformation",
  "Marrakech",
  "The Mind",
  // The cards are kept in another box, and the small box is gone.
  "Arkham Horror: The Card Game – André Patel Investigator Deck",
  "Arkham Horror: The Card Game – Carolyn Fern Investigator Deck",
  "Arkham Horror: The Card Game – Marie Lambeau Investigator Deck",
  "Arkham Horror: The Card Game – Miguel de la Cruz Investigator Deck",
  "Arkham Horror: The Card Game – Tommy Muldoon Investigator Deck",
  "Deep Regrets: Lamentable Tentacles Mini-Expansion",
  "Arcs: Leaders & Lore Pack",
];

/** A change to one game from the BGG import. Fields left out keep the imported value. */
export interface GameEdit {
  name?: string;
  dims?: Dims;
  color?: string;
  /** True: not planned on the shelves. */
  excluded?: boolean;
  /** True: the user's favourite, always on the front row of its cube. */
  favourite?: boolean;
  /** The cube that the game must go in. '' : none, also over a pinned built-in game. */
  cube?: string;
}

/** Changes that the user made by hand, by BGG id. */
export const MY_EDITS: Record<string, GameEdit> = {
  // Battle Line: Medieval now lives in a Dragon Shield Deck Shell (about 7.2 × 6.4 × 10 cm).
  "297985": { dims: [7.2, 6.4, 10] },
};

/** The collection as the user sets it up: edits on top of the BGG import, and games that are not on BGG. */
export interface CollectionConfig {
  edits: Record<string, GameEdit>;
  added: (Game & { excluded?: boolean })[];
  /** A collection that the user read from BGG (/api/bgg). Left out: the built-in collection, mine. */
  bgg?: { user: string; tsv: string; missing: string[] };
  /** True: the games came from a pasted plan (src/core/text.ts), all in `added`. No BGG or built-in games. */
  text?: boolean;
}

export interface ConfiguredGame extends Game {
  excluded: boolean;
  /** True when the user changed the imported game or added it by hand. */
  edited: boolean;
  custom: boolean;
}

/** Every game with its edits. The planner uses the games with excluded = false. */
export function applyCollection(
  imported: Game[],
  c: CollectionConfig,
): ConfiguredGame[] {
  // MY_EDITS and MY_EXCLUDED belong to the built-in collection. Another user's collection starts with no edits.
  const mine = !c.bgg && !c.text;
  const fromBgg = (c.text ? [] : c.bgg ? parseSizes(c.bgg.tsv) : imported).map(
    (g) => {
      const e = { ...(mine ? MY_EDITS[g.id] : {}), ...c.edits[g.id] };
      const { excluded = mine && MY_EXCLUDED.includes(g.name), ...rest } = e;
      return {
        ...g,
        ...rest,
        excluded,
        edited: !!c.edits[g.id],
        custom: false,
      };
    },
  );
  return [
    ...fromBgg,
    ...c.added.map((g) => ({
      ...g,
      excluded: !!g.excluded,
      edited: true,
      custom: true,
    })),
  ];
}
