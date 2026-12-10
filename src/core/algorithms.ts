import {
  annealCubes,
  annealing,
  bestFit,
  greedy,
  placeLeftovers,
  shortOutside,
} from "./pack";
import { stacks } from "./stacks";
import type { Pack } from "./types";

/** Every algorithm ends with placeLeftovers (every game must fit on the shelves), then shortOutside. */
const fitAll =
  (pack: Pack): Pack =>
  (input) =>
    shortOutside(
      placeLeftovers(pack(input), input.shelf, input.games, input.rules),
      input.shelf,
      input.rules,
      input.games,
    );

export const algorithms: Record<
  string,
  { name: string; pack: Pack; slow?: boolean }
> = {
  greedy: { name: "Greedy, largest first", pack: fitAll(greedy) },
  bestFit: { name: "Best fit, one cube at a time", pack: fitAll(bestFit) },
  annealing: {
    name: "Annealing over the game order",
    pack: fitAll(annealing),
    slow: true,
  },
  annealCubes: {
    name: "Annealing over cube contents",
    pack: fitAll(annealCubes),
    slow: true,
  },
  stacks: { name: "Stacks and rows", pack: fitAll(stacks), slow: true },
};
