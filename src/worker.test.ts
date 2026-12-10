import { expect, it, vi } from "vitest";
import { BggBudget } from "./worker";

it("BggBudget allows 600 BGG requests an hour and 3000 a day, for the whole site", async () => {
  const store = new Map<string, unknown>();
  const budget = new BggBudget({
    storage: {
      get: async <T>(k: string) => store.get(k) as T,
      put: async (k, v) => void store.set(k, v),
    },
  });
  const take = async () => (await budget.fetch()).status;
  vi.useFakeTimers({ now: 0 });
  for (let i = 0; i < 600; i++) expect(await take()).toBe(200);
  expect(await take()).toBe(429); // the 601st in one hour
  // Each hour, 600 more, until the day's 3000 are used.
  let ok = 600;
  for (let h = 1; h < 24; h++) {
    vi.setSystemTime(h * 3600_000);
    while ((await take()) === 200) ok++;
  }
  expect(ok).toBe(3000);
  // A day after the first requests, they no longer count.
  vi.setSystemTime(24 * 3600_000 + 1);
  expect(await take()).toBe(200);
  vi.useRealTimers();
});
