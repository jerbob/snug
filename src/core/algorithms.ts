import { annealCubes, annealing, bestFit, greedy } from './pack'
import { stacks } from './stacks'
import type { Pack } from './types'

export const algorithms: Record<string, { name: string; pack: Pack; slow?: boolean }> = {
  greedy: { name: 'Greedy, largest first', pack: greedy },
  bestFit: { name: 'Best fit, one cube at a time', pack: bestFit },
  annealing: { name: 'Annealing over the game order', pack: annealing, slow: true },
  annealCubes: { name: 'Annealing over cube contents', pack: annealCubes, slow: true },
  stacks: { name: 'Stacks and rows', pack: stacks, slow: true },
}
