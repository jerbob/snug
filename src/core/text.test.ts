import { describe, expect, it } from 'vitest'
import { DEFAULT_SHELF } from './data'
import { readPlan, writePlan } from './text'

const known = [{ id: '1', name: 'Wingspan', dims: [29.6, 29.6, 7.1] as [number, number, number] }]

describe('plan as text', () => {
  it('reads games, fills a size by name, links an expansion, and keeps the shelf when none is given', () => {
    const text = 'Here you go:\n```json\n{"snug":1,"games":[{"name":"wingspan"},{"name":"Oceania","size":[22,22,5],"expands":"Wingspan"},{"name":"Mystery"}]}\n```'
    const r = readPlan(text, known, DEFAULT_SHELF)
    expect(r.shelf).toEqual(DEFAULT_SHELF)
    expect(r.missing).toEqual(['Mystery'])
    expect(r.collection.added.map((g) => [g.name, g.dims, g.baseId])).toEqual([['wingspan', [29.6, 29.6, 7.1], undefined], ['Oceania', [22, 22, 5], 'text-1']])
  })

  it('reads its own output back', () => {
    const shelf = { ...DEFAULT_SHELF, units: [{ ...DEFAULT_SHELF.units[1], id: 'u1' }] }
    const games = [{ id: '266192', name: 'Wingspan', dims: [29.6, 29.6, 7.1] as [number, number, number] }, { id: 'c', name: 'Oceania', dims: [22, 22, 5] as [number, number, number], baseId: '266192', excluded: true, cube: 'u1-r2c1' }]
    const r = readPlan(writePlan(shelf, games), [], DEFAULT_SHELF)
    expect(r.shelf).toEqual(shelf)
    expect(r.collection.added).toEqual([games[0], { ...games[1], id: 'text-2' }])
  })

  it('refuses text it cannot use, in plain English', () => {
    expect(() => readPlan('hello', [], DEFAULT_SHELF)).toThrow('not a Snug plan')
    expect(() => readPlan('{"snug":1,"games":[{"name":"A","size":[1,2]}]}', [], DEFAULT_SHELF)).toThrow('"size"')
    expect(() => readPlan('{"snug":1,"games":[{"name":"A","size":[1,2,3],"cube":{"row":9,"col":1}}]}', [], DEFAULT_SHELF)).toThrow('"cube"')
    expect(() => readPlan('{"snug":1,"shelves":[{"rows":0,"cols":2}],"games":[]}', [], DEFAULT_SHELF)).toThrow('rows')
  })
})

describe('plan in a link', async () => {
  const { planLink, readLink } = await import('./link')
  it('reads back what it writes, and hand-written JSON links', async () => {
    const json = JSON.stringify({ snug: 1, games: Array.from({ length: 50 }, (_, i) => ({ name: `Game ${i} ü`, size: [30, 30, 7] })) })
    const link = await planLink(json)
    expect(link.length).toBeLessThan(json.length)
    expect(await readLink(new URL(link).hash)).toBe(json)
    expect(await readLink('#plan=' + encodeURIComponent('{"snug":1}'))).toBe('{"snug":1}')
    expect(await readLink('#main-r1c1')).toBeNull()
  })
})
