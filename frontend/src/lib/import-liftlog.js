/**
 * LiftLog import — exercise resolution.
 *
 * LiftLog keeps a 429-exercise catalogue of its own, hand-fitted to one gym, so its names carry
 * the detail that gym actually has ("Incline Dumbbell Press (30°)", "Seated Cable Row (V-handle)").
 * Matching those onto this app's 6,554-exercise catalogue by name is where the data gets quietly
 * corrupted: the nearest catalogue name is usually the right movement plus a qualifier the lift
 * does not have — "Bicep Curl (Machine)" matched *smith machine bicep curl*, "Overhead Tricep
 * Extension (DB)" matched *seated reverse grip one arm* overhead tricep extension. Attaching a
 * few hundred real sets to the wrong lift is worse than having no match at all.
 *
 * So the rule is narrow: a catalogue id is used only where the catalogue name describes the lift
 * exactly, which is LIFTLOG_ID_MAP below and nothing else. Every other exercise is imported as
 * the user's own (customEx), keeping LiftLog's name, equipment and muscle. The cost is that a
 * custom exercise has no illustration; the benefit is that no set lands under a lift that was
 * never performed.
 *
 * Mirrors makeResolver in import-hevy.js — same priorCustom-first ordering, same id derivation,
 * for the same reason (one exercise keeps one id across devices and repeat imports).
 */
import { EXIDX, canonicalExId } from './exercises.js'
import { importId, priorCustom } from './import-csv.js'
import { workoutVolume } from './history.js'
import { LIFTLOG_CATALOGUE } from './liftlog-catalogue.js'
import { convertWeight, convertBodyWeight } from './units.js'

// LiftLog equipment → the spellings this app's catalogue uses, so the equipment filter and the
// library's grouping treat an imported lift like any other. "Unspecified" is LiftLog's "I did not
// record what this was loaded with" (its Bulgarian split squat); body weight is the honest floor.
const LL_EQ = {
  Assisted: 'assisted',
  Band: 'resistance band',
  Barbell: 'barbell',
  Bodyweight: 'body weight',
  Cable: 'cable',
  Cardio: 'body weight',
  Dumbbell: 'dumbbell',
  'EZ Bar': 'ez barbell',
  Kettlebell: 'kettlebell',
  Landmine: 'landmine',
  Machine: 'leverage machine',
  'Medicine Ball': 'medicine ball',
  Plate: 'weight plate',
  'Smith Machine': 'smith machine',
  Suspension: 'suspension trainer',
  'Trap Bar': 'trap bar',
  Unspecified: 'body weight',
  Weighted: 'weighted',
}

// LiftLog muscle → body part. The muscle name itself is written to `tg` verbatim (lowercased):
// lib/muscles.js already aliases all thirteen of LiftLog's spellings, so an imported exercise
// shades the balance map on its real muscle at primary weight, not on the body-part average that
// muscleWeightsOf falls back to for a custom exercise. `bp` still matters for library grouping.
const LL_BP = {
  Abdominals: 'waist',
  Abductors: 'upper legs',
  Adductors: 'upper legs',
  Biceps: 'upper arms',
  Calves: 'lower legs',
  Cardio: 'cardio',
  Chest: 'chest',
  Forearms: 'lower arms',
  'Full Body': 'full body',
  Glutes: 'upper legs',
  Hamstrings: 'upper legs',
  Lats: 'back',
  'Lower Back': 'back',
  Neck: 'neck',
  Other: 'full body',
  Quadriceps: 'upper legs',
  Shoulders: 'shoulders',
  Traps: 'neck',          // ALIAS maps 'traps' to trapezius; `bp` only groups the library
  Triceps: 'upper arms',
  'Upper Back': 'back',
}

/**
 * LiftLog exercise id → catalogue id, for the lifts where the catalogue name is the same movement
 * with no qualifier added or dropped. Verified by reading both names side by side; six candidates
 * an automatic matcher was confident about were rejected here and import as custom instead
 * (machine chest press, assisted pull-up, 30° incline dumbbell press, seated calf raise, dumbbell
 * overhead triceps extension, machine bicep curl).
 */
export const LIFTLOG_ID_MAP = {
  'lat-pulldown-cable': '2291',            // cable wide grip lat pulldown
  'hammer-curl-cable': '0166',             // cable hammer curl
  'hammer-curl-dumbbell': '0313',          // dumbbell hammer curl
  'lateral-raise-dumbbell': '0334',        // dumbbell lateral raise
  'lateral-raise-cable': '0178',           // cable lateral raise
  'butterfly-pec-deck': '1030',            // lever pec deck fly
  'romanian-deadlift-dumbbell': '1459',    // dumbbell romanian deadlift
  'romanian-deadlift-barbell': '0085',     // barbell romanian deadlift
  'deadlift-dumbbell': '0300',             // dumbbell deadlift
  'bench-press-smith-machine': '0748',     // smith bench press
  'shoulder-press-dumbbell': '0405',       // dumbbell seated shoulder press
  'standing-calf-raise-dumbbell': '0417',  // dumbbell standing calf raise
  'standing-calf-raise-smith': '0773',     // smith standing leg calf raise
  'hanging-leg-raise': '0472',             // hanging leg raise
  'dead-bug': '0276',                      // dead bug
}

/** One custom exercise from a LiftLog catalogue entry. */
export function liftlogCustomEx(ex) {
  const name = String(ex?.name || '').trim()
  if (!name) return null
  return {
    id: importId('im', 'LiftLog|' + ex.id),
    n: name.toLowerCase(),
    custom: true,
    eq: LL_EQ[ex.eq] || 'custom',
    tg: String(ex.muscle || '').toLowerCase(),
    desc: '',
    bp: LL_BP[ex.muscle] || 'full body',
  }
}

/**
 * Resolver over a LiftLog catalogue keyed by id. `customEx` is what the user already has, so a
 * second import of the same export reuses those ids instead of duplicating the library.
 * `created` is only what the caller actually used — see the same note in import-hevy.js.
 */
export function makeLiftlogResolver(catalogue, customEx = []) {
  const byId = new Map(Object.entries(catalogue || {}))
  const created = new Map()
  const matchedIds = new Set()

  const resolve = liftlogId => {
    const ex = byId.get(liftlogId)
    if (!ex) return null
    const own = priorCustom(customEx, importId('im', 'LiftLog|' + liftlogId), ex.name)
    if (own) return own.id
    const pinned = canonicalExId(LIFTLOG_ID_MAP[liftlogId])
    if (pinned && EXIDX[pinned]) {
      matchedIds.add(pinned)
      return pinned
    }
    let c = created.get(liftlogId)
    if (!c) {
      c = liftlogCustomEx(ex)
      if (!c) return null
      created.set(liftlogId, c)
    }
    return c.id
  }

  const kept = used => [...created.values()].filter(c => used.has(c.id))
  return {
    resolve,
    customEx: kept,
    matchedCount: used => [...matchedIds].filter(id => used.has(id)).length,
    createdCount: used => kept(used).length,
  }
}

/* ------------------------------------------------------------ sessions ---- */

const num = v => (Number.isFinite(Number(v)) ? Number(v) : 0)

/**
 * One LiftLog `load` as a weight plus the entry flags it implies. LiftLog types its load as a
 * nine-variant union and resolves it through `effectiveKg`; this follows that function's own
 * arithmetic rather than the field names, which do not all mean what they look like.
 *
 *   machineKg     the number on the stack                      → as it is
 *   barbell       `totalKg` is the whole bar, plates included   → as it is
 *   plateLoaded   `perSide` doubles it; an apparatus adds       → plateKg × 2 + apparatus
 *   dumbbell      `kg` is what is stamped on ONE bell, and two  → as it is, counted per bell
 *                 of them is twice the systemic load            (dbLoad 'each', volumeFactor)
 *   stack         `step` is the figure printed by the selector, → as it is, arbitrary
 *                 on a scale that is not kilograms: LiftLog
 *                 will not convert one without a measured
 *                 calibration for that machine, and refuses
 *                 to "invent kilograms" in its absence
 *   bodyweight    `addedKg` is weight ADDED to the body         → as it is, bodyweight
 *   assisted      `assistKg` is the help given, not the load    → as it is, on assisted equipment
 */
function loadOf(L) {
  switch (L?.kind) {
    case 'machineKg': return { w: num(L.kg) }
    case 'barbell': return { w: num(L.totalKg) }
    case 'plateLoaded': return { w: num(L.plateKg) * (L.perSide ? 2 : 1) + num(L.apparatusKg) }
    case 'dumbbell': return { w: num(L.kg), hands: L.hands === 2 ? 2 : 1 }
    case 'stack': return { w: num(L.step), arbitrary: true }
    case 'bodyweight': return { w: num(L.addedKg), bodyweight: true }
    case 'assisted': return { w: num(L.assistKg) }
    default: return { w: 0 }
  }
}

/**
 * One LiftLog `effort`. A per-side count becomes the total across both sides, which is exactly
 * what this app stores for a unilateral exercise (history.js isPerSide: "You still log what you
 * did: 16, the total across both sides"), so the two conventions already agree.
 */
function effortOf(e) {
  if (e?.kind === 'repsPerSide') return { r: num(e.left) + num(e.right), side: true }
  if (e?.kind === 'duration') return { sec: num(e.seconds), timed: true }
  return { r: num(e.count) }
}

/**
 * Parse a LiftLog export (`{ v, sessions, body, settings }`) into this app's import shape, so
 * mergeImport can apply it like any other — it already dedupes custom exercises by name, merges
 * by day and seeds the weight suggestions.
 *
 * `catalogue` maps LiftLog exercise id → its catalogue entry ({ name, muscle, eq }), defaulting to
 * the bundled copy of LiftLog's own (lib/liftlog-catalogue.js) — its export carries only an id and
 * name per logged item, so the muscle and equipment have to come from somewhere. An exercise the
 * catalogue does not know is skipped rather than guessed at.
 *
 * LiftLog stores kilograms throughout. A pound profile gets them converted here, per set, the way
 * import-csv does — except for an arbitrary load, which is not a mass and is never converted.
 */
export function parseLiftlog(data, { catalogue = LIFTLOG_CATALOGUE, customEx = [], unit = 'kg' } = {}) {
  const sessions = Array.isArray(data?.sessions) ? data.sessions : null
  if (!sessions) return { error: 'unrecognised' }
  const R = makeLiftlogResolver(catalogue, customEx)
  const kg = w => (unit === 'lb' ? convertWeight(w, 'kg', 'lb') : w)

  // Which exercises are loaded by a pin number. Collected over the whole export first, because
  // the exercise-level flag is a fallback for entries that do not carry their own and so must
  // never contradict one: an exercise flagged arbitrary would silently pull every unflagged
  // entry of it out of the tonnage, including days it was logged in real kilograms.
  //
  // Three of these exercises are genuinely both — a cable fly done on the unmarked tower some
  // days and on a kg-marked machine others. So an exercise only counts as arbitrary when EVERY
  // set on it is a pin, and a mixed one gets its answer written onto each entry instead. No
  // single entry mixes the two (checked across the export), so a per-entry answer is always
  // unambiguous; what a day was logged on is a fact about that day.
  const kindsByEx = new Map()
  for (const s of sessions) {
    for (const item of s?.items || []) {
      const ks = kindsByEx.get(item?.exerciseId) || new Set()
      for (const st of item?.sets || []) ks.add(st?.load?.kind)
      kindsByEx.set(item?.exerciseId, ks)
    }
  }
  const isPin = ks => ks.size === 1 && ks.has('stack')
  const arbitraryEx = new Set([...kindsByEx].filter(([, ks]) => isPin(ks)).map(([id]) => id))
  const mixedEx = new Set([...kindsByEx].filter(([, ks]) => !isPin(ks) && ks.has('stack')).map(([id]) => id))

  let setCount = 0, dropped = 0, skippedItems = 0, rirSets = 0
  const workouts = []
  for (const s of sessions) {
    const iso = String(s?.performedAt || '')
    const d = iso.slice(0, 10)
    // The timestamp already carries the offset it was logged at, so the calendar day is read off
    // the string rather than through a Date, which would re-read a 00:30 IST session as the day
    // before for anyone running the app in another zone.
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) { skippedItems++; continue }
    const start = Date.parse(iso)
    const end = Date.parse(s?.endedAt || '')

    const entries = []
    for (const item of s?.items || []) {
      const id = R.resolve(item?.exerciseId)
      if (!id) { skippedItems++; continue }
      const flags = {}
      const byId = new Map()
      const rows = []
      for (const st of item?.sets || []) {
        const L = loadOf(st?.load)
        const E = effortOf(st?.effort)
        if (L.arbitrary) flags.arbitrary = true
        if (L.bodyweight) flags.bodyweight = true
        if (L.hands === 2) flags.hands2 = true
        if (E.side) flags.side = true
        if (E.timed) flags.timed = true
        const row = {
          w: L.arbitrary ? L.w : kg(L.w),
          ...(E.timed ? { sec: E.sec } : { r: E.r }),
          done: st?.done === true,
          ...(st?.type === 'warmup' ? { phase: 'warmup' } : {}),
          ...(st?.rir != null ? { rir: num(st.rir) } : {}),
        }
        // A LiftLog drop set is its own row pointing at the set it dropped from; here a drop rides
        // on that set as one of its `drops`, so it is folded in rather than added to the array.
        if (st?.type === 'drop' && byId.has(st.dropOf)) {
          const parent = byId.get(st.dropOf)
          parent.type = 'dropset'
          ;(parent.drops = parent.drops || []).push({ w: row.w, r: row.r ?? 0 })
          dropped++
          continue
        }
        byId.set(st?.id, row)
        rows.push(row)
        setCount++
        if (row.rir != null) rirSets++
      }
      if (!rows.length) continue
      const work = rows.filter(r => r.phase !== 'warmup')
      entries.push({
        id,
        sets: rows,
        topW: Math.max(0, ...work.map(r => r.w || 0)) || null,
        // An exercise that is sometimes a pin and sometimes kilograms says so per entry, so the
        // exercise-level fallback can never reach back and rewrite a day it does not describe.
        ...(flags.arbitrary ? { arbitrary: true } : mixedEx.has(item?.exerciseId) ? { arbitrary: false } : {}),
        ...(flags.bodyweight ? { bodyweight: true } : {}),
        ...(flags.side ? { side: true } : {}),
        ...(flags.timed ? { mode: 'time' } : {}),
        // Two bells is twice the systemic load; this is the setting that tells volumeFactor so.
        ...(flags.hands2 ? { dbLoad: 'each' } : {}),
        ...(item?.note ? { note: String(item.note).slice(0, 280) } : {}),
      })
    }
    if (!entries.length) continue

    const w = {
      id: importId('iw', 'LiftLog|' + (s?.id || iso)),
      d,
      start: Number.isFinite(start) ? start : Date.parse(d + 'T18:00:00'),
      end: Number.isFinite(end) && end > start ? end : (Number.isFinite(start) ? start : 0),
      routineId: null,                       // LiftLog's routine ids mean nothing to this app
      name: String(s?.title || 'LiftLog').slice(0, 120),
      entries,
      prs: [],
    }
    if (s?.bodyweightKg != null) w.bw = unit === 'lb' ? convertBodyWeight(s.bodyweightKg, 'kg', 'lb') : s.bodyweightKg
    // Through workoutVolume rather than summed here, so the arbitrary-load rule is applied in
    // exactly one place and a stored total can never disagree with the set list it came from.
    w.vol = workoutVolume(w)
    workouts.push(w)
  }

  workouts.sort((a, b) => (a.d === b.d ? a.start - b.start : a.d < b.d ? -1 : 1))
  const used = new Set(workouts.flatMap(w => w.entries.map(e => e.id)))
  // A generated custom's id is derived from the LiftLog id, so the way back is that derivation
  // run once over the catalogue rather than a second field stored on every exercise.
  const fromCustomId = new Map(Object.keys(catalogue).map(id => [importId('im', 'LiftLog|' + id), id]))
  const created = R.customEx(used).map(c => (arbitraryEx.has(fromCustomId.get(c.id)) ? { ...c, arbitrary: true } : c))

  // Weigh-ins are their own import kind; waist measurements have nowhere to go here and are left.
  const bodyweight = (Array.isArray(data?.body) ? data.body : [])
    .filter(b => b?.date && b?.bodyweightKg != null)
    .map(b => ({ d: String(b.date).slice(0, 10), w: unit === 'lb' ? convertBodyWeight(b.bodyweightKg, 'kg', 'lb') : b.bodyweightKg, t: Date.parse(b.date) || undefined }))

  const arbitrarySets = workouts.reduce((n, w) =>
    n + w.entries.reduce((m, e) => m + (e.arbitrary === true ? e.sets.length : 0), 0), 0)

  return {
    kind: 'workouts', source: 'LiftLog', workouts, customEx: created, bodyweight,
    matched: R.matchedCount(used), created: R.createdCount(used),
    sets: setCount, drops: dropped, skipped: skippedItems,
    // What the shared import summary sheet reads, so LiftLog shows the same review as a CSV:
    // the names about to be added as the user's own, and whether sets came rated.
    unmatchedNames: created.map(c => c.n).sort(),
    rirSets, rpeSets: 0,                        // LiftLog rates in RIR only
    // LiftLog stores kilograms and says so, so the sheet's "doesn't say which unit it uses"
    // caveat does not apply; `converted` is true only when the profile is not in kg.
    fileUnit: 'kg', mixedUnits: false, converted: unit !== 'kg',
    // Sets whose load is the machine's own scale (isArbitrary) — called out in the summary,
    // because they are imported as logged and deliberately left out of every kg total.
    arbitrarySets,
    from: workouts[0]?.d || null, to: workouts[workouts.length - 1]?.d || null,
  }
}
