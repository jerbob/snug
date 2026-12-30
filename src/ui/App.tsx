import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import {
  applyCollection,
  buildShelf,
  rulesFor,
  withGenres,
} from "../core/data";
import { algorithms } from "../core/algorithms";
import { fitPlan } from "../core/pack";
import { score, type Score } from "../core/rules";
import type { Layout } from "../core/types";
import { readLink, siteLookup } from "../core/link";
import { readPlan, writePlan } from "../core/text";
import {
  canonical,
  type Config,
  count,
  DEFAULT_CONFIG,
  DEFAULT_TUNING,
  imported,
  type Save,
  type Tuning,
  useConfig,
  useGenres,
  useStored,
  useTuning,
} from "./config";
import { Games } from "./Games";
import { Agent } from "./Agent";
import { Changes, cubeFacts, Prices, ScoreBars } from "./Breakdown";
import { Help } from "./Help";
import { Saves } from "./Saves";
import { ShelfMap, Shelves } from "./Shelves";
import { View3D } from "./View3D";
import type { RunMessage, RunRequest } from "./worker";

interface Result {
  layout: Layout;
  score: Score;
  ms?: number;
  progress?: number;
  /** The settings that made this plan, once it is done. A plan in progress has none. */
  key?: string;
  /** The seed whose search made this plan. Plans from before this field have none. */
  seed?: number;
  /** The order of the search that made this plan: genre spread before score when grouping is on. */
  rank?: number;
}

const rankOf = (r: Pick<Result, "rank" | "score">) => r.rank ?? r.score.value;

/**
 * A slider with its label above it. The track fills up to the thumb.
 * When the page loads, the range is set so that the value sits in the middle: min to 2 × value − min, never past
 * `limit`. A value at min gets `max`. The range stays while you drag, so the next page load centers it again.
 */
function Slider({
  label,
  value,
  min = 0,
  max: fallback,
  limit = Infinity,
  step,
  onChange,
}: {
  label: string;
  value: number;
  min?: number;
  max: number;
  limit?: number;
  step: number;
  onChange: (v: number) => void;
}) {
  const span = (v: number) => Math.min(limit, v > min ? 2 * v - min : fallback);
  const [top, setTop] = useState(() => span(value));
  // A value from outside (a loaded save, or a reset) that the range cannot show: center on it again.
  useEffect(() => {
    if (value > top || value < min) setTop(span(value));
  }, [value]);
  const max = Math.max(top, value);
  return (
    <label className="field">
      <span>{label}</span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(+e.target.value)}
        style={
          {
            "--fill": `${((value - min) / (max - min)) * 100}%`,
          } as React.CSSProperties
        }
      />
    </label>
  );
}

const pct = (v: number) => `${Math.round(v * 100)}%`;

/** The score weights from the sliders, as the planner takes them. */
const weightsOf = (t: Tuning) => ({
  worst: t.worst,
  minShown: t.minShown,
  few: t.few / 100,
  hidden: t.hidden / 100,
  together: t.together / 100,
  each: t.each / 100,
  steps: t.steps / 100,
  genre: t.genre / 100,
});

/** The side panel's width in px: the default, and the narrowest that its settings fit in. */
const SIDE_DEFAULT = 400,
  SIDE_MIN = 380;
/** The widest side panel: the 3D view keeps at least 400 px. */
const sideMax = () => Math.max(SIDE_MIN, innerWidth - 400 - 48);

/** Seeds that run at once, one worker each. The best result wins: seeds differ more than extra steps help. */
const PARALLEL = Math.max(
  1,
  Math.min(4, (navigator.hardwareConcurrency ?? 2) - 1),
);

/** The shelf on the left. All settings and results on the right. */
export function App() {
  const [t, setT] = useTuning();
  const set = (k: keyof Tuning) => (v: number) =>
    setT((x) => ({ ...x, [k]: v }));
  const { tidy, seed, iterations } = t;
  const setSeed = set("seed"),
    setIterations = set("iterations");
  const [runId, setRunId] = useState(0);
  // The last finished plan stays after a reload, so the page does not plan again.
  const [result, setResult] = useStored<Result | null>("snug-result", null);
  const [saves, setSaves] = useStored<Save<Result>[]>("snug-saves", []);
  const [running, setRunning] = useState(false);
  // What "Try more seeds" found, shown under the buttons until the next run.
  const [outcome, setOutcome] = useState<string | null>(null);
  // The next run keeps the plan on the screen unless a new seed beats it.
  const more = useRef(false);
  // The plan before the last Generate, to show what the new settings changed.
  const [before, setBefore] = useState<Result | null>(null);
  const workers = useRef<Worker[]>([]);
  const [config, setConfig] = useConfig();
  const [editing, setEditing] = useState<
    "games" | "shelves" | "help" | "saves" | "agent" | null
  >(null);
  // A link with #plan=… opens Saves with that plan in the paste box. Nothing changes until "Use this plan".
  const [linked, setLinked] = useState<string>();
  // Also when a link opens in a tab that already shows Snug: then only the hash changes.
  useEffect(() => {
    const open = () =>
      readLink(location.hash, siteLookup)
        .then(
          (text) => {
            if (text) {
              setLinked(text);
              setEditing("saves");
            }
          },
          () => {
            setLinked("");
            setEditing("saves");
          },
        )
        .finally(() => {
          if (/^#(plan|p)=/.test(location.hash))
            history.replaceState(null, "", location.pathname + location.search);
        });
    open();
    addEventListener("hashchange", open);
    return () => removeEventListener("hashchange", open);
  }, []);
  // The cube open in the 3D view, and a game in it to show, from a link.
  const [view, setView] = useState<{
    cube: string | null;
    game: string | null;
  }>({ cube: null, game: null });
  const showCube = (cube: string) => setView({ cube, game: null });
  const showGame = (game: string, cube: string) => setView({ cube, game });
  // The game under the pointer in a link: the 3D view shows it while the pointer stays.
  const [hover, setHover] = useState<string | null>(null);
  // A cube under the pointer in a link: the 3D view shows it, and the rest turns see-through.
  const [hoverCube, setHoverCube] = useState<string | null>(null);

  const all = useMemo(
    () => applyCollection(imported, config.collection),
    [config.collection],
  );
  const genres = useGenres(all);
  const games = useMemo(
    () => withGenres(all, genres).filter((g) => !g.excluded),
    [all, genres],
  );
  const shelf = useMemo(() => buildShelf(config.shelf), [config.shelf]);
  const rules = useMemo(
    () => ({
      ...rulesFor(config.shelf),
      minSupport: t.support / 100,
      minSupportVolume: t.supportWeight / 100,
    }),
    [config.shelf, t.support, t.supportWeight],
  );

  // The name that the Games window finds when it opens: set by a link to one game, such as a game not placed.
  const [gamesFind, setGamesFind] = useState("");
  const openEditor = (which: "games" | "shelves", find = "") => {
    setGamesFind(find);
    setEditing(which);
  };
  const closeEditor = () => setEditing(null);
  // The settings that a plan follows. The seed and the steps are left out.
  const settingsKey = canonical({
    config,
    tuning: { ...t, seed: 0, iterations: 0 },
  });
  // The plan on the screen is out of date: the settings changed since it was made. Generate turns green.
  const stale = !running && !!result?.key && result.key !== settingsKey;
  // The games and shelves that made the plan on the screen, from its key: they name the games in the plan,
  // and show which cubes changed since. A plan in progress follows the current settings.
  const shownConfig: Config = useMemo(
    () => (result?.key ? JSON.parse(result.key).config : config),
    [result?.key, config],
  );
  const shownShelf = useMemo(
    () => buildShelf(shownConfig.shelf),
    [shownConfig.shelf],
  );
  // The 3D view always draws the current shelves. A cube keeps its games from the plan while it still exists
  // at the same size. New or resized cubes stay empty until Generate.
  const shownLayout = useMemo(() => {
    if (!result) return null;
    const now = new Map(shelf.cubes.map((c) => [c.id, c]));
    const kept = (id: string) => {
      const a = now.get(id),
        b = shownShelf.cubes.find((c) => c.id === id);
      return !!a && !!b && a.w === b.w && a.h === b.h && a.d === b.d;
    };
    return {
      ...result.layout,
      placed: result.layout.placed.filter((p) => kept(p.cubeId)),
    };
  }, [result, shelf, shownShelf]);
  const shownGameById = useMemo(
    () =>
      new Map(
        withGenres(
          applyCollection(imported, shownConfig.collection),
          genres,
        ).map((g) => [g.id, g]),
      ),
    [shownConfig.collection, genres],
  );

  const stop = () => {
    workers.current.forEach((w) => w.terminate());
    workers.current = [];
    setRunning(false);
  };

  // keep: try the next seeds, and keep the plan on the screen unless one of them scores higher.
  const run = (keep = false) => {
    // No cubes, nothing to plan.
    if (!shelf.cubes.length) return;
    const prev = keep && result?.key === settingsKey ? result : null;
    const first = prev ? seed + PARALLEL : seed;
    if (prev) setSeed(first);
    // More seeds keep the settings: the plan to compare with stays.
    else if (result?.key) setBefore(result);
    stop();
    setRunning(true);
    setOutcome(null);
    const start = performance.now();
    const key = settingsKey;
    const done = Array<number>(PARALLEL).fill(0);
    let best: Result | null = prev;
    let left = PARALLEL;
    workers.current = done.map((_, i) => {
      const w = new Worker(new URL("./worker.ts", import.meta.url), {
        type: "module",
      });
      w.onmessage = ({ data }: MessageEvent<RunMessage>) => {
        done[i] = data.type === "progress" ? data.done / data.total : 1;
        if (!best || data.rank > rankOf(best))
          best = {
            layout: data.layout,
            score: data.score,
            seed: first + i,
            rank: data.rank,
          };
        const progress = done.reduce((a, b) => a + b) / PARALLEL;
        if (data.type === "done" && --left === 0) {
          const better = best !== prev;
          setResult({
            ...best,
            ms: better ? performance.now() - start : prev?.ms,
            key,
          });
          if (prev)
            setOutcome(
              better
                ? `Seed ${best.seed} found a better plan: a score of ${best.score.value.toFixed(3)} against ${prev.score.value.toFixed(3)}.`
                : `Seeds ${first} to ${first + PARALLEL - 1} found no better plan, so the plan stays.`,
            );
          stop();
        } else setResult({ ...best, progress });
      };
      w.postMessage({
        algo: "stacks",
        seed: first + i,
        iterations,
        tidy: tidy / 100,
        weights: weightsOf(t),
        groupGenres: t.groupGenres,
        games,
        shelf,
        rules,
      } satisfies RunRequest);
      return w;
    });
  };

  // With the last unit removed, a plan in progress has nothing to plan.
  useEffect(() => {
    if (!shelf.cubes.length) stop();
  }, [shelf.cubes.length]);

  // Plan only when Generate is pressed, and once on the first visit, when there is no plan yet.
  useEffect(() => {
    if (runId === 0 && result) return;
    run(more.current);
    more.current = false;
    return stop;
  }, [runId]);

  // The page is the current configuration. Saves are copies that never change: loading one copies it into the page.
  const snapshot = (name: string): Save<Result> => ({
    name,
    at: Date.now(),
    config,
    tuning: t,
    result: result?.key ? result : null,
  });
  // A save matches the page when its games, shelves, settings and plan all match. The plan counts too: the same
  // settings can sit beside a different plan (a setting changed back after Generate, or a newer planner).
  const shownPlan = useMemo(
    () => canonical(result?.key ? result.layout : null),
    [result],
  );
  const same = (s: Save<Result>) =>
    canonical([s.config, s.tuning]) === canonical([config, t]) &&
    canonical(s.result?.layout ?? null) === shownPlan;
  const save = (name: string) => setSaves((xs) => [snapshot(name), ...xs]);
  const load = (s: Save<Result>) => {
    stop();
    setBefore(null);
    setConfig(s.config);
    setT({ ...DEFAULT_TUNING, ...s.tuning });
    setResult(s.result);
    setEditing(null);
  };
  // A copy goes just below its save.
  const copy = (s: Save<Result>) =>
    setSaves((xs) => {
      const i = xs.indexOf(s);
      return [
        ...xs.slice(0, i + 1),
        { ...s, name: `${s.name} (copy)`, at: Date.now() },
        ...xs.slice(i + 1),
      ];
    });
  // Only on request: replaces a save's contents with the current configuration. The name stays.
  const overwrite = (s: Save<Result>) =>
    setSaves((xs) => xs.map((x) => (x === s ? snapshot(s.name) : x)));
  const rename = (s: Save<Result>, name: string) =>
    setSaves((xs) => xs.map((x) => (x === s ? { ...x, name } : x)));
  const remove = (s: Save<Result>) =>
    setSaves((xs) => xs.filter((x) => x !== s));
  // A current configuration that matches no save is kept as a save first, so a reset loses nothing.
  const keepCurrent = (name: string) => {
    if (!saves.some(same)) setSaves((xs) => [snapshot(name), ...xs]);
  };
  const pastePlan = (text: string) => {
    const r = readPlan(text, [...all, ...imported], config.shelf);
    keepCurrent("Before the pasted plan");
    // Show the plan as it is, with no search: each pinned game in its cube, the rest where the first guess puts
    // them. The old plan's boxes belong to games that are gone. The pins only place the games: the games keep
    // no pins afterwards, so Generate can move every game.
    const pinned: Config = { shelf: r.shelf, collection: r.collection };
    const next: Config = {
      shelf: r.shelf,
      collection: {
        ...r.collection,
        added: r.collection.added.map(({ cube: _, ...g }) => g),
      },
    };
    const nextGames = withGenres(
      applyCollection(imported, pinned.collection),
      genres,
    ).filter((g) => !g.excluded);
    const nextShelf = buildShelf(next.shelf);
    const nextRules = {
      ...rulesFor(next.shelf),
      minSupport: t.support / 100,
      minSupportVolume: t.supportWeight / 100,
    };
    // A plan that places its games: each where the plan puts it, turned or moved where it does not fit (fitPlan),
    // the rest in the first gap. Else the first guess.
    const shown = new Set(nextGames.map((g) => g.id));
    const given = r.placed.filter((p) => shown.has(p.gameId));
    const layout = given.length
      ? fitPlan(given, nextShelf, nextGames, nextRules)
      : algorithms.stacks.pack({
          games: nextGames,
          shelf: nextShelf,
          rules: nextRules,
          seed: 1,
          iterations: 0,
          tidy: tidy / 100,
          weights: weightsOf(t),
        });
    stop();
    setBefore(null);
    setConfig(next);
    setResult({
      layout,
      score: score(layout, nextShelf, nextGames, tidy / 100, weightsOf(t)),
      key: canonical({
        config: next,
        tuning: { ...t, seed: 0, iterations: 0 },
      }),
    });
    return (
      `Snug shows the ${count(r.collection.added.length, "game")} of the plan as they are, each game in its cube, and where the plan says in it. Save it to keep it. Generate moves any game to find a better plan.` +
      (r.missing.length
        ? ` These games have no size, so they are left out: ${r.missing.join(", ")}. Add them in the Games window.`
        : "")
    );
  };
  const resetAll = () => {
    keepCurrent("Before the reset");
    setConfig(DEFAULT_CONFIG);
    setT(DEFAULT_TUNING);
    setEditing(null);
  };

  const s = result?.score;
  // Results saved before the score had parts: score them again, with the settings that made them.
  const scored = useMemo(() => {
    if (!result || result.score.parts || !result.key) return result?.score;
    const { tuning } = JSON.parse(result.key) as { tuning: Tuning };
    const shownGames = [...shownGameById.values()].filter((g) => !g.excluded);
    return score(
      result.layout,
      shownShelf,
      shownGames,
      tuning.tidy / 100,
      weightsOf({ ...DEFAULT_TUNING, ...tuning }),
    );
  }, [result, shownShelf, shownGameById]);
  const behind = shownLayout?.placed.filter((p) => p.z) ?? [];
  // The open cube, or the cube under the pointer: the scores box shows its facts instead of the whole shelf's.
  // When the pointer leaves a cube, its facts stay a moment, and for as long as the pointer is on the box, so
  // that you can reach the genre links in it.
  const [activeCube, setActiveCube] = useState<string | null>(null);
  const [onBox, setOnBox] = useState(false);
  const leave = useRef<ReturnType<typeof setTimeout>>(undefined);
  const onActive = (id: string | null) => {
    clearTimeout(leave.current);
    if (id) setActiveCube(id);
    else leave.current = setTimeout(() => setActiveCube(null), 400);
  };
  // A genre under the pointer: every game outside it turns see-through.
  const [hoverGenre, setHoverGenre] = useState<string | null>(null);
  const genreLink = (g: string) => (
    <a
      className="link"
      href="#"
      title="Point here to see every game of this genre"
      onClick={(e) => e.preventDefault()}
      onMouseEnter={() => setHoverGenre(g)}
      onMouseLeave={() => setHoverGenre(null)}
    >
      {g}
    </a>
  );
  const facts =
    activeCube && shownLayout && shelf.cubes.some((c) => c.id === activeCube)
      ? cubeFacts(
          shelf,
          activeCube,
          shownLayout.placed,
          shownGameById,
          genreLink,
        )
      : null;
  // The cube that a score is about: the first cube with that value.
  const cubeWith = (
    values: Record<string, number> | undefined,
    v: number | undefined,
  ) => Object.entries(values ?? {}).find(([, x]) => x === v)?.[0];
  const worst = cubeWith(s?.fills, s?.minFill);
  const fewest = cubeWith(s?.shown, s?.fewestShown);
  // Short names for cubes: the unit name, then the row and column. The id stays for links.
  const cubeName = (id: string, long = false) => {
    const c = shownShelf.cubes.find((x) => x.id === id);
    const unit = c && shownShelf.units.find((u) => u.id === c.unitId);
    if (!c || !unit) return id;
    return long
      ? `${unit.name}, row ${c.row + 1}, column ${c.col + 1}`
      : `${unit.name} · ${c.row + 1}, ${c.col + 1}`;
  };
  /** A link that opens a cube, and shows a game in it if there is one. A function, not a component, so links keep their elements. */
  const to = (
    cube: string | undefined,
    text: React.ReactNode,
    game?: string,
  ) =>
    cube ? (
      <a
        className="link"
        href={`#${cube}`}
        title={cubeName(cube, true)}
        onMouseEnter={() => (game ? setHover(game) : setHoverCube(cube))}
        onMouseLeave={() => (game ? setHover(null) : setHoverCube(null))}
        onClick={(e) => {
          e.preventDefault();
          setHoverCube(null);
          if (game) showGame(game, cube);
          else showCube(cube);
        }}
      >
        {text}
      </a>
    ) : (
      text
    );
  // Find a game on the shelves: the search box at the top left of the 3D view. null: closed.
  const [find, setFind] = useState<string | null>(null);
  const findBox = useRef<HTMLInputElement>(null);
  // The result that Enter opens: the arrow keys move it. It goes back to the top when the text changes.
  const [active, setActive] = useState(0);
  useEffect(() => setActive(0), [find]);
  // Typing a letter anywhere on the page, outside a field or a window, starts a search with it.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (
        e.key.length !== 1 ||
        e.key === " " ||
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        !result
      )
        return;
      if (
        el.closest("input, textarea, select, [contenteditable]") ||
        document.querySelector("dialog[open], :popover-open")
      )
        return;
      e.preventDefault();
      setFind((f) => (f ?? "") + e.key);
      findBox.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [result]);
  const found =
    find?.trim() && shownLayout
      ? shownLayout.placed
          .map((p) => ({
            p,
            name: shownGameById.get(p.gameId)?.name ?? p.gameId,
          }))
          .filter((x) =>
            x.name.toLowerCase().includes(find.trim().toLowerCase()),
          )
          .sort((a, b) => a.name.localeCompare(b.name))
      : [];
  // The active result looks and acts like a link under the pointer: it lights up its game in the 3D view.
  const activeGame =
    found[Math.min(active, Math.min(found.length, 12) - 1)]?.p.gameId ?? null;
  // The side panel's width, from the splitter. Kept in this browser: a view setting, not part of a plan.
  const [sideWidth, setSideWidth] = useStored("snug-side-width", SIDE_DEFAULT);
  const setSide = (w: number) =>
    setSideWidth(Math.round(Math.min(sideMax(), Math.max(SIDE_MIN, w))));
  useEffect(() => {
    if (find !== null) setHover(activeGame);
  }, [activeGame, find !== null]);
  useEffect(() => {
    if (find === null) setHover(null);
  }, [find === null]);
  return (
    <main
      className="app"
      style={{ "--side": `${sideWidth}px` } as React.CSSProperties}
    >
      {/* The gap between the 3D view and the side panel: drag it to share the width. Double-click: the default. */}
      <div
        className="splitter"
        role="separator"
        aria-orientation="vertical"
        aria-label="Width of the side panel"
        tabIndex={0}
        aria-valuenow={sideWidth}
        aria-valuemin={SIDE_MIN}
        aria-valuemax={sideMax()}
        onPointerDown={(e) => {
          e.preventDefault();
          // The pointer leaves the thin gap while it drags: follow it on the whole window until it is let go.
          const move = (m: PointerEvent) =>
            setSide(innerWidth - m.clientX - 16 - 8);
          const up = () => {
            removeEventListener("pointermove", move);
            removeEventListener("pointerup", up);
            document.body.classList.remove("resizing");
          };
          addEventListener("pointermove", move);
          addEventListener("pointerup", up);
          document.body.classList.add("resizing");
        }}
        onDoubleClick={() => setSide(SIDE_DEFAULT)}
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
            e.preventDefault();
            setSide(sideWidth + (e.key === "ArrowLeft" ? 20 : -20));
          }
        }}
      />
      {/* For search engines and screen readers: the page's main heading. */}
      <h1 className="sr-only">Snug: board game shelf planner</h1>
      {running && (
        <progress
          className="progress"
          value={result?.progress ?? 0}
          aria-label="Progress"
        />
      )}
      <div className="stage">
        {!shelf.cubes.length && (
          <div className="no-shelves">
            <p>No shelves yet.</p>
            <button className="primary" onClick={() => openEditor("shelves")}>
              Add a unit…
            </button>
          </div>
        )}
        {result && shelf.cubes.length > 0 && (
          <View3D
            shelf={shelf}
            layout={shownLayout!}
            rules={rules}
            gameById={shownGameById}
            progress={running ? (result?.progress ?? 0) : undefined}
            picked={view.cube}
            reveal={view.game}
            peek={hover}
            peekCube={hoverCube}
            onPick={(cube, game = null) => setView({ cube, game })}
            peekGenre={hoverGenre}
            onActive={(id) => {
              if (!onBox || id) onActive(id);
            }}
          >
            <div className="search">
              {find === null ? (
                <button
                  className="search-open"
                  onClick={() => setFind("")}
                  aria-label="Find a game"
                  title="Find a game"
                >
                  <svg
                    viewBox="0 0 16 16"
                    width="14"
                    height="14"
                    aria-hidden="true"
                  >
                    <circle
                      cx="6.5"
                      cy="6.5"
                      r="4.5"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.6"
                    />
                    <path
                      d="M10 10l4 4"
                      stroke="currentColor"
                      strokeWidth="1.6"
                      strokeLinecap="round"
                    />
                  </svg>
                </button>
              ) : (
                <>
                  <input
                    ref={findBox}
                    autoFocus
                    value={find}
                    placeholder="Find a game"
                    aria-label="Find a game"
                    onChange={(e) => setFind(e.target.value)}
                    onBlur={() => setFind(null)}
                    onKeyDown={(e) => {
                      const n = Math.min(found.length, 12);
                      // Escape closes only the search, not the cube view behind it.
                      if (e.key === "Escape") {
                        e.stopPropagation();
                        e.nativeEvent.stopImmediatePropagation();
                        setFind(null);
                      } else if (e.key === "ArrowDown" && n) {
                        e.preventDefault();
                        setActive((a) => (a + 1) % n);
                      } else if (e.key === "ArrowUp" && n) {
                        e.preventDefault();
                        setActive((a) => (a - 1 + n) % n);
                      } else if (e.key === "Enter" && n) {
                        const { p } = found[Math.min(active, n - 1)];
                        showGame(p.gameId, p.cubeId);
                      }
                    }}
                  />
                  {find.trim() && (
                    // A click on a result must not take the focus from the box first: that would close the search before the click.
                    <ul onMouseDown={(e) => e.preventDefault()}>
                      {found.slice(0, 12).map(({ p, name }, i) => (
                        <li
                          key={p.gameId}
                          className={i === active ? "active" : undefined}
                          onMouseEnter={() => setActive(i)}
                        >
                          <a
                            className="link"
                            href={`#${p.cubeId}`}
                            title={cubeName(p.cubeId, true)}
                            onClick={(e) => {
                              e.preventDefault();
                              showGame(p.gameId, p.cubeId);
                            }}
                          >
                            {name}
                          </a>
                          {p.z ? (
                            <span className="muted"> · back row</span>
                          ) : null}
                        </li>
                      ))}
                      {found.length === 0 && (
                        <li className="muted">
                          No game on the shelves matches
                        </li>
                      )}
                      {found.length > 12 && (
                        <li className="muted">
                          {found.length - 12} more: type more of the name
                        </li>
                      )}
                    </ul>
                  )}
                </>
              )}
            </div>
            {s && (
              <div className="corner">
                {facts ? (
                  <dl
                    className="stats cube"
                    onMouseEnter={() => {
                      clearTimeout(leave.current);
                      setOnBox(true);
                    }}
                    onMouseLeave={() => {
                      setOnBox(false);
                      setHoverGenre(null);
                      if (!view.cube) onActive(null);
                    }}
                  >
                    <dt className="title">{facts.title}</dt>
                    {/* A long value (a list of genres) goes under its label. */}
                    {facts.facts.map(({ k, v, wide }) => (
                      <Fragment key={k}>
                        <dt className={wide ? "wide" : undefined}>{k}</dt>
                        <dd className={wide ? "wide" : undefined}>{v}</dd>
                      </Fragment>
                    ))}
                  </dl>
                ) : (
                  <dl className="stats">
                    <dt>{to(worst, "Worst cube")}</dt>
                    <dd>{to(worst, pct(s.minFill))}</dd>
                    <dt>Average</dt>
                    <dd>{pct(s.avgFill)}</dd>
                    <dt>Extra corners</dt>
                    <dd>{s.totalExtraCorners}</dd>
                    <dt>Back row</dt>
                    <dd>{behind.length}</dd>
                    <dt>{to(fewest, "Fewest games in a cube")}</dt>
                    <dd>{to(fewest, s.fewestShown)}</dd>
                    <dt>Time</dt>
                    <dd>
                      {running
                        ? `${pct(result.progress ?? 0)} done`
                        : result.ms
                          ? `${(result.ms / 1000).toFixed(1)} s`
                          : "…"}
                    </dd>
                  </dl>
                )}
                {/* The score by rule, what changed since the plan before, and the prices. Manual, so it stays open while the sliders move. */}
                {scored?.parts && (
                  <>
                    <button className="score-open" popoverTarget="score">
                      Score breakdown
                    </button>
                    <div id="score" popover="manual" className="score-pop">
                      <h4>How the score adds up, in % fill</h4>
                      <ScoreBars score={scored} />
                      {before && result.key && before.key !== result.key && (
                        <Changes before={before} now={result} />
                      )}
                      <Prices t={t} />
                    </div>
                  </>
                )}
                {/* Games that did not fit: a warning under the numbers. Its list is a popover, so nothing moves. */}
                {result.layout.unplaced.length > 0 && (
                  <>
                    <button className="unplaced-open" popoverTarget="unplaced">
                      <svg
                        viewBox="0 0 16 16"
                        width="14"
                        height="14"
                        aria-hidden="true"
                      >
                        <path d="M8 1.8 15 14H1z" fill="currentColor" />
                        <path
                          d="M8 6v3.6"
                          stroke="var(--panel)"
                          strokeWidth="1.6"
                          strokeLinecap="round"
                        />
                        <circle cx="8" cy="11.8" r="0.9" fill="var(--panel)" />
                      </svg>
                      {count(result.layout.unplaced.length, "game")} not placed
                    </button>
                    <div id="unplaced" popover="auto" className="unplaced-pop">
                      <h4>
                        {count(result.layout.unplaced.length, "game")} did not
                        fit
                      </h4>
                      <ul>
                        {result.layout.unplaced.map((u) => (
                          <li key={u.gameId}>
                            <a
                              className="link name"
                              href="#"
                              title={`${shownGameById.get(u.gameId)?.name}: open it in Games`}
                              onClick={(e) => {
                                e.preventDefault();
                                openEditor(
                                  "games",
                                  shownGameById.get(u.gameId)?.name ?? "",
                                );
                              }}
                            >
                              {shownGameById.get(u.gameId)?.name}
                            </a>
                            <span className="why">{u.reason}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </>
                )}
              </div>
            )}
          </View3D>
        )}
      </div>

      <aside className="side">
        <header className="top">
          <p>
            {count(games.length, "game")} · {count(shelf.cubes.length, "cube")}{" "}
            · {rules.maxBackOverhang} cm gap to the wall
          </p>
          <button
            className="help"
            onClick={() => setEditing("help")}
            aria-label="How Snug plans the shelves"
            title="How Snug plans the shelves"
          >
            ?
          </button>
        </header>
        <div className="row3">
          <button onClick={() => openEditor("games")}>Games…</button>
          <button onClick={() => openEditor("shelves")}>Shelves…</button>
          <button onClick={() => setEditing("saves")}>Saves…</button>
        </div>

        <h4 className="group">Score</h4>
        <Slider
          label={`Tidiness: one extra gap corner costs ${tidy}% fill`}
          value={tidy}
          max={5}
          step={0.5}
          onChange={set("tidy")}
        />
        <Slider
          label={`An expansion with its base game adds ${t.together}% fill`}
          value={t.together}
          max={50}
          step={0.1}
          onChange={set("together")}
        />
        <Slider
          label={`Each cube shows at least ${count(t.minShown, "game")}`}
          value={t.minShown}
          min={1}
          max={6}
          step={1}
          onChange={set("minShown")}
        />
        <label
          className="check"
          title="The search first keeps each genre in as few cubes as it can, then fills the cubes"
        >
          <input
            type="checkbox"
            checked={t.groupGenres}
            onChange={(e) =>
              setT((x) => ({ ...x, groupGenres: e.target.checked }))
            }
          />
          <span>Keep each genre together</span>
        </label>
        {/* Settings that most people leave alone. New settings go here unless the user says otherwise. */}
        <button className="more-open" popoverTarget="more">
          More options…
        </button>
        {/* A popover: no backdrop, so the shelves stay in view. A click outside or Escape closes it. */}
        <div id="more" popover="auto" className="more-pop">
          <div className="more-body">
            <Slider
              label={
                t.genre
                  ? `A game outside its cube's main genre costs ${t.genre}% fill`
                  : "Genres can mix in a cube at no cost"
              }
              value={t.genre}
              max={20}
              step={0.5}
              onChange={set("genre")}
            />
            <Slider
              label={`The emptiest cube counts ×${t.worst} next to the average`}
              value={t.worst}
              max={2}
              step={0.1}
              onChange={set("worst")}
            />
            <Slider
              label={`Each game a cube shows below the minimum costs ${t.few}% fill`}
              value={t.few}
              max={20}
              step={1}
              onChange={set("few")}
            />
            <Slider
              label={`Each game a cube shows adds ${t.each}% fill: more games in view against a fuller cube`}
              value={t.each}
              max={5}
              step={0.5}
              onChange={set("each")}
            />
            <Slider
              label={`One cube front of hidden games costs ${t.hidden}% fill`}
              value={t.hidden}
              max={20}
              step={1}
              onChange={set("hidden")}
            />
            <Slider
              label={
                t.steps
                  ? `Each step in the side of a pile costs ${t.steps}% fill`
                  : "Steps in the sides of piles cost nothing"
              }
              value={t.steps}
              max={10}
              step={0.5}
              onChange={set("steps")}
            />
            <h4 className="group">Stability</h4>
            <p className="sub">Rules: a plan passes or fails them</p>
            <Slider
              label={
                t.support
                  ? `A box rests on at least ${t.support}% of its bottom`
                  : "A box only has to touch a box under it"
              }
              value={t.support}
              min={0}
              max={100}
              limit={100}
              step={5}
              onChange={set("support")}
            />
            <Slider
              label={`The boxes under a box are at least ${t.supportWeight}% of its size`}
              value={t.supportWeight}
              max={100}
              limit={100}
              step={5}
              onChange={set("supportWeight")}
            />
          </div>
        </div>
        <h4 className="group">Search</h4>
        <div className="row">
          <label className="field">
            First seed{" "}
            <input
              type="number"
              value={seed}
              onChange={(e) => setSeed(+e.target.value)}
            />
          </label>
          <label className="field">
            Annealing steps{" "}
            <input
              type="number"
              step={500}
              min={100}
              value={iterations}
              onChange={(e) => setIterations(+e.target.value)}
            />
          </label>
        </div>
        {running ? (
          <button onClick={stop}>Stop</button>
        ) : (
          <button
            className={`primary ${stale ? "stale" : ""}`}
            disabled={!shelf.cubes.length}
            onClick={() => setRunId((n) => n + 1)}
            title={
              stale
                ? "The settings changed since this plan was made"
                : undefined
            }
          >
            {stale ? "Generate a new plan" : "Generate"}
          </button>
        )}
        {!running && result?.key === settingsKey && (
          <button
            onClick={() => {
              more.current = true;
              setRunId((n) => n + 1);
            }}
            title="Runs the next seeds, and keeps the plan with the higher score"
          >
            Try {PARALLEL} more seeds
          </button>
        )}
        {outcome && <p className="hint">{outcome}</p>}
        <button onClick={() => setT(DEFAULT_TUNING)}>
          Reset all settings to the defaults
        </button>

        {behind.length > 0 && (
          <details className="behind">
            <summary>
              {count(behind.length, "game")} in the back row, hidden
            </summary>
            <ul>
              {behind.map((p) => (
                <li key={p.gameId} className="pair">
                  <span title={shownGameById.get(p.gameId)?.name}>
                    {to(p.cubeId, shownGameById.get(p.gameId)?.name, p.gameId)}
                  </span>
                  {to(p.cubeId, cubeName(p.cubeId))}
                </li>
              ))}
            </ul>
          </details>
        )}

        {/* The MCP connector, in plain words: the Agent window shows the setup. */}
        <button className="agent" onClick={() => setEditing("agent")}>
          <svg
            viewBox="0 0 24 24"
            width="28"
            height="28"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M12 3v3" />
            <circle
              cx="12"
              cy="2.5"
              r="0.8"
              fill="currentColor"
              stroke="none"
            />
            <rect x="4" y="6" width="16" height="13" rx="3.5" />
            <circle cx="9" cy="12" r="1.4" fill="currentColor" stroke="none" />
            <circle cx="15" cy="12" r="1.4" fill="currentColor" stroke="none" />
            <path d="M9.5 16h5" />
            <path d="M2 11v4M22 11v4" />
          </svg>
          <span>
            <span className="agent-title">Connect your AI agent</span>
            <span className="agent-text">
              Send a photo of your shelves to Claude or ChatGPT, and get a Snug
              plan back.
            </span>
          </span>
        </button>
        <ShelfMap shelf={shelf} onClick={() => openEditor("shelves")} />
        {/* Plain links, always on the page, so that people and search engines find the other pages. */}
        <nav className="pages" aria-label="More about Snug">
          <a href="/kallax-board-games/">Kallax guide</a>
          <a href="/connector/">AI apps</a>
          <a href="/privacy/">Privacy</a>
          <a href="https://github.com/jerbob/snug">GitHub</a>
        </nav>
      </aside>

      {editing === "games" && (
        <Games
          imported={imported}
          collection={config.collection}
          cubes={shelf.cubes.map((c) => ({
            id: c.id,
            name: `${shelf.units.find((u) => u.id === c.unitId)?.name} · ${c.row + 1}, ${c.col + 1}`,
          }))}
          onChange={(collection) => setConfig((c) => ({ ...c, collection }))}
          onClose={closeEditor}
          find={gamesFind}
        />
      )}
      {editing === "help" && <Help onClose={() => setEditing(null)} />}
      {editing === "agent" && <Agent onClose={() => setEditing(null)} />}
      {editing === "saves" && (
        <Saves
          key={linked}
          saves={saves}
          same={same}
          onSave={save}
          onLoad={load}
          onCopy={copy}
          onOverwrite={overwrite}
          onRename={rename}
          onDelete={remove}
          onReset={resetAll}
          onClose={() => {
            setEditing(null);
            setLinked(undefined);
          }}
          asText={() => writePlan(config.shelf, all, result?.layout)}
          onPaste={pastePlan}
          linked={linked}
        />
      )}
      {editing === "shelves" && (
        <Shelves
          shelf={config.shelf}
          onChange={(shelf) => setConfig((c) => ({ ...c, shelf }))}
          onClose={closeEditor}
        />
      )}
    </main>
  );
}
