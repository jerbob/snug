# Snug

Snug packs the user's board games onto Kallax shelves. A push to `main` deploys https://snug.jerbob.me.

## Keep the help window current

The "?" button opens `src/ui/Help.tsx`. It explains in plain English what the planner scores, the stability rules, how the search works, the final touches to each cube, and how Snug differs from usual packing programs.

If you change any of these, update `Help.tsx` in the same commit:

- the score: `score` and its constants in `src/core/rules.ts`
- the stability rules: `checkBox` in `src/core/rules.ts`, and the rules in `src/core/data.ts`
- the search: `stacks` in `src/core/stacks.ts`, and the seeds and steps in `src/ui/App.tsx`
- the final touches: `shortOutside` and the functions that it calls in `src/core/pack.ts`

Write the help text in plain English: short sentences, active voice, and terms defined at first use. Also update `docs/DESIGN.md`.
