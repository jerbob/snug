import tsv from '../../data/jerblob-sizes.tsv?raw'
import { MY_EXCLUDED, MY_RULES, myShelf, parseSizes } from '../core/data'

export const games = parseSizes(tsv, MY_EXCLUDED)
export const shelf = myShelf()
export const rules = MY_RULES
export const gameById = new Map(games.map((g) => [g.id, g]))
