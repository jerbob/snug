// Loads the names in BGG's data dump (boardgames_ranks.csv, from https://boardgamegeek.com/data_dumps/bg_ranks,
// for logged-in users) into the D1 table bgg_names. Then most name lookups need no BGG search.
// Usage: node scripts/load-bgg-dump.ts <path to the .csv or .zip> [--local]
// It sends 1000 games a statement, 20 statements a call, with `cf d1 query`. It replaces rows with the same id,
// so running it again with a newer dump updates the names.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'

const DB = '63df7383-9549-45f7-b9e5-cdcd09f9e9ec'
const [file, ...flags] = process.argv.slice(2)
if (!file) throw new Error('Give the path to boardgames_ranks.csv, or the .zip it came in.')
const tmp = mkdtempSync(`${tmpdir()}/snug-dump-`)
const text = file.endsWith('.zip') ? execFileSync('unzip', ['-p', file], { maxBuffer: 1 << 30 }).toString('utf8') : readFileSync(file, 'utf8')

/** The rows of a CSV file: fields may be quoted, with "" for a quote, and hold commas or line breaks. */
function csv(s: string): string[][] {
  const rows: string[][] = []
  let row: string[] = [], field = '', quoted = false
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (quoted) {
      if (c === '"' && s[i + 1] === '"') { field += '"'; i++ }
      else if (c === '"') quoted = false
      else field += c
    } else if (c === '"') quoted = true
    else if (c === ',') { row.push(field); field = '' }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++
      row.push(field); field = ''
      if (row.some((f) => f)) rows.push(row)
      row = []
    } else field += c
  }
  if (field || row.length) { row.push(field); rows.push(row) }
  return rows
}

const [head, ...rows] = csv(text.replace(/^﻿/, ''))
const col = (n: string) => head.indexOf(n)
const [ID, NAME, RATED] = [col('id'), col('name'), col('usersrated')]
if (ID < 0 || NAME < 0) throw new Error(`No id or name column. The columns are: ${head.join(', ')}`)
const games = rows.filter((r) => /^\d+$/.test(r[ID]) && r[NAME]?.trim()).map((r) => ({ id: r[ID], name: r[NAME].trim(), rated: +(r[RATED] ?? 0) || 0 }))
console.log(`${games.length} games in the dump. Columns: ${head.join(', ')}`)

const sql = "INSERT OR REPLACE INTO bgg_names (id, name, rated) SELECT value ->> 'id', value ->> 'name', value ->> 'rated' FROM json_each(?1)"
const chunks = Array.from({ length: Math.ceil(games.length / 1000) }, (_, i) => games.slice(i * 1000, i * 1000 + 1000))
for (let i = 0; i < chunks.length; i += 20) {
  const batch = chunks.slice(i, i + 20).map((c) => ({ sql, params: [JSON.stringify(c)] }))
  writeFileSync(`${tmp}/batch.json`, JSON.stringify(batch))
  execFileSync('npx', ['cf', 'd1', 'query', DB, '--batch', `@${tmp}/batch.json`, '-q', ...flags], { stdio: ['ignore', 'ignore', 'inherit'] })
  console.log(`${Math.min(games.length, (i + 20) * 1000)} of ${games.length}`)
}
rmSync(tmp, { recursive: true })
