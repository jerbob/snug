// All lengths are in centimeters.

/** Three box sizes in any order. */
export type Dims = [number, number, number];

/** A box size in one orientation: across, up, and front to back. */
export interface Orientation {
  w: number;
  h: number;
  d: number;
}

export interface Game {
  id: string;
  name: string;
  dims: Dims;
  /** The id of the base game, for an expansion. */
  baseId?: string;
  /** The main color of the cover art, as #rrggbb. */
  color?: string;
  /** No box may rest on this box. */
  noStackOn?: boolean;
  /** The id of the cube that the game must go in. A cube that the shelves do not have counts as none. */
  cube?: string;
  /** The user's favourite: the planner keeps this game on the front row of its cube, never in the back row. */
  favourite?: boolean;
  /** BGG's families and the Traitor Game mechanism, in BGG's order (src/core/bgg.ts). Left out: not known. */
  genres?: string[];
  /**
   * The family or mechanism used by the grouping search (withGenres): Game and Series first, then the most
   * common one. The facts and the links use every family, so a broad family does not hide a more telling one.
   */
  group?: string;
}

export interface Cube {
  id: string;
  unitId: string;
  row: number; // 0 is the top row of its unit
  col: number;
  w: number;
  h: number;
  d: number;
}

/** One shelving unit: a grid of equal cubes. */
export interface Unit {
  id: string;
  name: string;
  rows: number;
  cols: number;
  /** Inside size of one cube. */
  cube: { w: number; h: number; d: number };
  /** Units with the same stack number stand on each other, in list order from the top. Stacks stand side by side, 0 on the left. */
  stack: number;
  /**
   * The unit hangs on the wall on brackets, beside another unit, instead of standing on the floor.
   * Only the bottom unit of a stack uses it. rise: cm from the bottom of the unit `to` to the bottom of this unit.
   */
  hang?: Hang;
  /**
   * The unit is free: off its stand and away from the other units, at a place of its own (on the wall, or on the
   * floor with no stand). Only the bottom unit of a stack uses it. x: cm from the left end of the shelves to its
   * left side. y: cm from the floor to its bottom.
   */
  float?: { x: number; y: number };
  /** Offset to the right of the bottom unit of the stack, in cubes of the bottom unit, in steps of half a cube. 0 or none: flush left. */
  shift?: number;
}

export interface Hang {
  to: string;
  side: "left" | "right";
  rise: number;
}

export interface Shelf {
  /** Units in each stack from top to bottom, as they stand in the room. */
  units: Unit[];
  /** Cubes in fill order. */
  cubes: Cube[];
  /** Height of the stand under the bottom unit, in cm. 0 or none: the shelf stands on the floor. */
  standHeight?: number;
}

export interface Rules {
  /** How far a box can stick out behind the cube. */
  maxBackOverhang: number;
  /** Share of the bottom face that must rest on support (0 to 1). */
  minSupport: number;
  /** Tops within this distance count as one flat surface. Keep it small: a lower top carries nothing. */
  heightTol: number;
  /** Supporting boxes must have at least this share of the volume of the box on top. */
  minSupportVolume: number;
}

/** A box in a cube. The front face is flush with the front edge (z = 0). */
export interface Placed {
  gameId: string;
  cubeId: string;
  x: number; // from the left wall of the cube
  y: number; // from the floor of the cube
  w: number;
  h: number;
  d: number;
  noStackOn?: boolean;
  /** Back row only: distance from the front of the cube to the front of the box. Front-row boxes have none. */
  z?: number;
}

export interface Unplaced {
  gameId: string;
  reason: string;
}

export interface Layout {
  placed: Placed[];
  unplaced: Unplaced[];
}

export interface PackInput {
  games: Game[];
  shelf: Shelf;
  rules: Rules;
  seed: number;
  iterations: number;
  /** Fill that one extra gap corner costs in the score, for example 0.01. */
  tidy: number;
  /** The other weights of the score. Missing ones take their defaults (DEFAULT_WEIGHTS in rules.ts). */
  weights?: Partial<import("./rules").Weights>;
  /** Keep each genre in as few cubes as possible, before fill. Off: only the genre weight counts. */
  groupGenres?: boolean;
  onProgress?: (done: number, best: Layout) => void;
}

export type Pack = (input: PackInput) => Layout;
