-- bgg_names as one sorted tree (WITHOUT ROWID): one written row per game instead of two (table and index),
-- because D1's free plan allows 100,000 written rows a day. The table was still empty.
DROP TABLE bgg_names;
CREATE TABLE bgg_names (
  name TEXT NOT NULL COLLATE NOCASE,
  rated INTEGER NOT NULL,
  id TEXT NOT NULL,
  PRIMARY KEY (name, rated, id)
) WITHOUT ROWID;
