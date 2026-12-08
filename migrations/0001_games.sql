-- Public facts about board games from BGG, the same for every user. Nothing about the people who ask.
-- The Worker fills these tables when it reads BGG (src/games.ts), so that it asks BGG less often,
-- and so that a link can carry only BGG ids (src/core/link.ts).

CREATE TABLE games (
  id TEXT PRIMARY KEY,              -- BGG id
  name TEXT NOT NULL,               -- primary name on BGG
  size_in TEXT,                     -- most common box size among the editions: "WxLxD" in inches
  versions TEXT NOT NULL,           -- editions with a size / all editions
  bases TEXT NOT NULL DEFAULT '',   -- comma list: the games that this game expands
  thumb TEXT,
  read_at INTEGER NOT NULL          -- when BGG was read, in ms since 1970
);

-- Editions (BGG versions) that have a box size.
CREATE TABLE editions (
  id TEXT PRIMARY KEY,              -- BGG version id
  game_id TEXT NOT NULL,
  name TEXT NOT NULL,
  size_in TEXT NOT NULL
);
CREATE INDEX editions_game ON editions (game_id);

-- Game names that people asked for, and the BGG game that each one found.
CREATE TABLE searches (
  query TEXT PRIMARY KEY,           -- the name, in lower case
  game_id TEXT,                     -- NULL: BGG found no game
  read_at INTEGER NOT NULL
);
