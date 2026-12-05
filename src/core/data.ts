import type { Cube, Dims, Game, Rules, Shelf, Unit } from './types'

const INCH = 2.54

/** Reads data/*-sizes.tsv (sizes in inches) into games with sizes in centimeters. */
export function parseSizes(tsv: string, exclude: string[] = []): Game[] {
  const games: Game[] = tsv
    .trim()
    .split('\n')
    .slice(1)
    .map((line) => line.split('\t'))
    .filter(([, name]) => !exclude.includes(name))
    .map(([id, name, size]) => ({ id, name, dims: size.split('x').map((v) => +v * INCH) as Dims }))

  // ponytail: an expansion is "Base: Something" where "Base" is another owned game. Use BGG expansion links when the API token arrives.
  const byName = new Map(games.map((g) => [g.name, g.id]))
  for (const g of games) {
    const base = byName.get(g.name.split(':')[0].trim())
    if (base && base !== g.id) g.baseId = base
  }
  return games
}

export const KALLAX = { w: 33.5, h: 33.5, d: 39 }

function kallaxUnit(unit: Unit): Cube[] {
  const cubes: Cube[] = []
  for (let row = 0; row < unit.rows; row++)
    for (let col = 0; col < unit.cols; col++)
      cubes.push({ id: `${unit.id}-r${row + 1}c${col + 1}`, unitId: unit.id, row, col, ...KALLAX })
  return cubes
}

/** A 1x2 Kallax on top of a 2x4 Kallax (2 columns, 4 rows). The overflow cube is bottom right. */
export function myShelf(): Shelf {
  const units: Unit[] = [
    { id: 'top', name: 'Kallax 1×2', rows: 1, cols: 2 },
    { id: 'main', name: 'Kallax 2×4', rows: 4, cols: 2 },
  ]
  return { units, cubes: units.flatMap(kallaxUnit), overflowCubeId: 'main-r4c2' }
}

export const MY_RULES: Rules = {
  maxBackOverhang: 2.6, // measured gap to the wall
  minSupport: 0.7,
  heightTol: 0.1, // a box rests only on the highest tops below it; 1 mm allows for measurement noise
  minSupportVolume: 0.3,
}

export const MY_EXCLUDED = ['Chess']
