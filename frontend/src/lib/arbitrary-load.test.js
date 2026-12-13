import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { EXIDX, registerCustom } from './exercises.js'
import { isArbitrary, workoutVolume } from './history.js'
import { convertStateUnit } from './units.js'
import { bestSetOf, e1rmSeries } from './onerm.js'

// An unmarked cable tower: the load is a pin number, 1..12, and means nothing in kilograms.
const TOWER = { id: 'tower', n: 'cable row (tower)', custom: true, eq: 'cable', tg: 'upper back', bp: 'back', arbitrary: true }
// Same equipment, a real kg stack — so the tests below pin the flag, not "cable".
const STACK = { id: 'stack', n: 'cable row', custom: true, eq: 'cable', tg: 'upper back', bp: 'back' }

const set = (w, r) => ({ w, r, done: true })
const entry = (id, ...sets) => ({ id, sets })

describe('arbitrary load', () => {
  beforeEach(() => registerCustom([TOWER, STACK]))
  afterEach(() => registerCustom([]))

  it('reads off the exercise, and an entry may still override either way', () => {
    expect(isArbitrary({ id: 'tower' })).toBe(true)
    expect(isArbitrary({ id: 'stack' })).toBe(false)
    expect(isArbitrary({ id: 'tower', arbitrary: false })).toBe(false)
    expect(isArbitrary({ id: 'stack', arbitrary: true })).toBe(true)
  })

  it('is absent-means-false for everything written before it existed', () => {
    expect(isArbitrary({ id: 'stack' })).toBe(false)
    expect(isArbitrary({})).toBe(false)
    expect(isArbitrary(null)).toBe(false)
    expect(isArbitrary({ id: Object.keys(EXIDX)[0] })).toBe(false)
  })

  it('contributes no tonnage, while a real stack on the same equipment still does', () => {
    expect(workoutVolume({ entries: [entry('tower', set(85, 10))] })).toBe(0)
    expect(workoutVolume({ entries: [entry('stack', set(85, 10))] })).toBe(850)
    // Mixed session: only the kg entry is weighed.
    expect(workoutVolume({ entries: [entry('tower', set(7, 12)), entry('stack', set(60, 5))] })).toBe(300)
  })

  it('survives a kg → lb → kg round trip unchanged', () => {
    const S = {
      unit: 'kg',
      workouts: [{ d: '2026-12-01', entries: [entry('tower', set(7, 12)), entry('stack', set(60, 5))] }],
      exWeights: { tower: 7, stack: 60 },
    }
    const lb = convertStateUnit(S, 'lb')
    const towerLb = lb.workouts[0].entries[0]
    const stackLb = lb.workouts[0].entries[1]
    expect(towerLb.sets[0].w).toBe(7)              // pin 7 is pin 7 in a pound profile
    expect(stackLb.sets[0].w).toBe(132.5)          // 60 kg really is 132.5 lb
    expect(lb.exWeights.tower).toBe(7)
    expect(lb.exWeights.stack).toBe(132.5)
    expect(convertStateUnit(lb, 'kg').workouts[0].entries[0].sets[0].w).toBe(7)
  })

  it('stays out of the volume cached on a converted session', () => {
    const S = { unit: 'kg', workouts: [{ d: '2026-12-01', vol: 850, entries: [entry('tower', set(85, 10))] }] }
    expect(convertStateUnit(S, 'lb').workouts[0].vol).toBe(0)
  })

  it('produces no 1RM estimate, curve or record', () => {
    expect(bestSetOf(entry('tower', set(85, 5)))).toBe(null)
    expect(bestSetOf(entry('stack', set(85, 5)))).not.toBe(null)
    const S = { workouts: [{ d: '2026-12-01', entries: [entry('tower', set(85, 5))] }] }
    expect(e1rmSeries(S, 'tower')).toEqual([])
    expect(e1rmSeries({ workouts: [{ d: '2026-12-01', entries: [entry('stack', set(85, 5))] }] }, 'stack').length).toBe(1)
  })
})
