-- Finds stored games by name, in any case, before Snug asks BGG to search.
CREATE INDEX games_name ON games (name COLLATE NOCASE);
