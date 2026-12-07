import { expect, it } from 'vitest'
import { eachSetup, migrate, VERSION } from './migrate'

const store = (init: Record<string, unknown> = {}) => {
  const m = new Map(Object.entries(init).map(([k, v]) => [k, JSON.stringify(v)]))
  return { m, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) }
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

it('reaches the live setup, the unsaved configuration and every save', () => {
  const s = store({ 'snug-tuning': { tidy: 1 }, 'snug-unsaved': { tuning: { tidy: 1 } }, 'snug-saves': [{ tuning: { tidy: 1 } }, { tuning: { tidy: 1 } }] })
  eachSetup(s, (x) => { x.tuning.tidy = 2 })
  expect([s.getItem('snug-tuning'), s.getItem('snug-unsaved'), s.getItem('snug-saves')].join()).not.toContain('"tidy":1')
})
