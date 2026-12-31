#!/bin/sh
# Plans each approach with 3 seeds, 6 at a time, and keeps the better plan of each.
set -e
D=research/genres/.old
rm -rf $D && mkdir -p $D
git archive 22737dc src/core data | tar x -C $D
npx rolldown research/genres/plans.ts --platform node --format esm -o $D/plans.mjs >/dev/null
# The plan with no genres comes first: it says how much room each game takes.
for s in 16 17; do echo none $s ${1:-6000}; done | xargs -P 2 -L 1 node $D/plans.mjs
for k in ${KEYS:-families subdomain heaviness clusters rules learned}; do for s in ${SEEDS:-16 17 18}; do echo $k $s ${1:-6000} ${2:-1} ${3:-0.92}; done; done | xargs -P 6 -L 1 node $D/plans.mjs
node -e '
const fs=require("fs"),d="research/genres/.old/",best={};
for(const f of fs.readdirSync(d).filter(f=>f.startsWith("plan-"))){const p=JSON.parse(fs.readFileSync(d+f));if(!best[p.key]||p.value>best[p.key].value)best[p.key]=p}
fs.writeFileSync(process.env.OUT||"research/genres/plans.json",JSON.stringify(best));'
