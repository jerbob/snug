-- Every board game's primary name from BGG's data dump (scripts/load-bgg-dump.ts), so most name lookups
-- need no BGG search. rated: how many people rated it, to pick the best-known game when names repeat.
CREATE TABLE bgg_names (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  rated INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX bgg_names_name ON bgg_names (name COLLATE NOCASE, rated DESC);
