-- Short numbers for games in links: a link names a game by its code (about 10 bits) instead of its BGG id (about 20).
-- A code is given the first time a game goes in a link, and never changes or comes back: links depend on it.
CREATE TABLE codes (
  n INTEGER PRIMARY KEY AUTOINCREMENT,
  game_id TEXT NOT NULL UNIQUE      -- BGG id, in games
);
