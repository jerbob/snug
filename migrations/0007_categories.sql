-- Snug's genres are now BGG's categories (Deduction, Party Game, Science Fiction...), not its family ranks.
-- The old values cannot be converted. NULL means "not read yet", so the next BGG lookup stores categories.
UPDATE games SET genres = NULL;