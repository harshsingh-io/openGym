import { describe, it, expect } from 'vitest'
import { EXIDX, CATALOGUE } from './exercises.js'
import { musclesOf } from './muscles.js'
import { LIFTLOG_ID_MAP, liftlogCustomEx, makeLiftlogResolver, parseLiftlog } from './import-liftlog.js'
import { mergeImport } from './import-csv.js'

// The thirteen muscles and ten equipment values that LiftLog's catalogue actually uses across the
// exercises in the export; a value missing from either map would silently become 'custom'/'full body'.
const MUSCLES = ['Abdominals', 'Abductors', 'Biceps', 'Calves', 'Chest', 'Glutes', 'Hamstrings',
  'Lats', 'Lower Back', 'Quadriceps', 'Shoulders', 'Triceps', 'Upper Back']
const EQUIPMENT = ['Assisted', 'Barbell', 'Bodyweight', 'Cable', 'Dumbbell', 'EZ Bar', 'Machine',
  'Smith Machine', 'Unspecified', 'Weighted']

const ex = (over = {}) => ({ id: 'face-pull', name: 'Face Pulls (Cable, Rope)', muscle: 'Shoulders', eq: 'Cable', ...over })

describe('liftlog exercise resolution', () => {
  it('pins only ids the catalogue really has', () => {
    for (const [llId, catId] of Object.entries(LIFTLOG_ID_MAP)) {
      expect(EXIDX[catId], `${llId} -> ${catId}`).toBeTruthy()
    }
  })

  it('maps every equipment value to a spelling the catalogue uses', () => {
    const known = new Set(CATALOGUE.map(e => e.eq))
    for (const eq of EQUIPMENT) {
      const got = liftlogCustomEx(ex({ eq })).eq
      expect(known.has(got), `${eq} -> ${got} is not a catalogue equipment`).toBe(true)
    }
  })

  // The point of writing the muscle to `tg`: muscleWeightsOf resolves it at primary weight instead
  // of falling back to the body-part average, so an imported lift shades the real muscle.
  it('maps every muscle to one the balance map can shade at primary weight', () => {
    for (const muscle of MUSCLES) {
      const m = musclesOf(liftlogCustomEx(ex({ muscle })))
      expect(Object.values(m), muscle).toContain(1)
    }
  })

  it('derives ids from the liftlog id, not at random', () => {
    expect(liftlogCustomEx(ex()).id).toBe(liftlogCustomEx(ex({ name: 'renamed since' })).id)
    expect(liftlogCustomEx(ex()).id).not.toBe(liftlogCustomEx(ex({ id: 'crunches' })).id)
  })

  it('reuses an exercise the user already has rather than making a second one', () => {
    const cat = { 'face-pull': ex() }
    const mine = liftlogCustomEx(ex())
    const r = makeLiftlogResolver(cat, [mine])
    expect(r.resolve('face-pull')).toBe(mine.id)
    expect(r.createdCount(new Set([mine.id]))).toBe(0)
  })

  it('pins a verified match and invents the rest, counting only what was used', () => {
    const cat = { 'dead-bug': { id: 'dead-bug', name: 'Dead Bug', muscle: 'Abdominals', eq: 'Bodyweight' }, 'face-pull': ex() }
    const r = makeLiftlogResolver(cat)
    expect(r.resolve('dead-bug')).toBe('0276')
    const invented = r.resolve('face-pull')
    expect(invented).not.toBe('0276')
    expect(r.matchedCount(new Set(['0276']))).toBe(1)
    expect(r.createdCount(new Set([invented]))).toBe(1)
    expect(r.createdCount(new Set())).toBe(0)   // resolved but unused is not put in the library
    expect(r.resolve('nope')).toBe(null)
  })
})

/* ------------------------------------------------------------- parsing ---- */

const CAT = {
  'cable-row': { id: 'cable-row', name: 'Seated Cable Row', muscle: 'Upper Back', eq: 'Cable' },
  'cable-fly': { id: 'cable-fly', name: 'Cable Fly', muscle: 'Chest', eq: 'Cable' },
  'dead-bug': { id: 'dead-bug', name: 'Dead Bug', muscle: 'Abdominals', eq: 'Bodyweight' },
}
const sess = (items, over = {}) => ({
  id: 's1', title: 'Pull', performedAt: '2026-12-12T19:53:31.657+05:30',
  endedAt: '2026-12-12T21:01:14.798+05:30', bodyweightKg: 80, items, ...over,
})
const st = (load, count, over = {}) => ({ id: 'x' + Math.random(), type: 'normal', load, effort: { kind: 'reps', count }, done: true, ...over })

describe('liftlog session parsing', () => {
  it('rejects anything that is not an export', () => {
    expect(parseLiftlog(null).error).toBe('unrecognised')
    expect(parseLiftlog({ sessions: 'nope' }).error).toBe('unrecognised')
  })

  it('reads each load variant the way liftlog values it', () => {
    const p = parseLiftlog({ sessions: [sess([
      { exerciseId: 'cable-row', sets: [st({ kind: 'machineKg', kg: 36 }, 12)] },
      { exerciseId: 'cable-row', sets: [st({ kind: 'barbell', totalKg: 60, barKg: 20 }, 5)] },
      { exerciseId: 'cable-row', sets: [st({ kind: 'plateLoaded', plateKg: 10, perSide: true }, 8)] },
      { exerciseId: 'cable-row', sets: [st({ kind: 'dumbbell', kg: 12.5, hands: 2 }, 10)] },
      { exerciseId: 'cable-row', sets: [st({ kind: 'bodyweight', addedKg: 5 }, 6)] },
      { exerciseId: 'cable-row', sets: [st({ kind: 'assisted', assistKg: 70 }, 9)] },
    ])] }, { catalogue: CAT })
    const w = p.workouts[0].entries.map(e => [e.sets[0].w, e.bodyweight, e.dbLoad])
    expect(w).toEqual([
      [36, undefined, undefined],      // the number on the stack
      [60, undefined, undefined],      // the whole bar, plates included
      [20, undefined, undefined],      // 10 per side is 20 on the thing
      [12.5, undefined, 'each'],       // what is stamped on one bell, counted twice for volume
      [5, true, undefined],            // weight ADDED to the body
      [70, undefined, undefined],      // the help given
    ])
  })

  it('keeps a pin number out of kilograms, tonnage and the unit switch', () => {
    const p = parseLiftlog({ sessions: [sess([
      { exerciseId: 'cable-row', sets: [st({ kind: 'stack', step: 85, machineId: 'cable-tower' }, 10)] },
    ])] }, { catalogue: CAT, unit: 'lb' })
    expect(p.workouts[0].entries[0].arbitrary).toBe(true)
    expect(p.workouts[0].entries[0].sets[0].w).toBe(85)   // not 187.4
    expect(p.workouts[0].vol).toBe(0)
    expect(p.customEx.find(c => c.n === 'seated cable row').arbitrary).toBe(true)
  })

  // The bug this file's arbitraryEx comment describes: an exercise logged on the tower some days
  // and a kg machine others. Flagging the exercise pulled the kg days out of the tonnage too.
  it('does not let a mixed exercise rewrite the days it was logged in kilograms', () => {
    const p = parseLiftlog({ sessions: [
      sess([{ exerciseId: 'cable-fly', sets: [st({ kind: 'stack', step: 50, machineId: 'cable-tower' }, 12)] }], { id: 'a', performedAt: '2026-12-01T10:00:00.000+05:30' }),
      sess([{ exerciseId: 'cable-fly', sets: [st({ kind: 'machineKg', kg: 20 }, 12)] }], { id: 'b', performedAt: '2026-12-03T10:00:00.000+05:30' }),
    ] }, { catalogue: CAT })
    const [pin, real] = p.workouts
    expect(pin.entries[0].arbitrary).toBe(true)
    expect(real.entries[0].arbitrary).toBe(false)          // written, not left to the fallback
    expect(pin.vol).toBe(0)
    expect(real.vol).toBe(240)
    // and the exercise itself carries no flag, so it can never contradict either day
    expect(p.customEx.find(c => c.n === 'cable fly').arbitrary).toBeUndefined()
  })

  it('folds a drop row onto the set it dropped from', () => {
    const p = parseLiftlog({ sessions: [sess([{ exerciseId: 'cable-row', sets: [
      { id: 's1', type: 'normal', load: { kind: 'machineKg', kg: 40 }, effort: { kind: 'reps', count: 7 }, done: true },
      { id: 's2', type: 'drop', dropOf: 's1', load: { kind: 'machineKg', kg: 35 }, effort: { kind: 'reps', count: 5 }, done: true },
    ] }])] }, { catalogue: CAT })
    const sets = p.workouts[0].entries[0].sets
    expect(sets.length).toBe(1)
    expect(sets[0].type).toBe('dropset')
    expect(sets[0].drops).toEqual([{ w: 35, r: 5 }])
    expect(p.drops).toBe(1)
  })

  it('carries per-side reps as the total, timed sets as seconds, and warm-ups as a phase', () => {
    const p = parseLiftlog({ sessions: [sess([
      { exerciseId: 'cable-row', sets: [st({ kind: 'dumbbell', kg: 10, hands: 1 }, 0, { effort: { kind: 'repsPerSide', left: 10, right: 8 } })] },
      { exerciseId: 'dead-bug', sets: [st({ kind: 'bodyweight', addedKg: 0 }, 0, { effort: { kind: 'duration', seconds: 60 } })] },
      { exerciseId: 'cable-fly', sets: [st({ kind: 'machineKg', kg: 20 }, 10, { type: 'warmup' })] },
    ])] }, { catalogue: CAT })
    const [side, timed, warm] = p.workouts[0].entries
    expect([side.side, side.sets[0].r]).toEqual([true, 18])
    expect([timed.mode, timed.sets[0].sec]).toEqual(['time', 60])
    expect(warm.sets[0].phase).toBe('warmup')
    expect(warm.topW).toBe(null)          // a warm-up is not a top set
    // Only the per-side bell is weighed: 10 kg × 18 reps across both sides. The warm-up is left
    // out as everywhere else, and a timed hold has no reps to multiply.
    expect(p.workouts[0].vol).toBe(180)
  })

  it('takes the calendar day from the logged offset, not the reader timezone', () => {
    const p = parseLiftlog({ sessions: [sess([{ exerciseId: 'cable-row', sets: [st({ kind: 'machineKg', kg: 20 }, 5)] }],
      { performedAt: '2026-12-12T00:30:00.000+05:30' })] }, { catalogue: CAT })
    expect(p.workouts[0].d).toBe('2026-12-12')
  })

  it('skips an exercise no catalogue knows rather than guessing at it', () => {
    const p = parseLiftlog({ sessions: [sess([{ exerciseId: 'not-a-real-liftlog-id', sets: [st({ kind: 'machineKg', kg: 20 }, 5)] }])] })
    expect(p.workouts.length).toBe(0)
    expect(p.skipped).toBe(1)
  })

  it('defaults to the bundled liftlog catalogue, so a real export needs no wiring', () => {
    const p = parseLiftlog({ sessions: [sess([
      { exerciseId: 'triceps-rope-pushdown', sets: [st({ kind: 'stack', step: 50, machineId: 'cable-tower' }, 12)] },
      { exerciseId: 'dead-bug', sets: [st({ kind: 'bodyweight', addedKg: 0 }, 15)] },
    ])] })
    const [rope, bug] = p.workouts[0].entries
    expect(p.customEx.find(c => c.n === 'triceps rope pushdown')).toMatchObject({ eq: 'cable', tg: 'triceps', bp: 'upper arms', arbitrary: true })
    expect(rope.arbitrary).toBe(true)
    expect(bug.id).toBe('0276')           // dead bug is one of the verified catalogue matches
    expect(p.matched).toBe(1)
  })

  it('applies workouts and weigh-ins together, and is idempotent', () => {
    const data = { sessions: [sess([{ exerciseId: 'cable-row', sets: [st({ kind: 'machineKg', kg: 36 }, 12)] }])],
      body: [{ date: '2026-08-01T21:06:05.287+05:30', bodyweightKg: 80.5, waistCm: 82 }] }
    const S = { unit: 'kg', workouts: [], customEx: [], bodyweight: [], exWeights: {} }
    const first = mergeImport(S, parseLiftlog(data, { catalogue: CAT, customEx: S.customEx }))
    expect([first.added, first.bodyweightAdded]).toEqual([1, 1])
    expect(S.customEx.length).toBe(1)
    expect(S.exWeights[S.workouts[0].entries[0].id]).toEqual({ w: 36, d: '2026-12-12' })
    const again = mergeImport(S, parseLiftlog(data, { catalogue: CAT, customEx: S.customEx }))
    expect([again.added, again.bodyweightAdded]).toEqual([0, 0])
    expect(S.workouts.length).toBe(1)
    expect(S.customEx.length).toBe(1)
  })
})
