-- Snug's genres now include the BGG mechanism Traitor Game, so Saboteur and the other social-deduction games
-- share a group. The old genre lists do not have it. NULL means "not read yet", so the next BGG lookup
-- stores the families and the mechanism again.
UPDATE games SET genres = NULL;