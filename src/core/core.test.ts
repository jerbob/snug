import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  applyCollection,
  buildShelf,
  DEFAULT_SHELF,
  KALLAX,
  MY_RULES,
  myShelf,
  parseSizes,
  rulesFor,
  withGenres,
} from "./data";
import { formatGenres, genresOf, mechanicsOf, parseGenres } from "./bgg";
import { placeLeftovers, shortOutside } from "./pack";
import { algorithms } from "./algorithms";
import {
  checkBox,
  EACH_SHOWN,
  pileSteps,
  FEW_COST,
  gapCorners,
  genreSpread,
  HIDDEN_COST,
  offGenre,
  orientations,
  rankLayout,
  score,
  validate,
} from "./rules";
import type { Game, Placed } from "./types";

const shelf = myShelf();
const cube = shelf.cubes[0];
const rules = MY_RULES;
const box = (
  gameId: string,
  x: number,
  y: number,
  w: number,
  h: number,
  d: number,
): Placed => ({ gameId, cubeId: cube.id, x, y, w, h, d });

describe("stability (3D check on the floor plan)", () => {
  // A box with its lid out is only 7 cm deep. Werewolves Big Box is about 18.5 cm deep.
  const lidOut = box("lidOut", 0, 0, 30, 25, 7);
  const werewolves = box("werewolves", 0, 25, 13, 6.5, 18.5);

  it("rejects a deep box on a shallow lid-out box", () => {
    expect(
      checkBox(werewolves, [lidOut, werewolves], cube, rules),
    ).not.toBeNull();
  });

  it('reports "tips over" when only the center of gravity fails', () => {
    expect(
      checkBox(werewolves, [lidOut, werewolves], cube, {
        ...rules,
        minSupport: 0,
      }),
    ).toBe("tips over");
  });

  it("accepts the same box on a deep enough support", () => {
    const deep = { ...lidOut, d: 20 };
    expect(checkBox(werewolves, [deep, werewolves], cube, rules)).toBeNull();
  });

  it("lets a row of upright boxes of the same height carry a flat box", () => {
    const a = box("a", 0, 0, 5, 25, 25);
    const b = box("b", 5, 0, 5, 25, 25);
    const c = box("c", 10, 0, 5, 25, 25);
    const flat = box("flat", 0, 25, 15, 5, 25);
    expect(checkBox(flat, [a, b, c, flat], cube, rules)).toBeNull();
  });

  it("rejects a wide flat box on a narrow standing box", () => {
    const spine = box("spine", 10, 0, 7, 30, 30);
    const wide = box("wide", 5, 30, 15, 3, 25);
    expect(checkBox(wide, [spine, wide], cube, rules)).toBe(
      "sticks out past what it rests on",
    );
  });

  it("accepts a box across two stacks that span its width", () => {
    const a = box("a", 0, 0, 10, 20, 25);
    const b = box("b", 10, 0, 10, 20, 25);
    const across = box("across", 2, 20, 16, 5, 25);
    expect(checkBox(across, [a, b, across], cube, rules)).toBeNull();
  });

  it("does not count a slightly lower top as support (the box would rest lopsided)", () => {
    // A flat box on a thin, taller box and a wide box that is 4 mm lower.
    const tall = box("tall", 0, 0, 6, 18, 18);
    const lower = box("lower", 6, 0, 12, 17.6, 18);
    const top = box("top", 0, 18, 15, 4, 13); // lying flat
    // Only the thin box carries it, so it also sticks out sideways past its support.
    expect(checkBox(top, [tall, lower, top], cube, rules)).toBe(
      "sticks out past what it rests on",
    );
    const level = { ...lower, h: 18 };
    expect(checkBox(top, [tall, level, top], cube, rules)).toBeNull();
  });

  it("rejects a standing box on top of a standing box", () => {
    const lower = box("lower", 0, 0, 4, 18, 13); // standing, spine out
    const upper = box("upper", 0, 18, 4, 12, 9); // standing, spine out
    expect(checkBox(upper, [lower, upper], cube, rules)).toBe(
      "stands on a standing box",
    );
    const flat = box("flat", 0, 0, 20, 4, 13);
    const onFlat = { ...upper, y: 4 };
    expect(checkBox(onFlat, [flat, onFlat], cube, rules)).toBeNull();
  });

  it("rejects a box that sticks out too far at the back", () => {
    expect(checkBox(box("deep", 0, 0, 10, 10, 39 + 2.7), [], cube, rules)).toBe(
      "too deep",
    );
    expect(
      checkBox(box("ok", 0, 0, 10, 10, 39 + 2.5), [], cube, rules),
    ).toBeNull();
  });

  it("rejects overlapping boxes", () => {
    const a = box("a", 0, 0, 10, 10, 10);
    const b = box("b", 5, 0, 10, 10, 10);
    expect(checkBox(b, [a, b], cube, rules)).toBe("overlaps another box");
  });
});

describe("gap shape", () => {
  it("counts 0 corners for a full cube and 4 for an empty one", () => {
    expect(gapCorners(cube, [box("all", 0, 0, cube.w, cube.h, 30)])).toBe(0);
    expect(gapCorners(cube, [])).toBe(4);
  });

  it("counts 4 corners for a clean stack of full-width boxes with one gap on top", () => {
    const stack = [
      box("a", 0, 0, cube.w, 10, 30),
      box("b", 0, 10, cube.w, 10, 30),
    ];
    expect(gapCorners(cube, stack)).toBe(4);
  });

  it("counts more corners when a small box perches on top of a stack", () => {
    const stack = [box("a", 0, 0, 30, 20, 30)];
    const perched = [...stack, box("small", 10, 20, 15, 4, 10)];
    expect(gapCorners(cube, perched)).toBeGreaterThan(gapCorners(cube, stack));
  });
});

describe("score", () => {
  const main = shelf.cubes[0];
  const big = (z?: number): Placed => ({
    gameId: "big",
    cubeId: main.id,
    x: 0,
    y: 0,
    w: main.w,
    h: main.h,
    d: 7,
    z,
  });
  const at = (n: number, z?: number): Placed => ({
    gameId: `g${n}`,
    cubeId: main.id,
    x: n * (main.w / 3),
    y: 0,
    w: main.w / 3,
    h: main.h,
    d: 7,
    z,
  });

  it("costs a cube that shows only one game, at the same fill", () => {
    const one = score({ placed: [big()], unplaced: [] }, shelf, []);
    const three = score(
      { placed: [at(0), at(1), at(2)], unplaced: [] },
      shelf,
      [],
    );
    expect(one.fills[main.id]).toBeCloseTo(three.fills[main.id]);
    expect(three.quality[main.id] - one.quality[main.id]).toBeCloseTo(
      2 * FEW_COST + 2 * EACH_SHOWN,
    );
    expect(one.shown[main.id]).toBe(1);
  });

  it("costs games hidden in the back row, by the area of their front faces", () => {
    const front = [at(0), at(1), at(2)];
    const plain = score({ placed: front, unplaced: [] }, shelf, []);
    const behind = score(
      { placed: [...front, { ...big(10), gameId: "hid" }], unplaced: [] },
      shelf,
      [],
    );
    expect(behind.hidden).toBeCloseTo(1);
    expect(plain.value - behind.value).toBeCloseTo(HIDDEN_COST);
  });

  it("costs each game outside the main genre of its cube, and counts games of no known genre as nothing", () => {
    expect(
      offGenre([
        ["Party Game"],
        ["Party Game", "Family Game"],
        ["Strategy Game"],
        undefined,
      ]),
    ).toBe(1);
    // Blood on the Clocktower shares its game family with another Werewolf / Mafia game.
    expect(
      offGenre([
        ["Game: Werewolf / Mafia", "Components: Game Box Used In Play"],
        ["Game: Werewolf / Mafia"],
      ]),
    ).toBe(0);
    // Root is a war game and a strategy game: it shares a cube with strategy games at no cost.
    expect(
      offGenre([
        ["War Game", "Strategy Game"],
        ["Strategy Game"],
        ["Strategy Game"],
      ]),
    ).toBe(0);
    expect(offGenre([undefined, []])).toBe(0);
    const games: Game[] = withGenres(
      [0, 1, 2].map((n) => ({
        id: `g${n}`,
        name: `G${n}`,
        dims: [1, 1, 1],
        genres: [n < 2 ? "Party Game" : "Thematic"],
      })),
      {},
    );
    const layout = { placed: [at(0), at(1), at(2)], unplaced: [] };
    const off = score(layout, shelf, games, 0.01, { genre: 0.05 });
    expect(off.offGenre).toBe(1);
    expect(score(layout, shelf, games).value - off.value).toBeCloseTo(
      (0.05 / shelf.cubes.length) * 1.5,
    );
  });
});

describe("genres", () => {
  it("reads a BGG game's families, without blacklisted families or categories", () => {
    const xml = `<link type="boardgamefamily" id="68117" value="Components: Game Box Used In Play" />
      <link type="boardgamefamily" id="8374" value="Crowdfunding: Kickstarter" />
      <link type="boardgamefamily" id="2989" value="Game: Werewolf / Mafia" />
      <link type="boardgamefamily" id="78680" value="Misc: Made by Panda" />
      <link type="boardgamefamily" id="1" value="Digital Implementations: Tabletopia" />
      <link type="boardgamefamily" id="2" value="Theme: Horror" />
      <link type="boardgamefamily" id="3" value="Players: Two-Player Only Games" />
      <link type="boardgamefamily" id="4" value="Animals: Wolves" />
      <link type="boardgamefamily" id="5" value="Country: USA" />
      <link type="boardgamefamily" id="6" value="Creatures: Vampires" />
      <link type="boardgamecategory" id="1039" value="Bluffing" />
      <rank type="family" id="5498" name="partygames" friendlyname="Party Game Rank" value="2" />`;
    expect(genresOf(xml)).toEqual(["Game: Werewolf / Mafia"]);
  });

  it("adds the Traitor Game mechanism, and no other mechanism", () => {
    const xml = `<link type="boardgamemechanic" id="1" value="Traitor Game" />
      <link type="boardgamemechanic" id="2" value="Hand Management" />`;
    expect(mechanicsOf(xml)).toEqual(["Mechanism: Traitor Game"]);
  });

  it("stores family names that contain commas", () => {
    const families = [
      "Cities: Chicago (Illinois, USA)",
      "Game: Werewolf / Mafia",
    ];
    expect(parseGenres(formatGenres(families))).toEqual(families);
    // The old storage was a comma list. It is still read.
    expect(parseGenres("Deduction,Party Game")).toEqual([
      "Deduction",
      "Party Game",
    ]);
    // A list stored before the blacklist is filtered when it is read.
    expect(
      parseGenres(
        '["Game: Root","Components: Meeples","Digital Implementations: Tabletopia"]',
      ),
    ).toEqual(["Game: Root"]);
  });

  it("gives an expansion with no genres those of its base game", () => {
    const g = (id: string, more: Partial<Game> = {}): Game => ({
      id,
      name: id,
      dims: [1, 1, 1],
      ...more,
    });
    const out = withGenres(
      [
        g("1", { genres: ["Thematic"] }),
        g("2", { baseId: "1" }),
        g("3"),
        g("4"),
      ],
      { "4": ["Party Game"] },
    );
    expect(out.map((x) => x.genres)).toEqual([
      ["Thematic"],
      ["Thematic"],
      undefined,
      ["Party Game"],
    ]);
  });

  it("keeps every allowed family of a game, so a game counts in each of them", () => {
    const g = (id: string, genres: string[]): Game => ({
      id,
      name: id,
      dims: [1, 1, 1],
      genres,
    });
    const out = withGenres(
      [
        g("clocktower", [
          "Game: Werewolf / Mafia",
          "Components: Game Box Used In Play",
        ]),
        g("catan", [
          "Game: Catan",
          "Theme: Colonial",
          "Digital Implementations: Board Game Arena",
          "Players: Two-Player Only Games",
          "Animals: Cats",
        ]),
      ],
      {},
    );
    expect(out.map((x) => x.genres)).toEqual([
      ["Game: Werewolf / Mafia"],
      ["Game: Catan"],
    ]);
  });

  it("gives games that share a broad family the same group", () => {
    const g = (id: string, genres: string[]): Game => ({
      id,
      name: id,
      dims: [1, 1, 1],
      genres,
    });
    const out = withGenres(
      [
        g("clocktower", ["Game: Werewolf / Mafia"]),
        g("avalon", ["Game: The Resistance", "Game: Werewolf / Mafia"]),
        g("werewolves", ["Creatures: Vampires", "Game: Werewolf / Mafia"]),
      ],
      {},
    );
    expect(out.map((x) => x.group)).toEqual([
      "Mechanism: Traitor Game",
      "Mechanism: Traitor Game",
      "Mechanism: Traitor Game",
    ]);
  });

  it("prefers Game and Series families over other families for the group", () => {
    const g = (id: string, genres: string[]): Game => ({
      id,
      name: id,
      dims: [1, 1, 1],
      genres,
    });
    const out = withGenres(
      [
        g("root", ["Game: Root", "Mechanism: Tableau Building"]),
        g("clockwork", ["Game: Root"]),
        g("tableau", ["Mechanism: Tableau Building"]),
        g("series", ["Series: Tiny Epic", "Mechanism: Tableau Building"]),
      ],
      {},
    );
    expect(out.map((x) => x.group)).toEqual([
      "Game: Root",
      "Game: Root",
      "Mechanism: Tableau Building",
      "Series: Tiny Epic",
    ]);
  });

  it("groups Root with its expansions, and the social-deduction games together", () => {
    const games = withGenres(
      parseSizes(readFileSync("data/jerblob-sizes.tsv", "utf8")),
      {},
    );
    const groupOf = (name: string) => games.find((g) => g.name === name)?.group;
    const root = [
      "Root",
      "Root: The Clockwork Expansion",
      "Root: The Marauder Expansion",
      "Root: The Riverfolk Expansion",
      "Root: The Underworld Expansion",
    ].map(groupOf);
    expect(new Set(root).size).toBe(1);
    const social = [
      "Blood on the Clocktower",
      "Avalon: Big Box",
      "Werewolves Big Box",
      "Secret Hitler",
      "Saboteur: 20th Anniversary Edition",
    ].map(groupOf);
    expect(new Set(social).size).toBe(1);
  });

  it("keeps the social-deduction games together, and Root with its expansions", () => {
    const games = withGenres(
      applyCollection(
        parseSizes(readFileSync("data/jerblob-sizes.tsv", "utf8")),
        { edits: {}, added: [] },
      ),
      {},
    ).filter((g) => !g.excluded);
    const layout = algorithms.stacks.pack({
      games,
      shelf: myShelf(),
      rules: MY_RULES,
      seed: 16,
      iterations: 100,
      tidy: 0.045,
      weights: {},
      groupGenres: true,
    });
    const cubeOf = new Map(layout.placed.map((p) => [p.gameId, p.cubeId]));
    const cubes = (names: string[]) =>
      new Set(
        names.map((name) => cubeOf.get(games.find((g) => g.name === name)!.id)),
      );
    expect(
      cubes([
        "Blood on the Clocktower",
        "Avalon: Big Box",
        "Werewolves Big Box",
        "Secret Hitler",
        "Saboteur: 20th Anniversary Edition",
      ]).size,
    ).toBe(1);
    expect(
      cubes([
        "Root",
        "Root: The Clockwork Expansion",
        "Root: The Marauder Expansion",
        "Root: The Riverfolk Expansion",
        "Root: The Underworld Expansion",
      ]).size,
    ).toBe(1);
  });

  it("counts the extra cubes that a genre uses", () => {
    const games: Game[] = [
      {
        id: "a",
        name: "A",
        dims: [1, 1, 1],
        genres: ["Deduction", "Party Game"],
        group: "Deduction",
      },
      {
        id: "b",
        name: "B",
        dims: [1, 1, 1],
        genres: ["Deduction"],
        group: "Deduction",
      },
      {
        id: "c",
        name: "C",
        dims: [1, 1, 1],
        genres: ["Party Game"],
        group: "Party Game",
      },
    ];
    const at = (gameId: string, cubeId: string): Placed => ({
      gameId,
      cubeId,
      x: 0,
      y: 0,
      w: 1,
      h: 1,
      d: 1,
    });
    const split = {
      placed: [at("a", "c1"), at("b", "c2"), at("c", "c1")],
      unplaced: [],
    };
    const together = {
      placed: [at("a", "c1"), at("b", "c1"), at("c", "c1")],
      unplaced: [],
    };
    expect(genreSpread(split, games)).toBe(1);
    expect(genreSpread(together, games)).toBe(0);
    // Grouping comes before fill, and an unplaced game comes before both.
    expect(rankLayout(together, 4, true, games)).toBeGreaterThan(
      rankLayout(split, 5, true, games),
    );
    expect(
      rankLayout(
        { ...together, unplaced: [{ gameId: "x", reason: "no room left" }] },
        1000,
        true,
        games,
      ),
    ).toBeLessThan(rankLayout(split, 5, true, games));
  });

  it("the built-in collection has genres", () => {
    expect(
      withGenres(
        parseSizes(readFileSync("data/jerblob-sizes.tsv", "utf8")),
        {},
      ).filter((x) => x.genres).length,
    ).toBeGreaterThan(70);
  });
});

describe("setup", () => {
  it("builds the default shelf: 10 Kallax cubes", () => {
    expect(myShelf().cubes.map((c) => c.id)).toEqual([
      "top-r1c1",
      "top-r1c2",
      "main-r1c1",
      "main-r1c2",
      "main-r2c1",
      "main-r2c2",
      "main-r3c1",
      "main-r3c2",
      "main-r4c1",
      "main-r4c2",
    ]);
  });

  it("adds a unit with its own cube size", () => {
    const s = buildShelf({
      ...DEFAULT_SHELF,
      units: [
        ...DEFAULT_SHELF.units,
        {
          id: "x",
          name: "Small",
          rows: 1,
          cols: 1,
          cube: { ...KALLAX, w: 20 },
          stack: 1,
        },
      ],
    });
    expect(s.cubes).toHaveLength(11);
    expect(s.cubes[10]).toMatchObject({ id: "x-r1c1", w: 20 });
  });

  it("applies edits, excludes by default list, and adds custom games", () => {
    const imported = [
      { id: "1", name: "Chess", dims: [1, 1, 1] as [number, number, number] },
      {
        id: "297985",
        name: "Battle Line: Medieval",
        dims: [1, 2, 3] as [number, number, number],
      },
    ];
    const all = applyCollection(imported, {
      edits: { "1": { excluded: false } },
      added: [{ id: "c", name: "Mine", dims: [5, 5, 5] }],
    });
    expect(all.map((g) => [g.name, g.excluded])).toEqual([
      ["Chess", false],
      ["Battle Line: Medieval", false],
      ["Mine", false],
    ]);
    expect(all[1].dims).toEqual([7.2, 6.4, 10]); // the deck box
    expect(
      applyCollection(imported, { edits: {}, added: [] })[0].excluded,
    ).toBe(true);
  });
});

describe("shortOutside", () => {
  const row = (cubeId: string, carry = false): Placed[] => [
    { gameId: "short", cubeId, x: 0, y: 0, w: 5, h: 20, d: 20 },
    { gameId: "tall", cubeId, x: 5, y: 0, w: 5, h: 25, d: 20 },
    { gameId: "mid", cubeId, x: 10, y: 0, w: 5, h: 22, d: 20 },
    ...(carry
      ? [{ gameId: "lid", cubeId, x: 0, y: 20, w: 5, h: 2, d: 15 }]
      : []),
  ];
  const order = (placed: Placed[]) =>
    placed
      .filter((p) => p.y === 0)
      .sort((a, b) => a.x - b.x)
      .map((p) => p.gameId);

  it("puts the shortest box at the outer side: right in a right cube, left in a left cube", () => {
    expect(
      order(
        shortOutside({ placed: row("main-r1c2"), unplaced: [] }, shelf, rules)
          .placed,
      ),
    ).toEqual(["tall", "mid", "short"]);
    expect(
      order(
        shortOutside({ placed: row("main-r1c1"), unplaced: [] }, shelf, rules)
          .placed,
      ),
    ).toEqual(["short", "mid", "tall"]);
  });

  it("moves a pile as one, and a short box standing on a flat box", () => {
    // Right cube: a short standing box at the left, then a flat box with a short standing box and a tall one on it.
    const id = "main-r1c2";
    const placed: Placed[] = [
      { gameId: "hitler", cubeId: id, x: 0, y: 0, w: 5, h: 15, d: 20 },
      { gameId: "flat", cubeId: id, x: 5, y: 0, w: 28, h: 6, d: 30 },
      { gameId: "rafter", cubeId: id, x: 5, y: 6, w: 3, h: 11, d: 6 },
      { gameId: "tall", cubeId: id, x: 8, y: 6, w: 6, h: 27, d: 20 },
    ];
    const out = shortOutside({ placed, unplaced: [] }, shelf, rules).placed;
    const x = (g: string) => out.find((p) => p.gameId === g)!.x;
    expect([x("flat"), x("tall"), x("rafter"), x("hitler")]).toEqual([
      0, 0, 6, 28,
    ]);
    expect(validate({ placed: out, unplaced: [] }, shelf, rules)).toEqual([]);
  });

  it("puts a box flush against a neighbor that reaches over its base, even with a gap too small to see", () => {
    // The screenshot: Monikers (10.11 cm) on My Favourite Things (10.01 cm) reaches 1 mm over Galaxy Trucker.
    // Secret Hitler on Galaxy Trucker goes to the inner side (left, in a right cube), flush against Monikers.
    const id = "main-r2c2";
    const placed: Placed[] = [
      {
        gameId: "gloomhaven",
        cubeId: id,
        x: 0,
        y: 0,
        w: 29.21,
        h: 19.05,
        d: 40.64,
      },
      {
        gameId: "favourite",
        cubeId: id,
        x: 0,
        y: 19.05,
        w: 10.01,
        h: 7.01,
        d: 15.01,
      },
      {
        gameId: "trucker",
        cubeId: id,
        x: 10.01,
        y: 19.05,
        w: 19,
        h: 6.5,
        d: 27.51,
      },
      {
        gameId: "monikers",
        cubeId: id,
        x: 0,
        y: 26.06,
        w: 10.11,
        h: 6.3,
        d: 11.1,
      },
      {
        gameId: "hitler",
        cubeId: id,
        x: 13.77,
        y: 25.55,
        w: 15.24,
        h: 5.41,
        d: 38.1,
      },
    ];
    const out = shortOutside({ placed, unplaced: [] }, shelf, rules).placed;
    expect(out.find((p) => p.gameId === "hitler")!.x).toBeCloseTo(10.11, 6);
    expect(validate({ placed: out, unplaced: [] }, shelf, rules)).toEqual([]);
  });

  it("between piles of the same height, puts the order where a family touches first", () => {
    // The screenshot: Riverfolk (a Root expansion) stands beside Quoridor. On Quoridor: Onitama, then Root with
    // Tiny Epic Mechs across it. Both piles reach 29 cm, so only the family decides: Root goes next to Riverfolk.
    const id = "main-r1c2";
    const placed: Placed[] = [
      { gameId: "riverfolk", cubeId: id, x: 0, y: 0, w: 5, h: 29, d: 22 },
      { gameId: "quoridor", cubeId: id, x: 5, y: 0, w: 27, h: 6, d: 27 },
      { gameId: "onitama", cubeId: id, x: 5, y: 6, w: 8, h: 23, d: 20 },
      { gameId: "root", cubeId: id, x: 13, y: 6, w: 7, h: 20, d: 22 },
      { gameId: "mechs", cubeId: id, x: 13, y: 26, w: 7, h: 3, d: 12 },
    ];
    const games = [
      { id: "root", name: "Root", dims: [22, 20, 7] },
      { id: "riverfolk", name: "Riverfolk", dims: [22, 29, 5], baseId: "root" },
      { id: "quoridor", name: "Quoridor", dims: [27, 27, 6] },
      { id: "onitama", name: "Onitama", dims: [8, 23, 20] },
      { id: "mechs", name: "Mechs", dims: [7, 3, 12] },
    ] as Game[];
    const out = shortOutside(
      { placed, unplaced: [] },
      shelf,
      rules,
      games,
    ).placed;
    const at = (g: string) => out.find((p) => p.gameId === g)!;
    const [r, f] = [at("root"), at("riverfolk")];
    expect(
      Math.abs(r.x - (f.x + f.w)) < 0.1 || Math.abs(f.x - (r.x + r.w)) < 0.1,
    ).toBe(true);
    expect(validate({ placed: out, unplaced: [] }, shelf, rules)).toEqual([]);
  });

  it("puts an expansion next to its base game in a stack of flat boxes", () => {
    // The stack in the screenshot, bottom up: Dunwich (an Arkham expansion), Arcs, Arkham, Children of Blood (Arkham).
    const id = "main-r1c2";
    const placed: Placed[] = [
      { gameId: "dunwich", cubeId: id, x: 0, y: 0, w: 29.4, h: 8, d: 25 },
      { gameId: "arcs", cubeId: id, x: 0, y: 8, w: 29, h: 7, d: 22.5 },
      { gameId: "arkham", cubeId: id, x: 0, y: 15, w: 29.2, h: 7.6, d: 25 },
      { gameId: "children", cubeId: id, x: 0, y: 22.6, w: 23, h: 9.4, d: 16 },
    ];
    const games = [
      { id: "arkham", name: "Arkham", dims: [29.2, 25, 7.6] },
      { id: "arcs", name: "Arcs", dims: [29, 22.5, 7] },
      { id: "dunwich", name: "Dunwich", dims: [29.4, 25, 8], baseId: "arkham" },
      {
        id: "children",
        name: "Children",
        dims: [23, 16, 9.4],
        baseId: "arkham",
      },
    ] as Game[];
    const out = shortOutside(
      { placed, unplaced: [] },
      shelf,
      rules,
      games,
    ).placed;
    const fromBottom = [...out].sort((a, b) => a.y - b.y).map((p) => p.gameId);
    expect(fromBottom).toEqual(["arcs", "dunwich", "arkham", "children"]);
    expect(validate({ placed: out, unplaced: [] }, shelf, rules)).toEqual([]);
    // Without games, nothing moves up or down.
    expect(
      shortOutside({ placed, unplaced: [] }, shelf, rules).placed.map(
        (p) => p.y,
      ),
    ).toEqual([0, 8, 15, 22.6]);
  });
});

describe("shortOutside on real cases", () => {
  const run = (
    cubeId: string,
    boxes: [string, number, number, number, number, number][],
  ) => {
    const placed: Placed[] = boxes.map(([gameId, x, y, w, h, d]) => ({
      gameId,
      cubeId,
      x,
      y,
      w,
      h,
      d,
    }));
    expect(validate({ placed, unplaced: [] }, shelf, rules)).toEqual([]);
    const out = shortOutside({ placed, unplaced: [] }, shelf, rules);
    expect(validate(out, shelf, rules)).toEqual([]);
    return (g: string) => out.placed.find((p) => p.gameId === g)!.x;
  };

  it("right cube: moves the Dunwich pile inward, joins piles that Focus bridges, and slides Deep Sea Adventure against Startups", () => {
    const x = run("main-r1c2", [
      ["drowned", 0, 0, 20, 20, 7.5],
      ["monikers", 0, 20, 11.1, 6.3, 10.1],
      ["startups", 0, 26.3, 11, 6.3, 3.4],
      ["focus", 11.1, 20, 11.7, 4.1, 11.7],
      ["flip7", 11.1, 24.1, 10.5, 3.8, 10.5],
      ["courtisans", 11.1, 27.9, 10.5, 4.5, 10.5],
      ["dunwichExp", 20, 0, 4, 20, 20],
      ["campaign", 24, 0, 8, 29.4, 25.3],
      ["deepSea", 24, 29.4, 6, 3.5, 11],
    ]);
    expect([
      x("campaign"),
      x("deepSea"),
      x("drowned"),
      x("dunwichExp"),
    ]).toEqual([0, 2, 8, 28]);
  });

  it("left cube: moves the short Just One to the left of the Quoridor pile", () => {
    const x = run("main-r1c1", [
      ["quoridor", 0, 0, 28, 6, 28],
      ["tsuro", 0, 6, 5.3, 24, 24],
      ["onitama", 5.3, 6, 9.5, 27, 9.5],
      ["deepRegrets", 14.8, 6, 7, 27, 19],
      ["carcassonne", 21.8, 6, 6, 25, 20],
      ["justOne", 28, 0, 5, 23, 16],
    ]);
    // Flush to the inner (right) wall: 0.5 cm free at the left wall. Tsuro closes the 2 mm gap next to Just One.
    [
      [x("justOne"), 0.5],
      [x("quoridor"), 5.5],
      [x("tsuro"), 5.5],
    ].forEach(([got, want]) => expect(got).toBeCloseTo(want));
  });

  it("left cube: the stacks on Bomb Busters go by height, shortest outside, with a straight inner edge", () => {
    const x = run("main-r1c1", [
      ["tsuro", 0.2, 0, 5.3, 24, 24],
      ["quoridor", 5.5, 0, 28, 6, 28],
      ["bombBusters", 6.5, 6, 27, 5, 27],
      ["codenames", 6.5, 11, 5, 16.2, 23.2],
      ["galaxyTrucker", 11.8, 11, 6.5, 19, 27.5],
      ["secretHitler", 18.3, 11, 15.2, 5.4, 38.1],
      ["childrenOfBlood", 18.3, 16.4, 9.4, 16, 23],
      ["decrypto", 28.5, 16.4, 5, 16, 23],
    ]);
    // Bomb Busters keeps a straight edge with Quoridor at the inner (right) wall, so it leaves 1 cm by Tsuro.
    // Only the height of each stack counts: Codenames (27.2 cm), then Galaxy Trucker (30 cm), then the
    // Secret Hitler stack (32.4 cm), from the outer (left) side in, the last flush at the inner wall.
    expect(x("bombBusters") + 27).toBeCloseTo(33.5);
    expect(x("codenames")).toBeLessThan(x("galaxyTrucker"));
    expect(x("galaxyTrucker") + 6.5).toBeCloseTo(x("secretHitler"));
    expect(x("secretHitler") + 15.2).toBeCloseTo(33.5);
  });

  it("right cube: My Favourite Things closes the gap to Battle Line; left cube: Avalon goes inside, shorter UNO outside", () => {
    const x = run("main-r1c2", [
      ["mississippi", 0, 0, 29.7, 7.1, 29.7],
      ["lotr", 0, 7.1, 21.9, 4, 10.4],
      ["monikers", 21.9, 7.1, 6.3, 11.1, 10.1],
      ["favourite", 0, 11.1, 15, 7, 10],
      ["battleLine", 15.7, 11.1, 6.2, 7, 7.2],
    ]);
    expect(x("favourite") + 15).toBeCloseTo(x("battleLine"));
    const y = run("main-r1c1", [
      ["arkham", 0, 0, 29.2, 7.6, 25.4],
      ["avalon", 0, 7.6, 20, 4.5, 20],
      ["uno", 20, 7.6, 9.5, 3.8, 11.8],
    ]);
    expect(y("uno")).toBeLessThan(y("avalon"));
    expect(y("avalon") + 20).toBeCloseTo(y("arkham") + 29.2);
  });

  it("left cube: a standing box shorter than a stack of flat boxes goes outside; a taller one goes inside", () => {
    const x = run("main-r1c1", [
      ["clockwork", 0.2, 0, 5.3, 29, 22.5],
      ["quoridor", 5.5, 0, 28, 6, 28],
      ["bombBusters", 5.5, 6, 27, 5, 27],
      ["arkham", 5.5, 11, 25.3, 8, 29.4],
      ["onitama", 5.5, 19, 9.5, 9.5, 27],
      ["children", 15, 19, 16, 9.4, 23],
      ["codenames", 15, 28.4, 16.2, 5, 23.2],
    ]);
    // Clockwork (29 cm) is shorter than the stack on Quoridor (33.4 cm): it stays outside, on the left.
    expect(x("clockwork")).toBeCloseTo(0.2);
    expect(x("quoridor")).toBeCloseTo(5.5);
    const b = run("main-r1c1", [
      ["battleship", 0.1, 0, 6.4, 26.7, 40],
      ["bombBusters", 6.5, 0, 27, 5, 27],
      ["sheriff", 6.5, 5, 26, 8.5, 26],
      ["decrypto", 6.5, 13.5, 23, 5, 16],
      ["children", 6.5, 18.5, 23, 9.4, 16],
      ["justOne", 6.5, 27.9, 23, 5, 16],
    ]);
    // Battleship (26.7 cm) is shorter than the stack on Bomb Busters (32.9 cm).
    expect(b("battleship")).toBeCloseTo(0.1);
    const y = run("main-r1c1", [
      ["collectors", 0.3, 0, 11.7, 33.3, 36.6],
      ["parks", 12, 0, 21.5, 6, 21.5],
      ["poetry", 12, 6, 20.2, 8, 13],
    ]);
    expect(y("collectors")).toBeCloseTo(33.5 - 11.7);
  });

  it("left cube: Lord of the Rings and Clockwork, shorter than the Root stack, go outside (the screenshot)", () => {
    const x = run("main-r2c1", [
      ["puertoRico", 2, 0, 31.5, 5.59, 22.61],
      ["root", 1.7, 5.59, 22.5, 7.01, 29.01],
      ["riverfolk", 1.7, 12.6, 22.5, 5.11, 29.01],
      ["underworld", 1.7, 17.71, 22.5, 5.51, 29.01],
      ["marauder", 1.7, 23.22, 22.5, 5, 29.01],
      ["focus", 2, 28.22, 11.71, 4.09, 11.71],
      ["flip7", 13.71, 28.22, 10.49, 3.81, 15.01],
      ["clockwork", 24.2, 5.59, 5.31, 22.5, 29.01],
      ["lotr", 29.51, 5.59, 3.99, 21.89, 10.39],
    ]);
    // From the outer (left) side in: Lord of the Rings (27.5 cm), Clockwork (28.1 cm), then the Root stack (32.3 cm).
    expect(x("lotr")).toBeLessThan(x("clockwork"));
    expect(x("clockwork")).toBeLessThan(x("root"));
  });

  it("left cube: a standing box as tall as a stack of flat boxes goes inside, with the flat boxes flush against it", () => {
    // The screenshots: Escape the Dark Castle beside Tsuro and the Root expansions, on Root; and The Collector's Box
    // beside a stack on Parks, in the top unit. The heights tie, so the uneven ends of the flat boxes go to the outer wall.
    const x = run("main-r2c1", [
      ["focus", 0.4, 0, 4.09, 11.71, 11.71],
      ["root", 4.49, 0, 29.01, 7.01, 22.5],
      ["castle", 4.49, 7.01, 5, 26.01, 24.99],
      ["tsuro", 9.5, 7.01, 24, 5.31, 24],
      ["riverfolk", 9.5, 12.32, 22.5, 5.11, 29.01],
      ["underworld", 9.5, 17.43, 22.5, 5.51, 29.01],
      ["marauder", 9.5, 22.94, 22.5, 5, 29.01],
      ["clockwork", 9.5, 27.94, 22.5, 5.31, 29.01],
    ]);
    expect(x("castle")).toBeGreaterThan(x("tsuro"));
    expect(x("riverfolk") + 22.5).toBeCloseTo(x("castle"));
    expect(x("tsuro") + 24).toBeCloseTo(x("castle"));
    const y = run("top-r1c1", [
      ["collectors", 0.3, 0, 11.71, 33.3, 36.6],
      ["parks", 12.01, 0, 21.49, 5.99, 21.49],
      ["boss", 12.01, 5.99, 21.29, 3.81, 12.7],
      ["poetry", 12.01, 9.8, 20.19, 8, 13],
      ["spots", 12.01, 17.81, 17.78, 5.08, 12.7],
      ["crew", 12.01, 22.89, 18.01, 3.99, 13],
      ["moreCards", 12.01, 26.88, 17.48, 6.35, 7.37],
    ]);
    expect(y("collectors")).toBeGreaterThan(y("parks"));
    for (const g of ["parks", "boss", "poetry", "spots", "crew", "moreCards"])
      expect(
        y(g) +
          (
            {
              parks: 21.49,
              boss: 21.29,
              poetry: 20.19,
              spots: 17.78,
              crew: 18.01,
              moreCards: 17.48,
            } as Record<string, number>
          )[g],
      ).toBeCloseTo(y("collectors"));
  });

  it("right cube: a stack of flat boxes keeps a straight edge at the inner (left) wall, even with slots by a standing box", () => {
    // The screenshot: the stack on Modern Art stepped in from the left wall (0.9, 1.4, 1.9 cm), flush against Galaxy Trucker.
    const x = run("top-r1c2", [
      ["modernArt", 0, 0, 24.89, 5.08, 24.89],
      ["tsuro", 0.89, 5.08, 24, 5.31, 24],
      ["battleship", 1.39, 10.39, 23.5, 4.5, 16],
      ["justOne", 1.88, 14.89, 23.01, 5, 16],
      ["decrypto", 1.88, 19.89, 23.01, 5, 16],
      ["avalon", 1.88, 24.89, 19.99, 4.5, 19.99],
      ["lotr", 1.88, 29.39, 10.39, 3.99, 21.89],
      ["uno", 12.27, 29.39, 9.53, 3.81, 11.76],
      ["trucker", 24.89, 0, 6.5, 27.51, 19],
      ["rafter", 24.89, 27.51, 6.35, 3.3, 10.92],
    ]);
    for (const g of [
      "modernArt",
      "tsuro",
      "battleship",
      "justOne",
      "decrypto",
      "avalon",
    ])
      expect(x(g)).toBeCloseTo(0);
  });

  it("left cube: a pile of flat boxes lines up on the right, toward the middle of the unit", () => {
    const x = run("main-r1c1", [
      ["quacks", 0, 0, 30, 5, 30],
      ["mysterium", 0, 5, 29, 6, 29],
      ["terraforming", 0, 11, 28, 5, 28],
      ["castle", 0, 16, 24, 4, 24],
    ]);
    for (const [g, w] of [
      ["quacks", 30],
      ["mysterium", 29],
      ["terraforming", 28],
      ["castle", 24],
    ] as const)
      expect(x(g) + w).toBeCloseTo(33.5);
  });
});

describe("orientations", () => {
  it("removes duplicates and puts the largest front face first", () => {
    expect(orientations([10, 10, 10])).toHaveLength(1);
    const os = orientations([30, 30, 7]);
    expect(os).toHaveLength(3);
    expect(os[0].w * os[0].h).toBe(900);
  });
});

describe("algorithms on the real collection", () => {
  const games = applyCollection(
    parseSizes(readFileSync("data/jerblob-sizes.tsv", "utf8")),
    { edits: {}, added: [] },
  ).filter((g) => !g.excluded);

  it("reads the games and links expansions to base games", () => {
    expect(games.length).toBeGreaterThan(60);
    expect(
      games.find((g) => g.name === "Root: The Underworld Expansion")?.baseId,
    ).toBe("237182");
    expect(
      games.find((g) => g.name === "Catan: 5-6 Player Expansion")?.baseId,
    ).toBe("13");
  });

  for (const [key, { pack }] of Object.entries(algorithms)) {
    it(`${key} returns a valid layout with every game placed once or listed as unplaced`, () => {
      const layout = pack({
        games,
        shelf,
        rules,
        seed: 1,
        iterations: 30,
        tidy: 0.01,
      });
      expect(validate(layout, shelf, rules)).toEqual([]);
      const ids = [
        ...layout.placed.map((p) => p.gameId),
        ...layout.unplaced.map((u) => u.gameId),
      ].sort();
      expect(ids).toEqual(games.map((g) => g.id).sort());
      const s = score(layout, shelf, games);
      expect(s.avgFill).toBeGreaterThan(0);
      // The breakdown in the side panel adds up to the score, with every weight on.
      const t = score(layout, shelf, games, 0.03, {
        steps: 0.02,
        together: 0.2,
        hidden: 0.1,
        genre: 0.05,
      });
      expect(Object.values(t.parts!).reduce((a, b) => a + b)).toBeCloseTo(
        t.value,
        9,
      );
    });
  }

  it("stacks keeps pinned games in their cubes", () => {
    // The first game in the last cube, and the last 3 games in the first cube.
    const [first, last] = [
      shelf.cubes[0].id,
      shelf.cubes[shelf.cubes.length - 1].id,
    ];
    const pinned = games.map((g, i) =>
      i === 0
        ? { ...g, cube: last }
        : i >= games.length - 3
          ? { ...g, cube: first }
          : g,
    );
    const layout = algorithms.stacks.pack({
      games: pinned,
      shelf,
      rules,
      seed: 1,
      iterations: 1000,
      tidy: 0.03,
    });
    expect(validate(layout, shelf, rules)).toEqual([]);
    const cubeOf = new Map(layout.placed.map((p) => [p.gameId, p.cubeId]));
    for (const g of pinned) if (g.cube) expect(cubeOf.get(g.id)).toBe(g.cube);
  }, 60000);

  it("stacks places every game, some in the back row", () => {
    const layout = algorithms.stacks.pack({
      games,
      shelf,
      rules,
      seed: 1,
      iterations: 1000,
      tidy: 0.03,
    });
    expect(validate(layout, shelf, rules)).toEqual([]);
    expect(layout.unplaced.map((u) => u.gameId)).toEqual([]);
  }, 60000);
});

it("a favourite stays out of the back row", () => {
  const config = {
    units: [
      {
        id: "u",
        name: "One",
        rows: 1,
        cols: 1,
        cube: { w: 10, h: 10, d: 10 },
        stack: 0,
      },
    ],
    standHeight: 0,
    wallGap: 0,
  };
  const shelf = buildShelf(config);
  const games: Game[] = [
    { id: "fav", name: "Favourite", dims: [10, 10, 5], favourite: true },
    { id: "normal", name: "Normal", dims: [10, 10, 5] },
  ];
  const full: Placed = {
    gameId: "full",
    cubeId: "u-r1c1",
    x: 0,
    y: 0,
    w: 10,
    h: 10,
    d: 5,
  };
  const out = placeLeftovers(
    {
      placed: [full],
      unplaced: [
        { gameId: "fav", reason: "no room left" },
        { gameId: "normal", reason: "no room left" },
      ],
    },
    shelf,
    games,
    rulesFor(config),
  );
  expect(out.placed.find((p) => p.gameId === "normal")?.z).toBeGreaterThan(0);
  expect(out.placed.some((p) => p.gameId === "fav")).toBe(false);
  expect(out.unplaced.map((u) => u.gameId)).toEqual(["fav"]);
});

it("a collection read from BGG replaces the built-in one and skips its edits", () => {
  const builtIn = parseSizes(readFileSync("data/jerblob-sizes.tsv", "utf8"));
  const tsv =
    "bgg_id\tname\tsize_in\tbase_id\tversions_with_size\tcolor\n297985\tBattle Line: Medieval\t10x10x1\t\t1/1\t";
  const games = applyCollection(builtIn, {
    edits: {},
    added: [],
    bgg: { user: "someone", tsv, missing: [] },
  });
  // One game, with its BGG size in cm, not the built-in hand edit (a deck box).
  expect(games.map((g) => [g.name, g.dims, g.excluded])).toEqual([
    ["Battle Line: Medieval", [25.4, 25.4, 2.54], false],
  ]);
  // Without bgg, the built-in collection and its edits apply.
  expect(
    applyCollection(builtIn, { edits: {}, added: [] }).find(
      (g) => g.id === "297985",
    )!.dims,
  ).toEqual([7.2, 6.4, 10]);
});

it("keeps a favourite on an imported game and on an added game", () => {
  const builtIn = parseSizes(readFileSync("data/jerblob-sizes.tsv", "utf8"));
  const out = applyCollection(builtIn, {
    edits: { "240980": { favourite: true } },
    added: [
      {
        id: "custom-1",
        name: "My favourite",
        dims: [30, 30, 7],
        favourite: true,
      },
    ],
  });
  expect(out.find((g) => g.id === "240980")!.favourite).toBe(true);
  expect(out.find((g) => g.id === "custom-1")!.favourite).toBe(true);
});

it("pileSteps counts the sides of a pile where the boxes on top stop short", () => {
  const box = (x: number, y: number, w: number, h: number): Placed => ({
    gameId: `${x},${y}`,
    cubeId: "c",
    x,
    y,
    w,
    h,
    d: 20,
  });
  // Three boxes of one width: no steps. A tower that narrows on both sides: 2 steps per box that carries.
  expect(
    pileSteps([box(0, 0, 30, 5), box(0, 5, 30, 5), box(0, 10, 30, 5)]),
  ).toBe(0);
  expect(
    pileSteps([box(0, 0, 30, 5), box(2, 5, 26, 5), box(4, 10, 22, 5)]),
  ).toBe(4);
  // Two boxes side by side on one box, flush with both of its sides: no steps. Less than 1 cm short: no step.
  expect(
    pileSteps([box(0, 0, 30, 5), box(0, 5, 12, 8), box(12, 5, 18, 3)]),
  ).toBe(0);
  expect(pileSteps([box(0, 0, 30, 5), box(0.5, 5, 29, 5)])).toBe(0);
});

it('lines a pile up on its new base after "families touch" restacks it', () => {
  // A Kallax 1×2, left cube: the inner side is on the right. The Collector's Box stands on the right.
  // More Cards Box 1 (an expansion of Poetry for Neanderthals) starts on top, apart from its base game.
  const cfg = {
    overflowCubeId: "main-r4c2",
    standHeight: 0,
    wallGap: 2.6,
    units: [
      {
        cols: 2,
        cube: { d: 39, h: 33.5, w: 33.5 },
        id: "top",
        name: "Kallax 1×2",
        rows: 1,
        stack: 0,
      },
    ],
  };
  const shelf = buildShelf(cfg),
    rules = { ...rulesFor(cfg), minSupport: 0.7, minSupportVolume: 0.3 };
  const B = [
    ["collector", 21.7906, 0, 11.7094, 33.2994, 36.6014],
    ["parks", 0.3022, 0, 21.4884, 5.9944, 21.4884],
    ["poetry", 1.5976, 5.9944, 20.193, 8.001, 13.0048],
    ["scout", 1.5976, 13.9954, 11.0998, 3.7084, 6.604],
    ["rafter", 1.5976, 17.7038, 10.922, 6.35, 3.302],
    ["more", 1.5976, 24.0538, 17.4752, 7.366, 6.35],
  ] as const;
  const placed = B.map(([gameId, x, y, w, h, d]) => ({
    gameId,
    cubeId: shelf.cubes[0].id,
    x,
    y,
    w,
    h,
    d,
  }));
  const games = B.map(([id]) => ({
    id,
    name: id,
    dims: [1, 1, 1] as [number, number, number],
    baseId: id === "more" ? "poetry" : undefined,
  }));
  const out = shortOutside(
    { placed, unplaced: [] },
    shelf,
    rules,
    games,
  ).placed;
  const at = (id: string) => out.find((p) => p.gameId === id)!;
  expect(at("more").y).toBeCloseTo(at("poetry").y + at("poetry").h); // the family touches
  // Every box in the pile ends flush against The Collector's Box, on the inner side.
  for (const id of ["parks", "poetry", "more", "scout", "rafter"])
    expect(at(id).x + at(id).w).toBeCloseTo(at("collector").x, 1);
});
