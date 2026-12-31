import { algorithms } from "../core/algorithms";
import { score, type Weights } from "../core/rules";
import type { Game, Layout, Rules, Shelf } from "../core/types";

export interface RunRequest {
  algo: string;
  seed: number;
  iterations: number;
  tidy: number;
  weights: Partial<Weights>;
  games: Game[];
  shelf: Shelf;
  rules: Rules;
}
export type RunMessage =
  | {
      type: "progress";
      done: number;
      total: number;
      layout: Layout;
      score: ReturnType<typeof score>;
    }
  | {
      type: "done";
      layout: Layout;
      score: ReturnType<typeof score>;
      ms: number;
    };

const post = (m: RunMessage) => postMessage(m);

onmessage = ({ data }: MessageEvent<RunRequest>) => {
  const { games, shelf, rules } = data;
  const t = performance.now();
  let last = 0;
  const layout = algorithms[data.algo].pack({
    games,
    shelf,
    rules,
    seed: data.seed,
    iterations: data.iterations,
    tidy: data.tidy,
    weights: data.weights,
    onProgress: (done, best) => {
      if (performance.now() - last < 200) return;
      last = performance.now();
      const scored = score(best, shelf, games, data.tidy, data.weights);
      post({
        type: "progress",
        done,
        total: data.iterations,
        layout: best,
        score: scored,
      });
    },
  });
  const scored = score(layout, shelf, games, data.tidy, data.weights);
  post({
    type: "done",
    layout,
    score: scored,
    ms: performance.now() - t,
  });
};
