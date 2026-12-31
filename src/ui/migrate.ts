import { canonical } from "./config";

// Saved data lives in each person's browser, so the server cannot fix it. When a stored shape changes
// (the keys below, or Config, Tuning, Result or Save), add a step here in the same commit. See AGENTS.md.

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;
/** One setup: the current configuration or one save. Fields are as stored, untyped. */
type Setup = { config?: any; tuning?: any; result?: any };

/**
 * Each step upgrades the saved data by one version, in order. Never change or remove a step that has shipped:
 * a browser can be at any old version. Add a new step at the end.
 */
const steps: ((s: Store) => void)[] = [
  // 0 → 1 (2026-12-07): no change. Version numbers start here.
  () => {},
  // 1 → 2 (2026-12-07): the page is always the current configuration, and saves never change.
  // "snug-active" and "snug-unsaved" go. An unsaved configuration that is not on the page becomes a save, so nothing is lost.
  (s) => {
    const read = (k: string) => JSON.parse(s.getItem(k) ?? "null");
    const unsaved = read("snug-unsaved");
    if (
      unsaved &&
      canonical([unsaved.config, unsaved.tuning]) !==
        canonical([read("snug-config"), read("snug-tuning")])
    )
      s.setItem(
        "snug-saves",
        JSON.stringify([unsaved, ...(read("snug-saves") ?? [])]),
      );
    s.removeItem("snug-unsaved");
    s.removeItem("snug-active");
  },
  // 2 → 3 (2026-12-07): the new setting "steps" (cost of a step in the side of a pile), 0 = off. Adding it to each
  // tuning, and to the tuning in each plan's key, keeps plans up to date and "same as current" right.
  (s) =>
    eachSetup(s, (x) => {
      if (x.tuning && typeof x.tuning === "object")
        x.tuning = { steps: 0, ...x.tuning };
      if (typeof x.result?.key === "string") {
        const k = JSON.parse(x.result.key);
        if (k?.tuning)
          x.result.key = canonical({ ...k, tuning: { steps: 0, ...k.tuning } });
      }
    }),
  // 3 → 4 (2026-12-09): the new setting "genre" (cost of a game outside the main genre of its cube), 0 = off.
  // The same as step 3: each tuning and the tuning in each plan's key.
  (s) =>
    eachSetup(s, (x) => {
      if (x.tuning && typeof x.tuning === "object")
        x.tuning = { genre: 0, ...x.tuning };
      if (typeof x.result?.key === "string") {
        const k = JSON.parse(x.result.key);
        if (k?.tuning)
          x.result.key = canonical({ ...k, tuning: { genre: 0, ...k.tuning } });
      }
    }),
  // 4 → 5 (2026-12-11): the new switch "groupGenres" (keep each genre in as few cubes as possible), off.
  // The same as steps 3 and 4: each tuning and the tuning in each plan's key.
  (s) =>
    eachSetup(s, (x) => {
      if (x.tuning && typeof x.tuning === "object")
        x.tuning = { groupGenres: false, ...x.tuning };
      if (typeof x.result?.key === "string") {
        const k = JSON.parse(x.result.key);
        if (k?.tuning)
          x.result.key = canonical({
            ...k,
            tuning: { groupGenres: false, ...k.tuning },
          });
      }
    }),
  // 5 → 6 (2026-12-31): the genre feature went, with its settings "genre" and "groupGenres".
  // A plan made with one of them on keeps it in its key, so the plan shows as out of date: no setting makes it now.
  // Its score had a genre cost, so its parts go too, and the app works them out again without it.
  (s) => {
    const drop = ({ genre: _, groupGenres: __, ...rest }: any) => rest;
    eachSetup(s, (x) => {
      if (x.tuning && typeof x.tuning === "object") x.tuning = drop(x.tuning);
      if (!x.result) return;
      delete x.result.rank;
      if (x.result.score) {
        delete x.result.score.offGenre;
        if (x.result.score.parts?.genre) delete x.result.score.parts;
        else delete x.result.score.parts?.genre;
      }
      if (typeof x.result.key === "string") {
        const k = JSON.parse(x.result.key);
        if (k?.tuning && !k.tuning.genre && !k.tuning.groupGenres)
          x.result.key = canonical({ ...k, tuning: drop(k.tuning) });
      }
    });
    // Copies of public BGG facts, under the name of each source that Snug tried.
    for (const k of [
      "snug-genres",
      "snug-genres-families",
      "snug-genres-traitor",
    ])
      s.removeItem(k);
  },
];

export const VERSION = steps.length;
/** Every key that holds, or held, the user's data. A backup before a migration copies all of them. */
export const KEYS = [
  "snug-config",
  "snug-tuning",
  "snug-result",
  "snug-saves",
  "snug-active",
  "snug-unsaved",
];

/**
 * Applies `fn` to every setup: the current configuration and each save.
 * Use it in steps, so that a change cannot miss the copies inside saves.
 */
export function eachSetup(s: Store, fn: (x: Setup) => void) {
  const read = (k: string) => JSON.parse(s.getItem(k) ?? "null");
  const live: Setup = {
    config: read("snug-config"),
    tuning: read("snug-tuning"),
    result: read("snug-result"),
  };
  fn(live);
  s.setItem("snug-config", JSON.stringify(live.config));
  s.setItem("snug-tuning", JSON.stringify(live.tuning));
  s.setItem("snug-result", JSON.stringify(live.result));
  const saves = read("snug-saves");
  if (Array.isArray(saves)) {
    saves.forEach(fn);
    s.setItem("snug-saves", JSON.stringify(saves));
  }
}

/**
 * Brings the saved data up to VERSION. Runs once at start, before the app reads anything.
 * Before it changes data, it keeps a copy under "snug-backup-v<old version>", so a bad step can be undone by hand.
 * Data from a newer version of the app (a newer tab, then an old cached page) is left alone.
 */
export function migrate(s: Store = localStorage) {
  const from = Number(s.getItem("snug-version") ?? 0);
  if (!(from < VERSION)) return;
  const has = KEYS.some((k) => s.getItem(k) !== null);
  if (has)
    s.setItem(
      `snug-backup-v${from}`,
      JSON.stringify(Object.fromEntries(KEYS.map((k) => [k, s.getItem(k)]))),
    );
  // A new browser has nothing to upgrade.
  if (has) for (let v = from; v < VERSION; v++) steps[v](s);
  s.setItem("snug-version", String(VERSION));
}
