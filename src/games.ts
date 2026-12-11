// The Worker's store of BGG facts in D1 (migrations/): games, their editions with box sizes, and name searches.
// It holds only public facts about games. It answers before BGG, so repeat lookups cost no BGG requests.
import {
  fetchThings,
  formatGenres,
  parseGenres,
  searchGame,
  type Thing,
} from "./core/bgg";

/** The part of Cloudflare's D1 binding that Snug uses. */
export interface D1 {
  prepare(sql: string): {
    bind(...values: unknown[]): {
      all<T>(): Promise<{ results: T[] }>;
      run(): Promise<unknown>;
    };
  };
  batch(statements: unknown[]): Promise<unknown>;
}
type Ctx = { waitUntil(p: Promise<unknown>): void };
type Get = (path: string) => Promise<string>;

/** Facts older than this are read from BGG again. Old facts still serve links. */
const FRESH = 30 * 86400_000;
/** Games per write: each write is one JSON parameter. */
const CHUNK = 100;

interface GameRow {
  id: string;
  name: string;
  size_in: string | null;
  versions: string;
  bases: string;
  thumb: string | null;
  genres: string | null;
}
interface EditionRow {
  id: string;
  game_id: string;
  name: string;
  size_in: string;
}

/**
 * The stored facts of these games, read from BGG since `since` (ms). Two queries, whatever the number of games.
 * With `since`, a game stored before Snug read genres counts as not fresh.
 */
export async function storedThings(
  db: D1,
  ids: string[],
  since = 0,
): Promise<Thing[]> {
  if (!ids.length) return [];
  const list = JSON.stringify([...new Set(ids)]);
  const [{ results: games }, { results: eds }] = await Promise.all([
    db
      .prepare(
        "SELECT id, name, size_in, versions, bases, thumb, genres FROM games WHERE id IN (SELECT value FROM json_each(?1)) AND read_at >= ?2 AND (?2 = 0 OR genres IS NOT NULL)",
      )
      .bind(list, since)
      .all<GameRow>(),
    db
      .prepare(
        "SELECT id, game_id, name, size_in FROM editions WHERE game_id IN (SELECT value FROM json_each(?1))",
      )
      .bind(list)
      .all<EditionRow>(),
  ]);
  return games.map((g) => ({
    id: g.id,
    name: g.name,
    ...(g.size_in ? { common: g.size_in } : {}),
    versions: g.versions,
    bases: g.bases ? g.bases.split(",") : [],
    editions: eds
      .filter((e) => e.game_id === g.id)
      .map((e) => ({ id: e.id, name: e.name, size: e.size_in })),
    ...(g.thumb ? { thumb: g.thumb } : {}),
    ...(g.genres !== null ? { genres: parseGenres(g.genres) } : {}),
  }));
}

export async function saveThings(db: D1, things: Thing[]): Promise<void> {
  const now = Date.now();
  for (let i = 0; i < things.length; i += CHUNK) {
    const part = things.slice(i, i + CHUNK);
    const games = JSON.stringify(
      part.map((t) => ({
        id: t.id,
        name: t.name,
        size: t.common ?? null,
        versions: t.versions,
        bases: t.bases.join(","),
        thumb: t.thumb ?? null,
        genres: t.genres?.length ? formatGenres(t.genres) : "",
      })),
    );
    const eds = JSON.stringify(
      part.flatMap((t) =>
        t.editions.map((e) => ({
          id: e.id,
          game: t.id,
          name: e.name,
          size: e.size,
        })),
      ),
    );
    await db.batch([
      db
        .prepare(
          `INSERT OR REPLACE INTO games (id, name, size_in, versions, bases, thumb, genres, read_at)
        SELECT value ->> 'id', value ->> 'name', value ->> 'size', value ->> 'versions', value ->> 'bases', value ->> 'thumb', value ->> 'genres', ?2 FROM json_each(?1)`,
        )
        .bind(games, now),
      db
        .prepare(
          `DELETE FROM editions WHERE game_id IN (SELECT value ->> 'id' FROM json_each(?1))`,
        )
        .bind(games),
      db
        .prepare(
          `INSERT OR REPLACE INTO editions (id, game_id, name, size_in)
        SELECT value ->> 'id', value ->> 'game', value ->> 'name', value ->> 'size' FROM json_each(?1)`,
        )
        .bind(eds),
    ]);
  }
}

/** Reads games' facts from D1 when they are fresh, else from BGG, and stores what BGG answers. */
export const thingLoader =
  (db: D1, get: Get, ctx: Ctx) =>
  async (ids: string[]): Promise<Thing[]> => {
    const fresh = await storedThings(db, ids, Date.now() - FRESH);
    const have = new Set(fresh.map((t) => t.id));
    const todo = [...new Set(ids)].filter((id) => !have.has(id));
    if (!todo.length) return fresh;
    const read = await fetchThings(todo, get);
    ctx.waitUntil(saveThings(db, read));
    return [...fresh, ...read];
  };

/**
 * The BGG id for a game name. First BGG's data dump: the most rated game with exactly that name, the best guess
 * when names repeat (an old "Spots" and the popular one). Then earlier searches, then a stored game with that
 * name, then a BGG search. The dump has primary names only, so an alternate name (Mysterium) goes on to the search.
 */
export async function findGame(
  db: D1,
  name: string,
  get: Get,
  ctx: Ctx,
): Promise<string | null> {
  const query = name.trim().toLowerCase();
  const { results: dump } = await db
    .prepare(
      "SELECT id FROM bgg_names WHERE name = ?1 ORDER BY rated DESC LIMIT 1",
    )
    .bind(name.trim())
    .all<{ id: string }>();
  if (dump.length) return dump[0].id;
  const { results } = await db
    .prepare("SELECT game_id FROM searches WHERE query = ?1 AND read_at >= ?2")
    .bind(query, Date.now() - FRESH)
    .all<{ game_id: string | null }>();
  if (results.length) return results[0].game_id;
  // A game in the store with this exact name costs no BGG request.
  const { results: stored } = await db
    .prepare(
      "SELECT id FROM games WHERE name = ?1 COLLATE NOCASE ORDER BY CAST(id AS INTEGER) LIMIT 1",
    )
    .bind(name.trim())
    .all<{ id: string }>();
  const hit = stored.length
    ? { id: stored[0].id }
    : await searchGame(name, get);
  ctx.waitUntil(
    db
      .prepare(
        "INSERT OR REPLACE INTO searches (query, game_id, read_at) VALUES (?1, ?2, ?3)",
      )
      .bind(query, hit?.id ?? null, Date.now())
      .run(),
  );
  return hit?.id ?? null;
}
