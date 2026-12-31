// Six ways to put board games in genres, all from the facts in bgg.json. Run: node research/genres/approaches.ts
// It prints how well each one agrees with Jeremiah's piles, and writes labels.json for plans.ts and the demo page.
import { readFileSync, writeFileSync } from "node:fs";

export interface G {
  id: string;
  name: string;
  mine: boolean;
  base?: string;
  min: number;
  max: number;
  time: number;
  weight: number;
  rated: number;
  categories: string[];
  mechanics: string[];
  families: string[];
  domains: string[];
}
const all: G[] = JSON.parse(readFileSync("research/genres/bgg.json", "utf8"));
const byId = new Map(all.map((g) => [g.id, g]));
const isBase = (g: G) => !g.base || !byId.has(g.base);
export const mine = all.filter((g) => g.mine && isBase(g));
export const rootOf = (g: G): G => (isBase(g) ? g : rootOf(byId.get(g.base!)!));

/** Jeremiah's own piles, from the chat: the only ground truth. */
const PILES: Record<string, string[]> = {
  Party: ["Wavelength", "Just One", "Decrypto", "Herd Mentality"],
  "Social deduction": [
    "Blood on the Clocktower",
    "Saboteur: 20th Anniversary Edition",
    "Avalon: Big Box",
    "Secret Hitler",
  ],
  Abstract: ["Onitama", "Tsuro", "Quoridor"],
  "Card games": ["The Gang", "The Crew: Mission Deep Sea", "SCOUT"],
  Strategy: ["Wingspan", "Root"],
};
/** The reference shelf: well-known games that Claude sorted by hand, by the meaning of Jeremiah's piles. Family and Adventure are guesses. */
const REFERENCE: Record<string, string[]> = {
  Party:
    "Codenames|Codenames: Pictures|Codenames: Duet|Telestrations|Dixit|Dixit: Odyssey|Exploding Kittens|Taboo|Apples to Apples|Cards Against Humanity|Cranium|Time's Up!|Pictionary|Concept|So Clover!|Scattergories|Balderdash|Wits & Wagers|Say Anything|Monikers|Jungle Speed|Spot it!|Happy Salmon".split(
      "|",
    ),
  "Social deduction":
    "Two Rooms and a Boom|Deception: Murder in Hong Kong|Spyfall|Werewords|BANG! The Dice Game|One Night Ultimate Werewolf|Ultimate Werewolf: Ultimate Edition|The Resistance|Werewolf|A Fake Artist Goes to New York|Mascarade|Battlestar Galactica: The Board Game|Unfathomable|Shadows over Camelot|Cockroach Poker".split(
      "|",
    ),
  Abstract:
    "Azul|Santorini|Go|Checkers|Connect Four|Blokus|Hey, That's My Fish!|YINSH|TZAAR|Othello|Quarto|Tak|Abalone|Chinese Checkers|Ingenious|Kalah|The Duke|Patchwork".split(
      "|",
    ),
  "Card games":
    "Lost Cities|Jaipur|Skull King|Sushi Go!|Sushi Go Party!|Hanabi|Fantasy Realms|Hearts|No Thanks!|Take 5|Wizard|Tichu|Bohnanza|Arboretum|Red7|Schotten Totten|Phase 10|Regicide|Sea Salt & Paper|Coloretto|Parade|For Sale".split(
      "|",
    ),
  Strategy:
    "Scythe|Brass: Birmingham|Twilight Imperium: Fourth Edition|Gaia Project|Through the Ages: A New Story of Civilization|Twilight Struggle|Power Grid|Agricola|Le Havre|Race for the Galaxy|Stone Age|Lords of Waterdeep|Five Tribes: The Djinns of Naqala|Great Western Trail|Everdell|Lorenzo il Magnifico|Barrage|Lost Ruins of Arnak|Dune: Imperium|Ark Nova|Acquire|Tigris & Euphrates|Caylus|Steam|Hansa Teutonica|Dominant Species|Eclipse: New Dawn for the Galaxy|The Castles of Burgundy|Caverna: The Cave Farmers|Terra Mystica|Concordia|Tzolk'in: The Mayan Calendar|Kemet|Russian Railroads|Istanbul|Inis|Orléans|Blood Rage|The Voyages of Marco Polo|Food Chain Magnate|Viticulture Essential Edition|On Mars|Clans of Caledonia|Architects of the West Kingdom|Maracaibo|Dominion|Dune".split(
      "|",
    ),
  Family:
    "Ticket to Ride|Ticket to Ride: Europe|Pandemic|Forbidden Island|Forbidden Desert|Kingdomino|Colt Express|King of Tokyo|Cascadia|Photosynthesis|Flamme Rouge|Heat: Pedal to the Metal|That's Pretty Clever!|Railroad Ink: Deep Blue Edition|Takenoko|Camel Up|Diamant|Can't Stop|Survive: Escape from Atlantis!|Jamaica|Magic Maze|Machi Koro|Clue|Yahtzee|Tiny Towns|Small World|Splendor|Rhino Hero".split(
      "|",
    ),
  Adventure:
    "Gloomhaven: Jaws of the Lion|Frosthaven|Mansions of Madness: Second Edition|The Lord of the Rings: Journeys in Middle-Earth|Star Wars: Imperial Assault|Kingdom Death: Monster|Betrayal at House on the Hill|Arkham Horror|Mage Knight Board Game|Chronicles of Crime|T.I.M.E Stories|Too Many Bones|Dead of Winter: A Crossroads Game|Firefly: The Game|Space Hulk (Third Edition)|HeroQuest|Eldritch Horror|Zombicide|Sleeping Gods|Nemesis|Legendary: A Marvel Deck Building Game|Marvel Champions: The Card Game|Mechs vs. Minions".split(
      "|",
    ),
};
const GENRES = Object.keys(REFERENCE);
const refs = Object.entries(REFERENCE).flatMap(([genre, names]) =>
  names.map((n) => ({ genre, g: all.find((g) => g.name === n && !g.mine)! })),
);
const missing = Object.values(REFERENCE)
  .flat()
  .filter((n) => !all.some((g) => g.name === n && !g.mine));
if (missing.length) throw new Error(`Not in bgg.json: ${missing.join(", ")}`);
const truth = Object.entries(PILES).flatMap(([p, names]) =>
  names.map((n) => ({ pile: p, g: mine.find((g) => g.name === n)! })),
);
if (truth.some((t) => !t.g))
  throw new Error("A pile names a game that is not in the collection.");

type Sort = (g: G) => string;
const has = (g: G, ...xs: string[]) =>
  xs.some((x) => g.categories.includes(x) || g.mechanics.includes(x));

// 1. BGG families: the feature that was removed from Snug, as it was.
const NOT =
  /^(?:Misc|Crowdfunding|Digital Implementations|Components|Theme|Players|Animals|Country|Creatures)(?::|$)/i;
const fam = (g: G) => [
  ...g.families.filter((f) => !NOT.test(f)),
  ...(g.mechanics.includes("Traitor Game") ? ["Mechanism: Traitor Game"] : []),
];
const nFam = new Map<string, number>();
for (const g of all)
  if (g.mine) for (const f of fam(g)) nFam.set(f, (nFam.get(f) ?? 0) + 1);
const families: Sort = (g) => {
  const f = fam(g);
  if (
    f.includes("Mechanism: Traitor Game") ||
    f.includes("Game: Werewolf / Mafia")
  )
    return "Mechanism: Traitor Game";
  const p = (x: string) =>
    x.startsWith("Game:") ? 3 : x.startsWith("Series:") ? 2 : 1;
  return f.length
    ? f.reduce((a, b) =>
        p(b) !== p(a)
          ? p(b) > p(a)
            ? b
            : a
          : nFam.get(b)! > nFam.get(a)!
            ? b
            : a,
      )
    : `No family: ${g.name}`;
};

// 2. BGG subdomain: the list where voters rank the game best.
const DOMAIN: Record<string, string> = {
  "Party Game": "Party",
  "Abstract Game": "Abstract",
  "Strategy Game": "Strategy",
  "War Game": "Strategy",
  "Family Game": "Family",
  "Children's Game": "Family",
  Thematic: "Adventure",
  Customizable: "Card games",
};
const subdomain: Sort = (g) => DOMAIN[g.domains[0]] ?? "No subdomain";

// 3. Weight and time only: how big an evening is it? A common way to sort shelves.
const heaviness: Sort = (g) =>
  g.weight < 1.5
    ? "Light"
    : g.weight < 2.2
      ? "Medium"
      : g.weight < 3
        ? "Medium-heavy"
        : "Heavy";

// 4. Rules, in order. The first that fits wins.
const RULES: [string, string, (g: G) => boolean][] = [
  [
    "Social deduction",
    "hidden roles, a traitor, or bluffing with votes",
    (g) =>
      has(g, "Hidden Roles", "Traitor Game") ||
      (has(g, "Bluffing") && has(g, "Voting")),
  ],
  [
    "Abstract",
    "BGG calls it abstract",
    (g) => has(g, "Abstract Strategy") || g.domains[0] === "Abstract Game",
  ],
  [
    "Adventure",
    "a story, a campaign or a role to play, against the game",
    (g) =>
      has(
        g,
        "Cooperative Game",
        "Solo / Solitaire Game",
        "Scenario / Mission / Campaign Game",
      ) &&
      has(
        g,
        "Role Playing",
        "Storytelling",
        "Narrative Choice / Paragraph",
        "Adventure",
        "Horror",
        "Miniatures",
      ) &&
      (g.domains.includes("Thematic") || g.domains.includes("Customizable")),
  ],
  [
    "Party",
    "on BGG's party list, or a word game",
    (g) =>
      g.domains[0] === "Party Game" ||
      has(g, "Word Game") ||
      (!g.domains.length && has(g, "Party Game")),
  ],
  [
    "Card games",
    "a card game of 45 minutes or less, lighter than 2.3",
    (g) =>
      has(g, "Card Game", "Trick-taking", "Ladder Climbing") &&
      g.time <= 45 &&
      g.weight < 2.3,
  ],
  ["Strategy", "weight 2.2 or more", (g) => g.weight >= 2.2],
  ["Family", "everything else", () => true],
];
const rules: Sort = (g) => RULES.find(([, , f]) => f(g))![0];

// Features for 5 and 6: categories, mechanics and subdomains as yes/no, with weight, time and players in steps.
const feats = (g: G) => [
  ...g.categories,
  ...g.mechanics,
  ...g.domains.map((d) => `BGG list: ${d}`),
  ...[1.5, 2, 2.5, 3].filter((w) => g.weight >= w).map((w) => `Weight ${w}+`),
  ...[30, 60, 90].filter((t) => g.time > t).map((t) => `Over ${t} min`),
  ...[6, 8].filter((n) => g.max >= n).map((n) => `${n}+ players`),
  ...(g.max === 2 ? ["2 players only"] : []),
];
const df = new Map<string, number>();
for (const g of all)
  for (const f of new Set(feats(g))) df.set(f, (df.get(f) ?? 0) + 1);
const vocab = [...df].filter(([, n]) => n >= 4).map(([f]) => f);
const at = new Map(vocab.map((f, i) => [f, i]));

// 5. Clusters: average-link clustering of the user's own games by shared features. Nobody names the piles.
const vec = (g: G) => {
  const v = new Map<number, number>();
  for (const f of feats(g))
    if (at.has(f)) v.set(at.get(f)!, Math.log(all.length / df.get(f)!));
  const n = Math.hypot(...v.values()) || 1;
  for (const [k, x] of v) v.set(k, x / n);
  return v;
};
const cos = (a: Map<number, number>, b: Map<number, number>) =>
  [...a].reduce((s, [k, x]) => s + x * (b.get(k) ?? 0), 0);
function cluster(games: G[], k: number): Sort {
  const v = games.map(vec);
  // Ward linkage on unit vectors: average linkage leaves one big pile and many single games.
  let c = games.map((_, i) => ({ m: [i], c: v[i] }));
  const cost = (a: (typeof c)[0], b: (typeof c)[0]) => {
    const keys = new Set([...a.c.keys(), ...b.c.keys()]);
    let d = 0;
    for (const x of keys) d += ((a.c.get(x) ?? 0) - (b.c.get(x) ?? 0)) ** 2;
    return (d * a.m.length * b.m.length) / (a.m.length + b.m.length);
  };
  while (c.length > k) {
    let best = [Infinity, 0, 1];
    for (let i = 0; i < c.length; i++)
      for (let j = i + 1; j < c.length; j++) {
        const d = cost(c[i], c[j]);
        if (d < best[0]) best = [d, i, j];
      }
    const [, i, j] = best,
      a = c[i],
      b = c[j],
      n = a.m.length + b.m.length;
    const m = new Map<number, number>();
    for (const x of new Set([...a.c.keys(), ...b.c.keys()]))
      m.set(
        x,
        ((a.c.get(x) ?? 0) * a.m.length + (b.c.get(x) ?? 0) * b.m.length) / n,
      );
    c = [
      ...c.filter((_, x) => x !== i && x !== j),
      { m: [...a.m, ...b.m], c: m },
    ];
  }
  const label = new Map<string, string>();
  for (const x of c) {
    // The name: the features that the pile has more than the rest of the collection.
    const top = [...x.c]
      .map(([f, w]) => [vocab[f], w] as const)
      .sort((a, b) => b[1] - a[1])
      .filter(([f]) => !/^(BGG list|Weight|Over|\d)/.test(f))
      .slice(0, 2)
      .map(([f]) => f);
    for (const i of x.m) label.set(games[i].id, top.join(" + "));
  }
  return (g) => label.get(g.id)!;
}

// 6. Learned weights: softmax regression on the reference shelf. Every feature adds or takes points for each genre.
function learn(data: { g: G; genre: string }[]) {
  const X = data.map((d) =>
    feats(d.g)
      .map((f) => at.get(f))
      .filter((i) => i !== undefined),
  );
  const W = GENRES.map(() => new Float64Array(vocab.length + 1));
  const n = GENRES.map((x) => data.filter((d) => d.genre === x).length);
  const probs = (x: number[]) => {
    const s = W.map((w) => x.reduce((a, i) => a + w[i], w[vocab.length]));
    const m = Math.max(...s),
      e = s.map((v) => Math.exp(v - m)),
      t = e.reduce((a, b) => a + b);
    return e.map((v) => v / t);
  };
  for (let step = 0; step < 600; step++) {
    const grad = GENRES.map(() => new Float64Array(vocab.length + 1));
    X.forEach((x, r) => {
      const p = probs(x),
        y = GENRES.indexOf(data[r].genre),
        w = data.length / (GENRES.length * n[y]);
      p.forEach((v, k) => {
        const e = w * (v - (k === y ? 1 : 0));
        for (const i of x) grad[k][i] += e;
        grad[k][vocab.length] += e;
      });
    });
    W.forEach((w, k) => {
      for (let i = 0; i < w.length; i++)
        w[i] -=
          0.5 *
          (grad[k][i] / data.length + (i < vocab.length ? 0.01 * w[i] : 0));
    });
  }
  return {
    W,
    probs: (g: G) =>
      probs(
        feats(g)
          .map((f) => at.get(f))
          .filter((i) => i !== undefined),
      ),
  };
}
const model = learn(refs);
const top = (p: number[]) => GENRES[p.indexOf(Math.max(...p))];
const learned: Sort = (g) => top(model.probs(g));

const APPROACHES: Record<string, Sort> = {
  families,
  subdomain,
  heaviness,
  clusters: cluster(mine, 8),
  rules,
  learned,
};

// Agreement: for each pair of sorted games, does the approach also keep them together, or also keep them apart?
export function pairs(label: Sort, t: { g: G; pile: string }[]) {
  let split = 0,
    mixed = 0,
    together = 0,
    apart = 0;
  for (let i = 0; i < t.length; i++)
    for (let j = i + 1; j < t.length; j++) {
      const a = t[i].pile === t[j].pile,
        b = label(t[i].g) === label(t[j].g);
      if (a) {
        together++;
        if (!b) split++;
      } else {
        apart++;
        if (b) mixed++;
      }
    }
  return { split, together, mixed, apart };
}
const refAcc = (f: Sort) =>
  refs.filter((r) => f(r.g) === r.genre).length / refs.length;
// Leave out a fifth of the reference shelf at a time, so the learned weights never see the games that they are tested on.
const folds = [0, 1, 2, 3, 4].map((k) => {
  const m = learn(refs.filter((_, i) => i % 5 !== k));
  return refs
    .filter((_, i) => i % 5 === k)
    .filter((r) => top(m.probs(r.g)) === r.genre).length;
});

for (const [k, f] of Object.entries(APPROACHES)) {
  const p = pairs(f, truth),
    sizes = new Map<string, number>();
  for (const g of mine) sizes.set(f(g), (sizes.get(f(g)) ?? 0) + 1);
  console.log(
    `${k.padEnd(10)} splits ${p.split}/${p.together}  mixes ${p.mixed}/${p.apart}  piles ${sizes.size}  single ${[...sizes.values()].filter((n) => n === 1).length}  reference ${k === "learned" ? ((100 * folds.reduce((a, b) => a + b)) / refs.length).toFixed(0) : ["rules", "subdomain"].includes(k) ? (100 * refAcc(f)).toFixed(0) : "-"}%`,
  );
}
for (const k of ["clusters", "rules", "learned"]) {
  console.log(`\n== ${k}`);
  const by = Map.groupBy(mine, APPROACHES[k]);
  for (const [l, gs] of by)
    console.log(`${l}: ${gs.map((g) => g.name.split(":")[0]).join(", ")}`);
}
console.log(
  "\n== wrong on the truth",
  ["rules", "learned", "subdomain"].map(
    (k) =>
      k +
      ": " +
      truth
        .filter((t) => APPROACHES[k](t.g) !== t.pile)
        .map((t) => t.g.name + "→" + APPROACHES[k](t.g))
        .join(", "),
  ),
);
console.log(
  "rules wrong on reference:",
  refs
    .filter((r) => rules(r.g) !== r.genre)
    .map((r) => `${r.g.name}: ${r.genre}→${rules(r.g)}`)
    .join("; "),
);

const short = (n: string) =>
  n.replace(
    / \(Second Edition\)|: 20th Anniversary Edition|: 2nd Edition|: Big Box| Big Box|: Classics/,
    "",
  );
writeFileSync(
  "research/genres/labels.json",
  JSON.stringify(
    {
      genres: GENRES,
      rules: RULES.map(([g, why]) => [g, why]),
      weights: Object.fromEntries(
        GENRES.map((g, k) => [
          g,
          vocab
            .map((f, i) => [f, +model.W[k][i].toFixed(2)] as const)
            .sort((a, b) => b[1] - a[1])
            .slice(0, 6),
        ]),
      ),
      reference: {
        n: refs.length,
        rules: refAcc(rules),
        subdomain: refAcc(subdomain),
        learned: folds.reduce((a, b) => a + b) / refs.length,
      },
      games: mine.map((g) => ({
        id: g.id,
        name: short(g.name),
        weight: +g.weight.toFixed(1),
        time: g.time,
        max: g.max,
        pile: truth.find((t) => t.g === g)?.pile,
        probs: model.probs(g).map((p) => +p.toFixed(3)),
        labels: Object.fromEntries(
          Object.entries(APPROACHES).map(([k, f]) => [k, f(g)]),
        ),
      })),
    },
    null,
    1,
  ),
);
