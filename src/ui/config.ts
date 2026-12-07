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
