-- Snug's genres are BGG's families (Game: Werewolf / Mafia, Components: Game Box Used In Play...),
-- not its categories. The old values cannot be converted. NULL means "not read yet", so the next BGG
-- lookup stores families, without the Misc and Crowdfunding ones.
UPDATE games SET genres = NULL;