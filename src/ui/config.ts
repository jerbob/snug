import tsv from '../../data/jerblob-sizes.tsv?raw'
import { useEffect, useState } from 'react'
import { type CollectionConfig, DEFAULT_SHELF, parseSizes, type ShelfConfig } from '../core/data'

/** Every game from the BGG import, before the user's edits. */
export const imported = parseSizes(tsv)

export interface Config { collection: CollectionConfig; shelf: ShelfConfig }

export const DEFAULT_CONFIG: Config = { collection: { edits: {}, added: [] }, shelf: DEFAULT_SHELF }

const KEY = 'snug-config'

// ponytail: kept in this browser only (localStorage). Add an export/import file if it must move between devices.
function load(): Config {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Config | null
    return saved?.collection && saved?.shelf?.units?.length ? saved : DEFAULT_CONFIG
  } catch {
    return DEFAULT_CONFIG
  }
}

/** The user's setup, saved in this browser. */
export function useConfig() {
  const [config, setConfig] = useState(load)
  useEffect(() => { localStorage.setItem(KEY, JSON.stringify(config)) }, [config])
  return [config, setConfig] as const
}

/** Settings as text with sorted keys, and without values that mean the same as none (a shift of 0), to compare two settings. */
export const canonical = (v: unknown) => JSON.stringify(v, (key, x) =>
  key === 'shift' && !x ? undefined
  : x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a.localeCompare(b)))
  : x)
