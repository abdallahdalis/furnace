import { getDB, notifyDbChange, wipeAll } from './db'
import { defaultSettings } from './profile'
import { SEED_EXERCISES, SEED_PROGRAM } from './program'
import type { FoodLogEntry, WeightEntry, WorkoutSession } from './types'
import { addDays, todayISO, uid } from './util'

// Deterministic PRNG so demo data (and QA on it) is reproducible.
function mulberry32(seed: number) {
  let a = seed
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * Replaces ALL data with ~5 weeks of plausible history: weight trending
 * −1 lb/week with daily noise, intake averaging ~2,350 kcal, and 9 workout
 * sessions with progressing loads. Lets you see the adaptive engine working
 * without waiting two weeks. Caller must confirm (it wipes real data).
 */
export async function loadDemoData(): Promise<void> {
  await wipeAll()
  const rnd = mulberry32(42)
  const days = 35
  const today = todayISO()
  const start = addDays(today, -(days - 1))

  const settings = defaultSettings()
  settings.profile.startDate = start
  settings.profile.startWeightLb = 180

  const db = await getDB()
  await db.put('settings', settings, 'singleton')
  {
    const tx = db.transaction(['exercises', 'programDays'], 'readwrite')
    for (const e of SEED_EXERCISES) await tx.objectStore('exercises').put(e)
    for (const d of SEED_PROGRAM) await tx.objectStore('programDays').put(d)
    await tx.done
  }

  const gauss = () => (rnd() + rnd() + rnd() + rnd() - 2) / 2 // ~N(0, 0.5)

  const weights: WeightEntry[] = []
  const foods: FoodLogEntry[] = []
  const meals: [string, number][] = [['Breakfast', 0.25], ['Lunch', 0.35], ['Dinner', 0.4]]
  const staples = [
    'Chicken thigh, cooked', 'Rice, white, cooked', 'Ground beef 90/10, cooked',
    'Lentils, cooked', 'Eggs, whole', 'Frozen mixed vegetables', 'Oats, dry', 'Banana',
  ]

  for (let i = 0; i < days; i++) {
    const date = addDays(start, i)
    const trueWeight = 180 - i / 7 // −1 lb/week
    if (rnd() > 0.12) {
      weights.push({ date, weightLb: Math.round((trueWeight + gauss() * 1.4) * 10) / 10, loggedAt: Date.parse(date) + 7 * 3600_000 })
    }
    if (rnd() > 0.1) {
      const dayKcal = 2350 + gauss() * 320
      for (const [slot, share] of meals) {
        const kcal = Math.round(dayKcal * share)
        const protein = Math.round((kcal * 0.3) / 4)
        const fat = Math.round((kcal * 0.27) / 9)
        const carbs = Math.round((kcal - protein * 4 - fat * 9) / 4)
        foods.push({
          id: uid(), date, slot,
          name: staples[Math.floor(rnd() * staples.length)],
          source: 'quick',
          kcal, protein, fat, carbs, fiber: Math.round(8 + rnd() * 6),
          loggedAt: Date.parse(date) + (slot === 'Breakfast' ? 8 : slot === 'Lunch' ? 13 : 19) * 3600_000,
        })
      }
    }
  }

  const workouts: WorkoutSession[] = []
  const dayIds = ['day-a', 'day-b', 'day-c']
  let w = 0
  for (let i = 2; i < days; i += 4) {
    const date = addDays(start, i)
    const programDay = SEED_PROGRAM.find((d) => d.id === dayIds[w % 3])!
    const startedAt = Date.parse(date) + 17 * 3600_000
    workouts.push({
      id: uid(), date, name: programDay.name, programDayId: programDay.id,
      startedAt, endedAt: startedAt + 55 * 60_000,
      entries: programDay.blocks
        .filter((b) => !b.exerciseId.startsWith('mob-'))
        .map((b) => {
          const base = b.exerciseId === 'hip-thrust' ? 135 : b.exerciseId === 'rdl' ? 115 : b.exerciseId === 'dead-bug' ? 0 : 30
          const weight = base === 0 ? 0 : base + Math.floor(w / 2) * 5
          return {
            exerciseId: b.exerciseId,
            name: SEED_EXERCISES.find((e) => e.id === b.exerciseId)?.name ?? b.exerciseId,
            sets: Array.from({ length: b.sets }, () => ({ weight, reps: b.repsLow + Math.floor(rnd() * (b.repsHigh - b.repsLow + 1)), done: true })),
          }
        }),
    })
    w++
  }

  {
    const tx = db.transaction(['weights', 'foodLog', 'workouts'], 'readwrite')
    for (const x of weights) await tx.objectStore('weights').put(x)
    for (const x of foods) await tx.objectStore('foodLog').put(x)
    for (const x of workouts) await tx.objectStore('workouts').put(x)
    await tx.done
  }
  notifyDbChange()
}
