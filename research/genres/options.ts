// Different ideas for WHAT to group by, each worked out from bgg.json alone. Run: node research/genres/options.ts
// It writes options.json (plans.sh plans the shelves for each option; options-data.ts makes the page's data).
import { readFileSync, writeFileSync } from "node:fs";

const all: any[] = JSON.parse(readFileSync("research/genres/bgg.json", "utf8"));
const old = JSON.parse(readFileSync("research/genres/labels.json", "utf8"));
const plans = JSON.parse(readFileSync("research/genres/plans.json", "utf8"));
const owned = new Set(plans.none.boxes.map((b: any) => b.root));
const style = new Map<string, string>(
  old.games.map((g: any) => [g.id, g.labels.rules]),
);
const nameOf = new Map<string, string>(
  old.games.map((g: any) => [g.id, g.name]),
);
const games = all.filter((g) => owned.has(g.id));

type Rule = [pile: string, fits: (g: any) => boolean];
const has = (g: any, ...xs: string[]) =>
  xs.some((x) => g.categories.includes(x) || g.mechanics.includes(x));
const is = (g: any, ...s: string[]) => s.includes(style.get(g.id)!);
const rest = () => true;
const coop = (g: any) => has(g, "Cooperative Game");

const OPTIONS: { key: string; name: string; idea: string; rules: Rule[] }[] = [
  {
    key: "style",
    name: "Play style",
    idea: "What kind of game is it? Your five piles, plus Adventure, Dexterity, Cooperative, Dice and luck, and Light strategy.",
    rules: [
      ["Dexterity", (g) => has(g, "Action / Dexterity")],
      ["Party", (g) => is(g, "Party")],
      ["Social deduction", (g) => is(g, "Social deduction")],
      [
        "Card games",
        (g) => is(g, "Card games") || (is(g, "Family") && has(g, "Card Game")),
      ],
      // Battleship is the one game of the second kind: two players, a grid and logic.
      [
        "Abstract",
        (g) =>
          is(g, "Abstract") || (g.max === 2 && has(g, "Deduction") && !coop(g)),
      ],
      ["Adventure", (g) => is(g, "Adventure")],
      ["Cooperative", (g) => is(g, "Family") && coop(g)],
      [
        "Dice and luck",
        (g) =>
          is(g, "Family") &&
          has(g, "Push Your Luck", "Dice Rolling", "Roll / Spin and Move"),
      ],
      ["Strategy", (g) => is(g, "Strategy")],
      ["Light strategy", rest],
    ],
  },
  {
    key: "broad",
    name: "Play style, broad",
    idea: "The same idea with only four big piles.",
    rules: [
      ["Party and bluffing", (g) => is(g, "Party", "Social deduction")],
      ["Big games", (g) => is(g, "Strategy", "Adventure")],
      ["Card games", (g) => is(g, "Card games")],
      ["Light board games", rest],
    ],
  },
  {
    key: "fine",
    name: "Play style, fine",
    idea: "Small, exact piles by the main thing you do. Most piles fit in one cube.",
    rules: [
      ["Hidden roles", (g) => is(g, "Social deduction")],
      ["Stacking", (g) => has(g, "Stacking and Balancing")],
      [
        "Words and clues",
        (g) =>
          (is(g, "Party") && !has(g, "Card Game")) ||
          has(g, "Word Game", "Targeted Clues", "Player Judge") ||
          (has(g, "Party Game") &&
            has(g, "Communication Limits", "Storytelling") &&
            !has(g, "Predictive Bid")),
      ],
      [
        "Tricks and shared hands",
        (g) =>
          (has(g, "Trick-taking", "Ladder Climbing", "Predictive Bid") &&
            g.weight < 3) ||
          (coop(g) && has(g, "Communication Limits") && g.weight < 2.5),
      ],
      ["Abstract duels", (g) => is(g, "Abstract")],
      [
        "Story and campaign",
        (g) =>
          has(
            g,
            "Scenario / Mission / Campaign Game",
            "Role Playing",
            "Storytelling",
          ) && coop(g),
      ],
      [
        "Fight for the map",
        (g) =>
          has(g, "Area Majority / Influence", "Area Movement", "Wargame") &&
          !has(g, "Card Game") &&
          g.weight >= 2.4,
      ],
      [
        "Build an engine",
        (g) =>
          g.weight >= 2.2 &&
          has(
            g,
            "Income",
            "End Game Bonuses",
            "Solo / Solitaire Game",
            "Tableau Building",
            "Variable Phase Order",
            "City Building",
          ) &&
          !has(g, "Push Your Luck"),
      ],
      ["Push your luck", (g) => has(g, "Push Your Luck", "Dice Rolling")],
      ["Quick cards", (g) => has(g, "Card Game")],
      ["Move and place", rest],
    ],
  },
  {
    key: "occasion",
    name: "Occasion",
    idea: "When would you take it off the shelf? Mixes group size, length and weight.",
    rules: [
      ["Just the two of us", (g) => g.max === 2 || /Duel/.test(g.name)],
      [
        "The whole evening",
        (g) => g.weight >= 2.9 || (g.time >= 90 && g.weight >= 2.2),
      ],
      [
        "A room full of people",
        (g) => is(g, "Party", "Social deduction") && g.max >= 6,
      ],
      ["Warm-up or last game", (g) => g.time <= 30 && g.weight < 2.2],
      ["Normal game night", rest],
    ],
  },
  {
    key: "players",
    name: "Group size",
    idea: "How many people are at the table? Uses only the most players that the box allows.",
    rules: [
      ["Two only", (g) => g.max === 2],
      ["Up to 4", (g) => g.max <= 4],
      ["Up to 6", (g) => g.max <= 6],
      ["7 or more", rest],
    ],
  },
  {
    key: "size",
    name: "Length and weight",
    idea: "How much game is it? From a quick, simple game to a long, heavy one.",
    rules: [
      ["Heavy", (g) => g.weight >= 2.9],
      ["Medium", (g) => g.weight >= 2.2 || (g.weight >= 1.8 && g.time >= 45)],
      ["Light", (g) => g.weight >= 1.5 || g.time > 30],
      ["Quick and simple", rest],
    ],
  },
  {
    key: "against",
    name: "With or against",
    idea: "Who do you play against? Together, in teams, one enemy, or a race where nobody attacks.",
    rules: [
      ["Secret enemies", (g) => is(g, "Social deduction")],
      ["All together", coop],
      ["Team against team", (g) => has(g, "Team-Based Game")],
      [
        "One against one",
        (g) => g.max === 2 || (has(g, "Abstract Strategy") && g.max <= 4),
      ],
      [
        "Attack each other",
        (g) => has(g, "Take That", "Player Elimination", "Wargame", "Fighting"),
      ],
      ["Everyone for themselves", rest],
    ],
  },
  {
    key: "theme",
    name: "Theme",
    idea: "What world is the box about? Ignores how the game plays.",
    rules: [
      ["Horror and mystery", (g) => has(g, "Horror", "Murder / Mystery")],
      [
        "Space and machines",
        (g) =>
          has(g, "Science Fiction", "Space Exploration", "Aviation / Flight"),
      ],
      [
        "Animals and nature",
        (g) => has(g, "Animals", "Environmental", "Prehistoric"),
      ],
      ["Fantasy", (g) => has(g, "Fantasy", "Mythology") && !is(g, "Abstract")],
      ["Sea and rivers", (g) => has(g, "Nautical")],
      [
        "History and trade",
        (g) =>
          has(
            g,
            "Medieval",
            "Ancient",
            "Renaissance",
            "Economic",
            "City Building",
            "Farming",
            "Political",
            "Arabian",
          ),
      ],
      ["No theme", rest],
    ],
  },
];
const out = {
  options: OPTIONS.map(({ rules, ...o }) => ({
    ...o,
    piles: rules.map(([p]) => p),
  })),
  games: games.map((g) => ({
    id: g.id,
    name: nameOf.get(g.id),
    min: g.min,
    max: g.max,
    time: g.time,
    weight: +g.weight.toFixed(1),
    labels: Object.fromEntries(
      OPTIONS.map((o) => [o.key, o.rules.find(([, f]) => f(g))![0]]),
    ),
  })),
};
writeFileSync("research/genres/options.json", JSON.stringify(out));
for (const o of out.options) {
  console.log(`\n== ${o.name}`);
  for (const p of o.piles)
    console.log(
      `${p}: ${out.games
        .filter((g) => g.labels[o.key] === p)
        .map((g) => g.name!.split(":")[0])
        .join(", ")}`,
    );
}
