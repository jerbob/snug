import { describe, expect, it } from "vitest";
import { DEFAULT_SHELF } from "./data";
import { readPlan, writePlan } from "./text";

const known = [
  {
    id: "1",
    name: "Wingspan",
    dims: [29.6, 29.6, 7.1] as [number, number, number],
  },
];

describe("plan as text", () => {
  it("reads games, fills a size by name, links an expansion, and keeps the shelf when none is given", () => {
    const text =
      'Here you go:\n```json\n{"snug":1,"games":[{"name":"wingspan"},{"name":"Oceania","size":[22,22,5],"expands":"Wingspan"},{"name":"Mystery"}]}\n```';
    const r = readPlan(text, known, DEFAULT_SHELF);
    expect(r.shelf).toEqual(DEFAULT_SHELF);
    expect(r.missing).toEqual(["Mystery"]);
    expect(r.collection.added.map((g) => [g.name, g.dims, g.baseId])).toEqual([
      ["wingspan", [29.6, 29.6, 7.1], undefined],
      ["Oceania", [22, 22, 5], "text-1"],
    ]);
  });

  it("reads its own output back", () => {
    const shelf = {
      ...DEFAULT_SHELF,
      units: [{ ...DEFAULT_SHELF.units[1], id: "u1" }],
    };
    const games = [
      {
        id: "266192",
        name: "Wingspan",
        dims: [29.6, 29.6, 7.1] as [number, number, number],
      },
      {
        id: "c",
        name: "Oceania",
        dims: [22, 22, 5] as [number, number, number],
        baseId: "266192",
        excluded: true,
        cube: "u1-r2c1",
      },
    ];
    const r = readPlan(writePlan(shelf, games), [], DEFAULT_SHELF);
    expect(r.shelf).toEqual(shelf);
    expect(r.collection.added).toEqual([
      games[0],
      { ...games[1], id: "text-2" },
    ]);
  });

  it("refuses text it cannot use, in plain English", () => {
    expect(() => readPlan("hello", [], DEFAULT_SHELF)).toThrow(
      "not a Snug plan",
    );
    expect(() =>
      readPlan(
        '{"snug":1,"games":[{"name":"A","size":[1,2]}]}',
        [],
        DEFAULT_SHELF,
      ),
    ).toThrow('"size"');
    expect(() =>
      readPlan(
        '{"snug":1,"games":[{"name":"A","size":[1,2,3],"cube":{"row":9,"col":1}}]}',
        [],
        DEFAULT_SHELF,
      ),
    ).toThrow('"cube"');
    expect(() =>
      readPlan(
        '{"snug":1,"shelves":[{"rows":0,"cols":2}],"games":[]}',
        [],
        DEFAULT_SHELF,
      ),
    ).toThrow("rows");
  });
});

describe("places in a plan", () => {
  it("puts games where the plan says: exact places, and piles from the left", () => {
    const r = readPlan(
      JSON.stringify({
        snug: 1,
        shelves: [{ rows: 1, cols: 1 }],
        games: [
          {
            name: "Exact",
            size: [10, 20, 5],
            cube: { row: 1, col: 1 },
            at: { x: 1, y: 2, w: 20, h: 5, d: 10 },
          },
          {
            name: "Top",
            size: [30, 30, 7],
            cube: { row: 1, col: 1 },
            pile: 1,
            level: 2,
          },
          {
            name: "Bottom",
            size: [20, 29, 6],
            cube: { row: 1, col: 1 },
            pile: 1,
            level: 1,
          },
          {
            name: "Book",
            size: [25, 31, 4],
            cube: { row: 1, col: 1 },
            pile: 2,
            upright: true,
          },
          {
            name: "Long side deep",
            size: [25, 31, 4],
            cube: { row: 1, col: 1 },
            pile: 3,
            upright: true,
            long: "deep",
          },
          {
            name: "Face out",
            size: [25, 31, 4],
            cube: { row: 1, col: 1 },
            pile: 4,
            thin: "deep",
          },
          { name: "Loose", size: [10, 10, 10] },
        ],
      }),
      [],
      DEFAULT_SHELF,
    );
    const at = Object.fromEntries(
      r.placed.map((p) => [
        r.collection.added.find((g) => g.id === p.gameId)!.name,
        [p.x, p.y, p.w, p.h, p.d],
      ]),
    );
    expect(at).toEqual({
      Exact: [1, 2, 20, 5, 10],
      Bottom: [0, 0, 29, 6, 20],
      Top: [0, 6, 30, 7, 30],
      Book: [30, 0, 4, 31, 25],
      "Long side deep": [34, 0, 4, 25, 31],
      "Face out": [38, 0, 25, 31, 4],
    });
  });
});

describe("fitting a plan", async () => {
  const { fitPlan } = await import("./pack");
  const { buildShelf, rulesFor, applyCollection } = await import("./data");
  const { checkBox } = await import("./rules");
  it("turns or moves boxes that do not fit, and keeps the ones that do", () => {
    // Two flat piles of 20 cm boxes side by side: 40 cm, in a 33.5 cm cube.
    const r = readPlan(
      JSON.stringify({
        snug: 1,
        shelves: [{ rows: 1, cols: 1 }],
        games: [
          { name: "A", size: [20, 25, 5], cube: { row: 1, col: 1 }, pile: 1 },
          { name: "B", size: [20, 25, 5], cube: { row: 1, col: 1 }, pile: 2 },
        ],
      }),
      [],
      DEFAULT_SHELF,
    );
    const shelf = buildShelf(r.shelf),
      rules = rulesFor(r.shelf);
    const out = fitPlan(
      r.placed,
      shelf,
      applyCollection([], r.collection),
      rules,
    );
    expect(out.unplaced).toEqual([]);
    const a = out.placed.find((p) => p.gameId === r.placed[0].gameId)!;
    expect([a.x, a.y]).toEqual([0, 0]);
    for (const p of out.placed)
      expect(
        checkBox(
          p,
          out.placed.filter((b) => !b.z),
          shelf.cubes[0],
          rules,
        ) ?? "",
      ).not.toMatch(/outside|overlaps|floats/);
  });
});

describe("plan in a link", async () => {
  const { planLink, readLink, shortPlan, longPlan } = await import("./link");
  // The game store knows Arcs (code 7): its common size, and one edition with another size.
  const store = [
    {
      id: "359871",
      name: "Arcs",
      common: "8.86x11.42x2.76",
      editions: [{ id: "77", size: "9.00x12.00x3.00" }],
      code: 7,
    },
  ];
  const lookup = async (q: { ids?: string[]; codes?: number[] }) =>
    store.filter((k) => q.ids?.includes(k.id) || q.codes?.includes(k.code));
  const plan = {
    snug: 1,
    standHeight: 10,
    wallGap: 2.6,
    shelves: [
      { name: "Top, small", rows: 1, cols: 2, cube: [33.5, 37, 42] },
      { rows: 4, cols: 2 },
    ],
    games: [
      {
        name: "Arcs",
        size: [22.5, 29, 7],
        bggId: "359871",
        favourite: true,
        cube: { shelf: 2, row: 4, col: 1 },
        at: { x: 0, y: 0, w: 29, h: 7, d: 22.5 },
      },
      {
        name: "On top",
        size: [22.9, 30.5, 7.6],
        bggId: "359871",
        cube: { shelf: 2, row: 4, col: 1 },
        at: { x: 0, y: 7, w: 30.5, h: 7.6, d: 22.9 },
        expands: "Arcs",
      },
      {
        name: "Behind",
        size: [10, 20, 5],
        cube: { shelf: 2, row: 4, col: 1 },
        at: { x: 3.5, y: 0, z: 22.9, w: 5, h: 20, d: 10 },
      },
      {
        name: "Pile bottom",
        size: [10, 20, 5],
        cube: { shelf: 1, row: 1, col: 1 },
        pile: 2,
        level: 1,
        thin: "across",
        long: "deep",
      },
      {
        name: "Pile top",
        size: [10, 20, 5],
        cube: { shelf: 1, row: 1, col: 1 },
        pile: 2,
        level: 2,
        thin: "across",
        long: "deep",
      },
      { name: "Own game", size: [30, 30, 7], color: "#11aa33", excluded: true },
      {
        name: "Unknown to the store",
        size: [10, 15, 3],
        bggId: "42",
        expands: "Not here",
      },
    ],
  };
  const byName = (p: { games: { name: string }[] }) =>
    Object.fromEntries(p.games.map((g) => [g.name, g]));

  it("reads back what it writes, in a tiny link", async () => {
    const link = await planLink(JSON.stringify(plan), lookup);
    expect(link).toMatch(/\/#z=/);
    const back = JSON.parse((await readLink(new URL(link).hash, lookup))!);
    expect(back.shelves).toEqual(plan.shelves);
    expect([back.standHeight, back.wallGap]).toEqual([10, 2.6]);
    expect(byName(back)).toEqual(byName(plan));
    expect(link.length).toBeLessThan(260);
  });

  it("keeps names and sizes in the link when the store does not answer", async () => {
    const one = {
      snug: 1,
      games: [{ name: "Arcs", size: [22.5, 29, 7], bggId: "359871" }],
    };
    const link = await planLink(JSON.stringify(one), async () => {
      throw new Error("down");
    });
    expect(
      JSON.parse((await readLink(new URL(link).hash, lookup))!).games,
    ).toEqual(one.games);
  });

  it("reads older links and hand-written JSON links", async () => {
    const old = {
      snug: 1,
      games: [
        {
          name: "Arcs",
          size: [22.5, 29, 7],
          bggId: "359871",
          favourite: true,
          cube: { shelf: 1, row: 1, col: 1 },
          pile: 1,
          level: 1,
          thin: "up",
        },
      ],
    };
    expect(
      JSON.parse(await longPlan(shortPlan(old as never, store), lookup)).games,
    ).toEqual(old.games);
    expect(
      await readLink("#plan=" + encodeURIComponent('{"snug":1}'), lookup),
    ).toBe('{"snug":1}');
    expect(await readLink("#main-r1c1", lookup)).toBeNull();
  });
});
