import tsv from "../../data/jerblob-sizes.tsv?raw";
import { useEffect, useState } from "react";
import {
  type CollectionConfig,
  DEFAULT_SHELF,
  parseSizes,
  type ShelfConfig,
} from "../core/data";

/** Every game from the BGG import, before the user's edits. */
export const imported = parseSizes(tsv);

export interface Config {
  collection: CollectionConfig;
  shelf: ShelfConfig;
}

export const DEFAULT_CONFIG: Config = {
  collection: { edits: {}, added: [] },
  shelf: DEFAULT_SHELF,
};

const KEY = "snug-config";

// ponytail: kept in this browser only (localStorage). Games and shelves move between devices as text (Saves > Plan as text); settings and saves do not.
function load(): Config {
  try {
    const saved = JSON.parse(
      localStorage.getItem(KEY) ?? "null",
    ) as Config | null;
    return saved?.collection && Array.isArray(saved?.shelf?.units)
      ? saved
      : DEFAULT_CONFIG;
  } catch {
    return DEFAULT_CONFIG;
  }
}

/** The user's setup, saved in this browser. */
export function useConfig() {
  const [config, setConfig] = useState(load);
  useEffect(() => {
    localStorage.setItem(KEY, JSON.stringify(config));
  }, [config]);
  return [config, setConfig] as const;
}

/** Settings as text with sorted keys, and without values that mean the same as none (a shift of 0), to compare two settings. */
export const canonical = (v: unknown) =>
  JSON.stringify(v, (key, x) =>
    key === "shift" && !x
      ? undefined
      : x && typeof x === "object" && !Array.isArray(x)
        ? Object.fromEntries(
            Object.entries(x).sort(([a], [b]) => a.localeCompare(b)),
          )
        : x,
  );

/** Score weights, stability rules and search settings, in the units the side panel shows (mostly %). */
export interface Tuning {
  tidy: number;
  worst: number;
  minShown: number;
  few: number;
  hidden: number;
  together: number;
  each: number;
  steps: number;
  support: number;
  supportWeight: number;
  seed: number;
  iterations: number;
}
// The user's settings on 2026-12-09, after the final touches kept a straight edge toward the middle. Seed 16 made the plan they liked.
export const DEFAULT_TUNING: Tuning = {
  tidy: 4.5,
  worst: 0.5,
  minShown: 4,
  few: 5,
  hidden: 8,
  together: 20,
  each: 3,
  steps: 3.5,
  support: 70,
  supportWeight: 30,
  seed: 16,
  iterations: 10000,
};

/** The side panel settings, saved in this browser. Settings added later get their defaults. */
export const useTuning = () =>
  useStored<Tuning>("snug-tuning", DEFAULT_TUNING, (t) => ({
    ...DEFAULT_TUNING,
    ...t,
  }));

/** A count with its noun, singular for 1: "1 game", "2 games". */
export const count = (n: number, noun: string) =>
  `${n} ${noun}${n === 1 ? "" : "s"}`;

/** A value kept in this browser under `key`. A bad or missing value gives `fallback`. */
export function useStored<T>(
  key: string,
  fallback: T,
  read: (saved: T) => T = (x) => x,
) {
  const [v, setV] = useState<T>(() => {
    try {
      const s = localStorage.getItem(key);
      return s ? read(JSON.parse(s)) : fallback;
    } catch {
      return fallback;
    }
  });
  useEffect(() => {
    localStorage.setItem(key, JSON.stringify(v));
  }, [key, v]);
  return [v, setV] as const;
}

/** A named copy of the games, the shelves, the settings and the plan, to come back to later. */
export interface Save<R> {
  name: string;
  at: number;
  config: Config;
  tuning: Tuning;
  result: R | null;
}
