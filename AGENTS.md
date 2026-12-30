# Snug

Snug packs the user's board games onto Kallax shelves. A push to `main` deploys https://snug.jerbob.me.

## Keep the help window current

The "?" button opens `src/ui/Help.tsx`. It explains in plain English what the planner scores, the stability rules, how the search works, the final touches to each cube, and how Snug differs from usual packing programs.

If you change any of these, update `Help.tsx` in the same commit:

- the score: `score` and its constants in `src/core/rules.ts`
- the stability rules: `checkBox` in `src/core/rules.ts`, and the rules in `src/core/data.ts`
- the search: `stacks` in `src/core/stacks.ts`, and the seeds and steps in `src/ui/App.tsx`
- the final touches: `shortOutside` and the functions that it calls in `src/core/pack.ts`

Write the help text in plain English: short sentences, active voice, and terms defined at first use.

## Keep saved data working

Snug keeps the user's games, shelves, settings, plans and saves in their browser (localStorage). The server cannot fix that data. Each save also holds its own copy of the config, the tuning and the plan.

If you change the shape of stored data, add a step to `steps` in `src/ui/migrate.ts` in the same commit. Stored data is the `snug-*` keys and the types `Config`, `ShelfConfig`, `CollectionConfig`, `Tuning`, `Layout`, `Result` and `Save`. A change of shape is a rename, a removal, a new meaning for a field, or a new required field.

- Use `eachSetup` in the step, so that the step also changes every save.
- Never change or remove a step that has shipped. Add a new one.
- Add a test with data in the old shape.
- A new optional field with a default needs no step. For example, `useTuning` fills in missing settings.

## Commit times

Snug keeps commit author and committer times outside 10:00 to 17:00, London time. Nothing in the repository checks this: Git ignores `.githooks/`, so a fresh clone has no hook for it. Set both times yourself when you commit in that window.

`npm install` does not turn on the prettier hook. Run `npx simple-git-hooks` once in each clone: it formats staged files before each commit (`.simple-git-hooks.json`).
