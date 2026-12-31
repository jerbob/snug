import { expect, it } from "vitest";
import { canonical } from "./config";
import { eachSetup, migrate, VERSION } from "./migrate";

const store = (init: Record<string, unknown> = {}) => {
  const m = new Map(
    Object.entries(init).map(([k, v]) => [k, JSON.stringify(v)]),
  );
  return {
    m,
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
  };
};

it("upgrades old data to the current version, and keeps a backup first", () => {
  const s = store({ "snug-tuning": { tidy: 3 } });
  migrate(s);
  expect(s.getItem("snug-version")).toBe(String(VERSION));
  expect(JSON.parse(s.getItem("snug-backup-v0")!)["snug-tuning"]).toBe(
    '{"tidy":3}',
  );
  expect(JSON.parse(s.getItem("snug-tuning")!).tidy).toBe(3);
});

it("leaves a new browser and newer data alone", () => {
  const fresh = store();
  migrate(fresh);
  expect([...fresh.m.keys()]).toEqual(["snug-version"]);
  const newer = store({ "snug-version": VERSION + 1, "snug-tuning": { x: 1 } });
  migrate(newer);
  expect(newer.getItem("snug-version")).toBe(String(VERSION + 1));
});

it("reaches the current configuration and every save", () => {
  const s = store({
    "snug-tuning": { tidy: 1 },
    "snug-saves": [{ tuning: { tidy: 1 } }, { tuning: { tidy: 1 } }],
  });
  eachSetup(s, (x) => {
    x.tuning.tidy = 2;
  });
  expect(
    [s.getItem("snug-tuning"), s.getItem("snug-saves")].join(),
  ).not.toContain('"tidy":1');
});

it("version 2: keeps an unsaved configuration that is not on the page as a save, and drops the old keys", () => {
  const old = (tidy: number) => ({
    "snug-version": 1,
    "snug-config": { a: 1 },
    "snug-tuning": { tidy: 3 },
    "snug-active": 5,
    "snug-saves": [
      { name: "Mine", at: 5, config: { a: 1 }, tuning: { tidy: 3 } },
    ],
    "snug-unsaved": {
      name: "Unsaved configuration",
      at: 6,
      config: { a: 1 },
      tuning: { tidy },
    },
  });
  const kept = store(old(1));
  migrate(kept);
  expect(
    JSON.parse(kept.getItem("snug-saves")!).map(
      (x: { name: string }) => x.name,
    ),
  ).toEqual(["Unsaved configuration", "Mine"]);
  expect([kept.getItem("snug-active"), kept.getItem("snug-unsaved")]).toEqual([
    null,
    null,
  ]);
  // The unsaved configuration is the page: nothing to keep.
  const same = store(old(3));
  migrate(same);
  expect(JSON.parse(same.getItem("snug-saves")!)).toHaveLength(1);
});

it("version 3: adds steps = 0 to each tuning and to the tuning in each plan key, so plans stay up to date", () => {
  // Version 2 data: no "steps" anywhere.
  const key = canonical({
    config: { shelf: 1 },
    tuning: { tidy: 3, seed: 0, iterations: 0 },
  });
  const s = store({
    "snug-version": 2,
    "snug-tuning": { tidy: 3, seed: 1, iterations: 10000 },
    "snug-result": { key, layout: {} },
    "snug-saves": [
      { name: "A", tuning: { tidy: 1 }, result: { key, layout: {} } },
      { name: "B", tuning: { tidy: 2 }, result: null },
    ],
  });
  migrate(s);
  const tuning = JSON.parse(s.getItem("snug-tuning")!),
    saves = JSON.parse(s.getItem("snug-saves")!);
  expect([
    tuning.steps,
    tuning.tidy,
    saves[0].tuning.steps,
    saves[1].tuning.steps,
  ]).toEqual([0, 3, 0, 0]);
  // The key now matches the app's key for the same settings, which includes the later settings too.
  const now = canonical({
    config: { shelf: 1 },
    tuning: {
      tidy: 3,
      seed: 0,
      iterations: 0,
      steps: 0,
    },
  });
  expect([
    JSON.parse(s.getItem("snug-result")!).key,
    saves[0].result.key,
  ]).toEqual([now, now]);
  expect(saves[1].result).toBe(null);
});

it("version 4: the genre setting of version 4 is gone from each tuning, and from the key of a plan that did not use it", () => {
  const key = canonical({
    config: { shelf: 1 },
    tuning: { tidy: 3, steps: 2, seed: 0, iterations: 0 },
  });
  const s = store({
    "snug-version": 3,
    "snug-tuning": { tidy: 3, steps: 2 },
    "snug-result": { key, layout: {} },
    "snug-saves": [{ name: "A", tuning: { tidy: 1, genre: 4 }, result: null }],
  });
  migrate(s);
  expect(JSON.parse(s.getItem("snug-tuning")!).genre).toBe(undefined);
  expect(JSON.parse(s.getItem("snug-saves")!)[0].tuning.genre).toBe(undefined);
  expect(JSON.parse(s.getItem("snug-result")!).key).toBe(
    canonical({
      config: { shelf: 1 },
      tuning: {
        tidy: 3,
        steps: 2,
        seed: 0,
        iterations: 0,
      },
    }),
  );
});

it("version 6: removes the genre settings, and a plan that used them shows as out of date", () => {
  const tuning = { tidy: 3, genre: 0, groupGenres: false, seed: 0 };
  const setup = (on: object) => ({
    tuning: { ...tuning, ...on },
    result: {
      key: canonical({ config: { shelf: 1 }, tuning: { ...tuning, ...on } }),
      layout: {},
      rank: 1,
      score: {
        value: 1,
        offGenre: 0,
        parts: { fill: 1, genre: "genre" in on ? -0.1 : 0 },
      },
    },
  });
  const plain = setup({});
  const s = store({
    "snug-version": 5,
    "snug-tuning": plain.tuning,
    "snug-result": plain.result,
    "snug-saves": [setup({ genre: 5 }), setup({ groupGenres: true })],
    "snug-genres-traitor": { "1": ["Game: Root"] },
  });
  migrate(s);
  const now = canonical({ config: { shelf: 1 }, tuning: { tidy: 3, seed: 0 } });
  expect(JSON.parse(s.getItem("snug-tuning")!)).toEqual({ tidy: 3, seed: 0 });
  expect(JSON.parse(s.getItem("snug-result")!)).toEqual({
    key: now,
    layout: {},
    score: { value: 1, parts: { fill: 1 } },
  });
  const saves = JSON.parse(s.getItem("snug-saves")!);
  for (const x of saves) {
    expect(x.tuning).toEqual({ tidy: 3, seed: 0 });
    expect(x.result.key).not.toBe(now);
  }
  expect(saves[0].result.score.parts).toBe(undefined);
  expect(s.getItem("snug-genres-traitor")).toBe(null);
});
