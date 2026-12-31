#!/bin/sh
# Packs each option of options.json with one pile per cube, then writes the demo page's data.
set -e
mkdir -p research/genres/.old
npx rolldown research/genres/group.ts --platform node --format esm -o research/genres/.old/group.mjs >/dev/null
printf '%s\n' style broad fine occasion players size against theme | xargs -P 6 -n 1 node research/genres/.old/group.mjs
node research/genres/demo-data.ts
