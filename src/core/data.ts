import type { Cube, Dims, Game, Rules, Shelf, Unit } from './types'

const INCH = 2.54

/** Reads data/*-sizes.tsv (sizes in inches, from scripts/bgg-import.ts) into games with sizes in centimeters. */
export function parseSizes(tsv: string, exclude: string[] = []): Game[] {
  return tsv
    .trim()
    .split('\n')
    .slice(1)
    .map((line) => line.split('\t'))
    .filter(([, name]) => !exclude.includes(name))
    .map(([id, name, size, baseId, , color]) => ({
      id, name, dims: size.split('x').map((v) => +v * INCH) as Dims, ...(baseId ? { baseId } : {}), ...(color ? { color } : {}),
    }))
}

export const KALLAX = { w: 33.5, h: 33.5, d: 39 }

function kallaxUnit(unit: Unit): Cube[] {
  const cubes: Cube[] = []
  for (let row = 0; row < unit.rows; row++)
    for (let col = 0; col < unit.cols; col++)
      cubes.push({ id: `${unit.id}-r${row + 1}c${col + 1}`, unitId: unit.id, row, col, ...KALLAX })
  return cubes
}

/** A 1x2 Kallax on top of a 2x4 Kallax (2 columns, 4 rows), on a 21 cm Kallax stand. The overflow cube is bottom right. */
export function myShelf(): Shelf {
  const units: Unit[] = [
    { id: 'top', name: 'Kallax 1×2', rows: 1, cols: 2 },
    { id: 'main', name: 'Kallax 2×4', rows: 4, cols: 2 },
  ]
  return { units, cubes: units.flatMap(kallaxUnit), overflowCubeId: 'main-r4c2', standHeight: 21 }
}

export const MY_RULES: Rules = {
  maxBackOverhang: 2.6, // measured gap to the wall
  minSupport: 0.7,
  heightTol: 0.1, // a box rests only on the highest tops below it; 1 mm allows for measurement noise
  minSupportVolume: 0.3,
}

/** Owned on BGG, but not planned on the shelves. */
export const MY_EXCLUDED = [
  'Chess', // not kept in the Kallax
  'Hive Ultimate', // a soft bag: it goes into any gap
  // No longer owned.
  'Coup',
  'Coup: Reformation',
  'Marrakech',
  'The Mind',
  // The cards are kept in another box, and the small box is gone.
  'Arkham Horror: The Card Game – André Patel Investigator Deck',
  'Arkham Horror: The Card Game – Carolyn Fern Investigator Deck',
  'Arkham Horror: The Card Game – Marie Lambeau Investigator Deck',
  'Arkham Horror: The Card Game – Miguel de la Cruz Investigator Deck',
  'Arkham Horror: The Card Game – Tommy Muldoon Investigator Deck',
  'Deep Regrets: Lamentable Tentacles Mini-Expansion',
  'Arcs: Leaders & Lore Pack',
]
