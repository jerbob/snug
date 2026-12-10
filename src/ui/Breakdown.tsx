// What the score is made of, as bars: the price of each rule, and each rule's share of a plan's score.
// Bonuses are blue and costs are orange, with a + or − beside each value, so the color is never the only sign.
import { frontRow, gapCorners, genreCounts, type Score } from "../core/rules";
import type { Game, Layout, Placed, Shelf } from "../core/types";
import { Fragment, type ReactNode } from "react";
import { count, type Tuning } from "./config";

/** One row: a label, a bar from the middle (costs go left, bonuses right), and the value. */
function Bars({
  rows,
  unit = "",
}: {
  rows: [string, number][];
  unit?: string;
}) {
  const top = Math.max(...rows.map(([, v]) => Math.abs(v)), 1e-9);
  const fmt = (v: number) =>
    `${v < 0 ? "−" : v > 0 ? "+" : ""}${Math.abs(v).toFixed(Math.abs(v) < 10 ? 1 : 0)}${unit}`;
  return (
    <ul className="bars">
      {rows.map(([label, v]) => (
        <li key={label} title={`${label}: ${fmt(v)}`}>
          <span className="bar-label">{label}</span>
          <span className="bar-track">
            {v !== 0 && (
              <span
                className={v < 0 ? "bar cost" : "bar bonus"}
                style={{ width: `max(2px, ${(Math.abs(v) / top) * 50}%)` }}
              />
            )}
          </span>
          <span className="bar-value">{fmt(v)}</span>
        </li>
      ))}
    </ul>
  );
}

/** The price of each trade-off in % fill, all on one scale: as one slider goes up, its bar grows next to the others. */
export function Prices({ t }: { t: Tuning }) {
  return (
    <div className="breakdown">
      <p className="hint">Prices side by side, in % fill</p>
      <Bars
        unit="%"
        rows={[
          ["Expansion with its base game", t.together],
          ["Each game in view", t.each],
          ["Extra gap corner", -t.tidy],
          ["Game below the minimum", -t.few],
          ["Cube front of hidden games", -t.hidden],
          ["Step in a pile side", -t.steps],
          ["Game outside its cube's genre", -t.genre],
        ]}
      />
    </div>
  );
}

/**
 * Each rule's share of the plan's score, in % fill, as a waterfall: each bar starts where the one above it ends,
 * so the bonuses climb and the costs come back down. The last bar is the score. The bars slide when the plan changes.
 */
export function ScoreBars({ score }: { score: Score }) {
  const p = score.parts;
  if (!p) return null;
  const rows: [string, number][] = (
    [
      ["Average fill", p.fill],
      ["The emptiest cube", p.worst],
      ["Games in view", p.each],
      ["Expansions with base game", p.together],
      ["Extra gap corners", p.corners],
      ["Cubes with too few games", p.few],
      ["Hidden games", p.hidden],
      ["Steps in pile sides", p.steps],
      ["Games outside their cube's genre", p.genre ?? 0],
      ["Games not placed", p.unplaced],
    ] as [string, number][]
  )
    .filter(([, v]) => v)
    .map(([l, v]) => [l, v * 100]);
  let run = 0;
  const steps = rows.map(([label, v]) => {
    const from = run;
    run += v;
    return { label, v, from, to: run };
  });
  const lo = Math.min(0, ...steps.map((x) => x.to)),
    hi = Math.max(...steps.map((x) => Math.max(x.from, x.to)), 1e-9);
  const at = (v: number) => ((v - lo) / (hi - lo)) * 100;
  const fmt = (v: number) =>
    `${v < 0 ? "−" : "+"}${Math.abs(v).toFixed(Math.abs(v) < 10 ? 1 : 0)}`;
  return (
    <ul className="waterfall">
      {steps.map(({ label, v, from, to }) => (
        <li
          key={label}
          title={`${label}: ${fmt(v)}, from ${from.toFixed(1)} to ${to.toFixed(1)}`}
        >
          <span className="bar-label">{label}</span>
          <span className="bar-track">
            <span
              className={v < 0 ? "bar cost" : "bar bonus"}
              style={{
                left: `${at(Math.min(from, to))}%`,
                width: `max(2px, ${at(Math.max(from, to)) - at(Math.min(from, to))}%)`,
              }}
            />
          </span>
          <span className="bar-value">{fmt(v)}</span>
        </li>
      ))}
      <li className="total" title={`Score: ${run.toFixed(1)}`}>
        <span className="bar-label">Score</span>
        <span className="bar-track">
          <span
            className="bar sum"
            style={{
              left: `${at(Math.min(0, run))}%`,
              width: `${Math.abs(at(run) - at(0))}%`,
            }}
          />
        </span>
        <span className="bar-value">{run.toFixed(1)}</span>
      </li>
    </ul>
  );
}

const pct = (v: number) => `${Math.round(v * 100)}%`;

/** The facts of a plan that a slider can change, to compare two plans. */
const facts = (
  s: Score,
  l: Layout,
): [string, number, (v: number) => string][] => [
  ["Average fill", s.avgFill, pct],
  ["Emptiest cube", s.minFill, pct],
  ["Extra gap corners", s.totalExtraCorners, String],
  ["Games in view", Object.values(s.shown).reduce((a, b) => a + b, 0), String],
  ["Games in the back row", l.placed.filter((p) => p.z).length, String],
  ["Expansions with their base game", s.together, String],
  ["Games outside their cube's genre", s.offGenre ?? 0, String],
  ["Games not placed", l.unplaced.length, String],
];

/** What changed from the plan before to this one. Only the facts that changed. */
export function Changes({
  before,
  now,
}: {
  before: { score: Score; layout: Layout };
  now: { score: Score; layout: Layout };
}) {
  const a = facts(before.score, before.layout),
    b = facts(now.score, now.layout);
  const changed = b.filter(([, v, f], i) => f(v) !== f(a[i][1]));
  return (
    <div className="changes">
      <p className="hint">Since the plan before</p>
      {changed.length ? (
        <ul>
          {changed.map(([label, v, f]) => {
            const i = b.findIndex((x) => x[0] === label);
            return (
              <li key={label}>
                <span>{label}</span>
                <span>
                  {f(a[i][1])} → {f(v)}
                </span>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="hint">No change in fill, corners or games.</p>
      )}
    </div>
  );
}

/** One fact: a label and its value. Wide: the value goes under the label (lists of genres). */
export interface Fact {
  k: string;
  v: ReactNode;
  wide?: boolean;
}

/**
 * Facts about one cube, for the scores box while the cube is active: its games, fill, gap corners and genres.
 * `genre` draws a genre's name: a link that shows the games of that genre.
 */
export function cubeFacts(
  shelf: Shelf,
  cubeId: string,
  placed: Placed[],
  gameById: Map<string, Game>,
  genre: (name: string) => ReactNode,
): { title: string; facts: Fact[] } {
  const cube = shelf.cubes.find((c) => c.id === cubeId)!;
  const unit = shelf.units.find((u) => u.id === cube.unitId);
  const boxes = placed.filter(
    (p) => p.cubeId === cubeId && gameById.has(p.gameId),
  );
  const front = frontRow(boxes);
  const fill = front.reduce((a, b) => a + b.w * b.h, 0) / (cube.w * cube.h);
  const corners = boxes.length ? Math.max(0, gapCorners(cube, front) - 4) : 0;
  const games = boxes.map((p) => gameById.get(p.gameId)!);
  // Each game in the genre that it counts in for grouping (Game.group).
  const genres = genreCounts(
    games.map((g) => (g.group ? [g.group] : undefined)),
  );
  const known = games.filter((g) => g.group).length;
  // Genres in a tie for the most games are all main.
  const main = genres.filter(([, n]) => n === genres[0]?.[1]);
  const families = games.filter(
    (g) => g.baseId && boxes.some((p) => p.gameId === g.baseId),
  ).length;
  // Genre names, each a link, split by commas.
  const list = (xs: [string, number][], n: boolean) =>
    xs.map(([g, k], i) => (
      <Fragment key={g}>
        {i ? ", " : ""}
        {genre(g)}
        {n ? ` ${k}` : ""}
      </Fragment>
    ));
  return {
    title: `${unit?.name ?? "Cube"} · row ${cube.row + 1}, column ${cube.col + 1}`,
    facts: [
      { k: "Fill", v: `${Math.round(fill * 100)}%` },
      { k: "Games", v: boxes.length },
      { k: "Back row", v: boxes.length - front.length },
      { k: "Extra corners", v: corners },
      ...(families ? [{ k: "With their base game", v: families }] : []),
      { k: "With a genre", v: `${known} of ${boxes.length}` },
      main.length
        ? {
            k: main.length > 1 ? "Main genres" : "Main genre",
            v: (
              <>
                {list(main, false)} (
                {main.length > 1
                  ? `${main[0][1]} each`
                  : count(main[0][1], "game")}
                )
              </>
            ),
            wide: true,
          }
        : { k: "Main genre", v: "Not known" },
      ...(genres.length > main.length
        ? [
            {
              k: "Other genres",
              v: list(genres.slice(main.length), true),
              wide: true,
            },
          ]
        : []),
    ],
  };
}
