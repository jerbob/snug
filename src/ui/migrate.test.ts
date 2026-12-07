import { expect, it } from 'vitest'
import { eachSetup, migrate, VERSION } from './migrate'

const store = (init: Record<string, unknown> = {}) => {
  const m = new Map(Object.entries(init).map(([k, v]) => [k, JSON.stringify(v)]))
  return { m, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }
}

it('upgrades old data to the current version, and keeps a backup first', () => {
  const s = store({ 'snug-tuning': { tidy: 3 } })
  migrate(s)
  expect(s.getItem('snug-version')).toBe(String(VERSION))
  expect(JSON.parse(s.getItem('snug-backup-v0')!)['snug-tuning']).toBe('{"tidy":3}')
  expect(s.getItem('snug-tuning')).toBe('{"tidy":3}')
})

it('leaves a new browser and newer data alone', () => {
  const fresh = store()
  migrate(fresh)
  expect([...fresh.m.keys()]).toEqual(['snug-version'])
  const newer = store({ 'snug-version': VERSION + 1, 'snug-tuning': { x: 1 } })
  migrate(newer)
  expect(newer.getItem('snug-version')).toBe(String(VERSION + 1))
})

it('reaches the current configuration and every save', () => {
  const s = store({ 'snug-tuning': { tidy: 1 }, 'snug-saves': [{ tuning: { tidy: 1 } }, { tuning: { tidy: 1 } }] })
  eachSetup(s, (x) => { x.tuning.tidy = 2 })
  expect([s.getItem('snug-tuning'), s.getItem('snug-saves')].join()).not.toContain('"tidy":1')
})

it('version 2: keeps an unsaved configuration that is not on the page as a save, and drops the old keys', () => {
  const old = (tidy: number) => ({ 'snug-version': 1, 'snug-config': { a: 1 }, 'snug-tuning': { tidy: 3 }, 'snug-active': 5,
    'snug-saves': [{ name: 'Mine', at: 5, config: { a: 1 }, tuning: { tidy: 3 } }], 'snug-unsaved': { name: 'Unsaved configuration', at: 6, config: { a: 1 }, tuning: { tidy } } })
  const kept = store(old(1))
  migrate(kept)
  expect(JSON.parse(kept.getItem('snug-saves')!).map((x: { name: string }) => x.name)).toEqual(['Unsaved configuration', 'Mine'])
  expect([kept.getItem('snug-active'), kept.getItem('snug-unsaved')]).toEqual([null, null])
  // The unsaved configuration is the page: nothing to keep.
  const same = store(old(3))
  migrate(same)
  expect(JSON.parse(same.getItem('snug-saves')!)).toHaveLength(1)
})
