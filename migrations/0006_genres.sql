-- BGG's genres for each game (src/core/bgg.ts genresOf): a comma list, the best rank first. '' : none.
-- NULL: read before Snug read genres. Such a game counts as not fresh, so the next lookup reads it from BGG again.
ALTER TABLE games ADD COLUMN genres TEXT;
