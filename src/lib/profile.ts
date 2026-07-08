import { getSettings, putExercises, putProgramDays, saveSettings } from './db'
import { SEED_EXERCISES, SEED_PROGRAM } from './program'
import type { Settings } from './types'
import { todayISO } from './util'

export function defaultSettings(): Settings {
  return {
    profile: {
      // Neutral template defaults — set your own in Settings on first run,
      // or import a backup. Nothing here is personal to any user.
      sex: 'male',
      birthYear: 1995,
      heightIn: 70,
      startWeightLb: 175,
      startDate: todayISO(),
    },
    goal: {
      rateLbPerWeek: -1,
      targetWeightLb: 165,
      targetBodyFatPct: 15,
    },
    energy: {
      trendAlpha: 0.1,
      windowMinDays: 14,
      windowMaxDays: 28,
      activityFactor: 1.45,
      kcalPerLb: 3500,
    },
    macros: {
      proteinMode: 'fixed',
      proteinG: 160,
      proteinPerLb: 1.0,
      fatFloorPerLb: 0.35,
      fiberG: 30,
    },
    mealSlots: ['Breakfast', 'Lunch', 'Dinner', 'Snacks'],
  }
}

/** First-run seeding: settings + workout program. Idempotent. */
export async function seedIfEmpty(): Promise<void> {
  const existing = await getSettings()
  if (existing) return
  await saveSettings(defaultSettings())
  await putExercises(SEED_EXERCISES)
  await putProgramDays(SEED_PROGRAM)
}
