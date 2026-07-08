import { buildCheckIn, computeTrend, dailyIntakeMap, estimateTdee, MIN_LOGGED_KCAL } from './algorithm'
import { getFoodLogRange, getLatestCheckIn, getSettings, getWeights, putCheckIn } from './db'
import type { CheckIn, ISODate } from './types'
import { addDays, daysBetween, todayISO } from './util'

async function computeCheckInFor(asOf: ISODate, prev: CheckIn | null): Promise<CheckIn> {
  const settings = await getSettings()
  if (!settings) throw new Error('settings not seeded')
  const weights = await getWeights()
  // Lookback covers the estimation window plus slack for the span anchor
  // reaching before the window start — tracks the user's windowMaxDays setting.
  const lookback = settings.energy.windowMaxDays + 21
  const logs = await getFoodLogRange(addDays(asOf, -lookback), asOf)
  const intakeByDate = dailyIntakeMap(logs, MIN_LOGGED_KCAL)
  const est = estimateTdee({ weights, intakeByDate, settings, asOf })
  const trend = computeTrend(weights.filter((w) => w.date <= asOf), settings.energy.trendAlpha)
  const trendWeight = trend.length ? trend[trend.length - 1].trend : settings.profile.startWeightLb
  return buildCheckIn(est, settings, prev, trendWeight)
}

/**
 * Idempotent weekly check-in: creates one if none exists or the latest is
 * 7+ days old. Returns the check-in currently in force.
 */
export async function ensureWeeklyCheckIn(asOf: ISODate = todayISO()): Promise<CheckIn> {
  const latest = await getLatestCheckIn()
  if (latest && daysBetween(latest.date, asOf) < 7) return latest
  const fresh = await computeCheckInFor(asOf, latest)
  await putCheckIn(fresh)
  return fresh
}

/**
 * Recompute today's check-in immediately (used when settings change, so the
 * new target applies right away instead of next week).
 *
 * `respectClamp: false` (goal changes): the ±200 kcal stability clamp is
 * skipped — a deliberate goal change is allowed to move the target as far as
 * the math says. `respectClamp: true` (profile/macro/energy tweaks): the
 * clamp holds, so tuning a knob can't yank the calorie target.
 */
export async function forceCheckIn(
  asOf: ISODate = todayISO(),
  opts: { respectClamp?: boolean } = {},
): Promise<CheckIn> {
  const latest = await getLatestCheckIn()
  const fresh = await computeCheckInFor(asOf, opts.respectClamp ? latest : null)
  if (latest) fresh.prevTargetKcal = latest.targetKcal
  await putCheckIn(fresh) // keyed by date, so a same-day recompute replaces
  return fresh
}

/** True when the latest check-in is from today (used to show the "new target" banner). */
export function isCheckInNew(c: CheckIn | null | undefined): boolean {
  return !!c && c.date === todayISO() && c.prevTargetKcal !== undefined
}
