// Reads a BGG user's owned games and their box sizes from the BGG XML API.
// Used by scripts/bgg-import.ts (writes the default collection) and by the Worker (/api/bgg, for other users).

export const BGG_API = "https://boardgamegeek.com/xmlapi2";

export interface BggGame {
  id: string;
  name: string;
  /** Box size in inches, "WxLxD": the version that the user marked as theirs on BGG. */
  mine?: string;
  /** Box size in inches: the most common size among the game's versions. */
  common?: string;
  /** An owned game that this game expands, or ''. */
  baseId: string;
  /** Versions with a size / all versions, for example "3/7". */
  versions: string;
  thumb?: string;
  /** BGG's families and the Traitor Game mechanism, used as Snug's genres (Thing.genres). */
  genres?: string[];
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * A BGG API request with the token. Waits and asks again while BGG queues the request (202) or limits the rate (429).
 * `before` runs before each request to BGG, retries included: it throws to stop, for example when a budget is used up.
 */
export function bggGet(token: string, before?: () => Promise<void>) {
  return async (path: string): Promise<string> => {
    for (let attempt = 0; attempt < 6; attempt++) {
      await before?.();
      const res = await fetch(BGG_API + path, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 202 || res.status === 429) {
        await sleep(2000 * (attempt + 1));
        continue;
      }
      if (!res.ok) throw new Error(`BGG answered HTTP ${res.status}`);
      return res.text();
    }
    throw new Error("BGG did not answer in time. Try again in a minute.");
  };
}

// ponytail: regex over BGG's flat, regular XML. Use an XML parser if BGG changes the format.
const attr = (xml: string, tag: string, name = "value") =>
  xml.match(new RegExp(`<${tag}\\b[^>]*\\b${name}="([^"]*)"`))?.[1];
export const unescape = (s: string) =>
  s
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#039;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
const blocks = (xml: string, open: RegExp, close: string) =>
  xml
    .split(open)
    .slice(1)
    .map((s) => s.slice(0, s.indexOf(close)));
const size3 = (xml: string) => {
  const s = ["width", "length", "depth"].map((k) => Number(attr(xml, k) ?? 0));
  return s.every((n) => n > 0)
    ? s.map((n) => n.toFixed(2)).join("x")
    : undefined;
};

/** The user's owned games, with their box sizes. A game with no size on BGG has neither mine nor common. */
export async function readCollection(
  user: string,
  get: (path: string) => Promise<string>,
  load?: Load,
): Promise<BggGame[]> {
  const collection = await get(
    `/collection?username=${encodeURIComponent(user)}&own=1&version=1`,
  );
  // An unknown user: <errors><error><message>Invalid username specified</message></error></errors>
  const error = collection.match(/<error>\s*<message>([^<]*)/)?.[1];
  if (error) throw new Error(unescape(error));
  const owned = blocks(collection, /<item\b/, "</item>").map((x) => ({
    id: attr("<item" + x, "item", "objectid")!,
    name: unescape(x.match(/<name[^>]*>([^<]*)<\/name>/)![1]),
    mine: x.includes("<version>")
      ? size3(x.slice(x.indexOf("<version>")))
      : undefined,
  }));
  // Two copies of one game are one row: the shelves plan one box per game.
  // ponytail: add a copies column if anyone keeps two boxes of the same game.
  for (let i = owned.length - 1; i >= 0; i--)
    if (owned.findIndex((g) => g.id === owned[i].id) < i) owned.splice(i, 1);
  return readThings(owned, get, load);
}

/** A BGG edition (BGG calls it a version) that has a box size. */
export interface Edition {
  id: string;
  name: string;
  size: string;
}

/** A game's facts on BGG: the same for every user, so the Worker keeps them in D1 (src/games.ts). */
export interface Thing {
  id: string;
  /** The primary name on BGG. */
  name: string;
  /** The most common box size among the editions, in inches. */
  common?: string;
  /** Editions with a size / all editions, for example "3/7". */
  versions: string;
  /** The games that this game expands. */
  bases: string[];
  editions: Edition[];
  thumb?: string;
  /**
   * BGG's families for the game ("Game: Werewolf / Mafia", "Mechanism: Hidden Roles"...), plus the
   * Traitor Game mechanism, in BGG's order, without the blacklisted families. Left out: not read yet.
   */
  genres?: string[];
}

/** BGG families that are not genres: Misc, Crowdfunding, Digital Implementations, Components, Theme, Players, Animals, Country and Creatures. */
const NOT_A_GENRE =
  /^(?:Misc|Crowdfunding|Digital Implementations|Components|Theme|Players|Animals|Country|Creatures)(?::|$)/i;

/** True for a BGG family that Snug uses as a genre. */
export const isGenreFamily = (name: string) => !NOT_A_GENRE.test(name);

/** A game's genres: its BGG family links, in BGG's order, without the blacklisted families. */
export function genresOf(xml: string): string[] {
  return [
    ...xml.matchAll(/<link type="boardgamefamily"[^>]*\bvalue="([^"]*)"/g),
  ]
    .map(([, name]) => unescape(name))
    .filter(isGenreFamily);
}

/** BGG mechanisms that Snug adds as genres. "Traitor Game" finds the hidden-role games that families miss. */
const EXTRA_MECHANICS = new Set(["Traitor Game"]);

/** The wanted BGG mechanisms of a game, written like a family ("Mechanism: Traitor Game"). */
export function mechanicsOf(xml: string): string[] {
  return [
    ...xml.matchAll(/<link type="boardgamemechanic"[^>]*\bvalue="([^"]*)"/g),
  ]
    .map(([, name]) => unescape(name))
    .filter((name) => EXTRA_MECHANICS.has(name))
    .map((name) => `Mechanism: ${name}`);
}

/**
 * A stored genre list, without blacklisted families. JSON, because a BGG family can contain a comma. The reader
 * also takes the comma lists stored before Snug used families, and filters their blacklisted families on read.
 * Empty string: no genres.
 */
export const formatGenres = (genres: string[]) =>
  JSON.stringify(genres.filter(isGenreFamily));
export function parseGenres(stored: string): string[] {
  if (!stored) return [];
  if (stored.startsWith("[")) {
    try {
      const value = JSON.parse(stored);
      if (
        Array.isArray(value) &&
        value.every((name) => typeof name === "string")
      )
        return value.filter(isGenreFamily);
    } catch {
      /* a comma list that starts with "[" */
    }
  }
  return stored.split(",").filter(isGenreFamily);
}

/** Games' facts from BGG, 20 games per request. */
export async function fetchThings(
  ids: string[],
  get: (path: string) => Promise<string>,
): Promise<Thing[]> {
  const things: Thing[] = [];
  for (let i = 0; i < ids.length; i += 20) {
    if (i > 0) await sleep(1000);
    const xml = await get(
      `/thing?id=${ids.slice(i, i + 20).join(",")}&versions=1`,
    );
    // Each game runs to the next one: its <statistics> come after its </versions>.
    for (const thing of xml
      .split(/<item type="boardgame(?:expansion)?"/)
      .slice(1)) {
      const id = thing.match(/^\s*id="(\d+)"/)![1];
      const v = thing.indexOf("<versions>");
      const head = v < 0 ? thing : thing.slice(0, v);
      const all = blocks(
        thing.split("</versions>")[0],
        /<item type="boardgameversion"/,
        "</item>",
      );
      const editions = all
        .map((x) => ({
          id: x.match(/^\s*id="(\d+)"/)?.[1] ?? "",
          name: unescape(attr(x, "name") ?? ""),
          size: size3(x) ?? "",
        }))
        .filter((e) => e.id && e.size);
      const counts = new Map<string, number>();
      for (const e of editions)
        counts.set(e.size, (counts.get(e.size) ?? 0) + 1);
      const thumb = head.match(/<thumbnail>([^<]*)<\/thumbnail>/)?.[1];
      things.push({
        id,
        name: unescape(
          head.match(/<name type="primary"[^>]*value="([^"]*)"/)?.[1] ?? id,
        ),
        common: [...counts].sort((a, b) => b[1] - a[1])[0]?.[0],
        versions: `${editions.length}/${all.length}`,
        // Base games: inbound expansion links.
        bases: [
          ...head.matchAll(
            /<link type="boardgameexpansion" id="(\d+)"[^>]*inbound="true"/g,
          ),
        ].map((m) => m[1]),
        editions,
        ...(thumb ? { thumb: unescape(thumb.trim()) } : {}),
        genres: [...new Set([...genresOf(head), ...mechanicsOf(head)])],
      });
    }
  }
  return things;
}

type Load = (ids: string[]) => Promise<Thing[]>;

/**
 * Box sizes and base games of these BGG games. An expansion's base game is one of these games, or ''.
 * `load` reads the games' facts: from BGG, or from the Worker's D1 store.
 */
export async function readThings(
  owned: { id: string; name: string; mine?: string }[],
  get: (path: string) => Promise<string>,
  load: Load = (ids) => fetchThings(ids, get),
): Promise<BggGame[]> {
  const ownedIds = new Set(owned.map((g) => g.id));
  const things = new Map(
    (await load(owned.map((g) => g.id))).map((t) => [t.id, t]),
  );
  return owned.flatMap((game) => {
    const t = things.get(game.id);
    if (!t) return [];
    const baseId =
      t.bases.find((b) => ownedIds.has(b)) ??
      // Fallback: the owned game whose name starts this name, for example a base game that BGG links to an older edition.
      owned
        .filter((g) => g.id !== game.id && game.name.startsWith(g.name + " "))
        .sort((x, y) => y.name.length - x.name.length)[0]?.id ??
      "";
    return [
      {
        id: game.id,
        name: game.name,
        mine: game.mine,
        baseId,
        common: t.common,
        versions: t.versions,
        ...(t.thumb ? { thumb: t.thumb } : {}),
        ...(t.genres ? { genres: t.genres } : {}),
      },
    ];
  });
}
/**
 * The BGG game with this name: one search request. An exact match of a name first (BGG answers the name that
 * matched, also another-language or alternate names), else the closest name that contains it.
 * ponytail: among games with the same exact name (remakes, editions), the one with the lowest id. Add the year if that picks wrong.
 */
export async function searchGame(
  name: string,
  get: (path: string) => Promise<string>,
): Promise<{ id: string; name: string } | null> {
  const xml = await get(
    `/search?query=${encodeURIComponent(name)}&type=boardgame,boardgameexpansion`,
  );
  const results = blocks(xml, /<item\b/, "</item>").map((x) => ({
    id: attr("<item" + x, "item", "id")!,
    name: unescape(attr(x, "name") ?? ""),
  }));
  const want = name.toLowerCase();
  const exact = results
    .filter((r) => r.name.toLowerCase() === want)
    .sort((a, b) => +a.id - +b.id)[0];
  if (exact) return exact;
  return (
    results
      .filter((r) => r.name.toLowerCase().includes(want))
      .sort((a, b) => a.name.length - b.name.length || +a.id - +b.id)[0] ?? null
  );
}
