import type {
  CheckIn, FoodLogEntry, ISODate, MacroSet, MacroSettings, Settings,
  TdeeEstimate, TrendPoint, WeightEntry,
} from './types'
import { addDays, clamp, daysBetween, fmtInt, fmtSigned, round } from './util'

/**
 * A day only counts as "fully logged" for TDEE math above this intake.
 * Guards the estimate against days where only a snack was logged, which
 * would otherwise read as a huge phantom deficit.
 */
export const MIN_LOGGED_KCAL = 800

// ---------------------------------------------------------------------------
// Trend weight — exponentially weighted moving average over daily weigh-ins.
// Strips daily water/food noise so energy math sees the signal.
// ---------------------------------------------------------------------------

export function computeTrend(entries: WeightEntry[], alpha = 0.1): TrendPoint[] {
  const sorted = [...entries].sort((a, b) => (a.date < b.date ? -1 : 1))
  if (sorted.length === 0) return []
  let trend = sorted[0].weightLb
  const out: TrendPoint[] = [{ date: sorted[0].date, raw: sorted[0].weightLb, trend }]
  for (let i = 1; i < sorted.length; i++) {
    const e = sorted[i]
    const gap = Math.max(1, daysBetween(sorted[i - 1].date, e.date))
    // Missed days: apply the decay the skipped days would have contributed,
    // so trend responsiveness doesn't depend on weigh-in frequency.
    const effAlpha = 1 - Math.pow(1 - alpha, gap)
    // Outlier damping: a single wild weigh-in can move the trend only so far.
    const maxJump = Math.max(3.5, trend * 0.025)
    const innovation = clamp(e.weightLb - trend, -maxJump, maxJump)
    trend += effAlpha * innovation
    out.push({ date: e.date, raw: e.weightLb, trend })
  }
  return out
}

/** Latest trend point on or before `date`. */
export function trendAsOf(trend: TrendPoint[], date: ISODate): TrendPoint | undefined {
  let best: TrendPoint | undefined
  for (const p of trend) {
    if (p.date <= date) best = p
    else break
  }
  return best
}

// ---------------------------------------------------------------------------
// Prior — Mifflin-St Jeor BMR x activity factor. Used at cold start and
// blended out as real logged data accrues.
// ---------------------------------------------------------------------------

export function mifflinBMR(sex: 'male' | 'female', ageYears: number, heightIn: number, weightLb: number): number {
  const kg = weightLb * 0.45359237
  const cm = heightIn * 2.54
  const base = 10 * kg + 6.25 * cm - 5 * ageYears
  return sex === 'male' ? base + 5 : base - 161
}

export function ageOn(date: ISODate, birthYear: number): number {
  return Number(date.slice(0, 4)) - birthYear
}

// ---------------------------------------------------------------------------
// TDEE estimation — dynamic energy balance over a trailing window.
//   TDEE = mean_daily_intake − (trend_weight_change × kcal_per_lb) / span_days
// Blended toward the Mifflin prior when data is thin (cold start).
// ---------------------------------------------------------------------------

export interface TdeeInputs {
  weights: WeightEntry[]
  intakeByDate: Map<ISODate, number> // daily kcal totals; caller filters to logged days
  settings: Settings
  asOf: ISODate
}

export function estimateTdee({ weights, intakeByDate, settings, asOf }: TdeeInputs): TdeeEstimate {
  const { energy, profile } = settings
  const trend = computeTrend(weights.filter((w) => w.date <= asOf), energy.trendAlpha)
  const latest = trend.length ? trend[trend.length - 1] : undefined
  const weightForPrior = latest?.trend ?? profile.startWeightLb
  const bmr = mifflinBMR(profile.sex, ageOn(asOf, profile.birthYear), profile.heightIn, weightForPrior)
  const prior = bmr * energy.activityFactor

  // Window: starts at windowMinDays, expands to windowMaxDays as history accrues.
  const intakeDates = [...intakeByDate.keys()].filter((d) => d <= asOf).sort()
  const firstData = [trend[0]?.date, intakeDates[0]].filter(Boolean).sort()[0] as ISODate | undefined
  const windowDays = firstData
    ? clamp(daysBetween(firstData, asOf) + 1, energy.windowMinDays, energy.windowMaxDays)
    : energy.windowMinDays
  const windowStart = addDays(asOf, -(windowDays - 1))

  // Anchor the weight change on trend points: the last point at/just before
  // the window start (within 7 days, so sparse weigh-ins can't stretch the
  // span arbitrarily), else the first inside the window; through the last
  // point at/before asOf.
  const before = trendAsOf(trend, windowStart)
  const startP = before && daysBetween(before.date, windowStart) <= 7
    ? before
    : trend.find((p) => p.date >= windowStart)
  const endP = trendAsOf(trend, asOf)

  let trendDeltaLb: number | undefined
  let spanDays = 0
  const hasSpan = !!(startP && endP && startP.date < endP.date)
  if (hasSpan) {
    spanDays = daysBetween(startP!.date, endP!.date)
    trendDeltaLb = endP!.trend - startP!.trend
  }

  // Mean intake over the SAME days the weight change covers: [start, end).
  // A morning weigh-in reflects what was eaten before that day, so the end
  // date's intake hasn't reached the scale yet. Without a span, fall back to
  // the nominal window so intakeDaysUsed still reports logging coverage.
  const intakeFrom = hasSpan ? startP!.date : windowStart
  const intakeToExcl = hasSpan ? endP!.date : addDays(asOf, 1)
  const daysUsed = intakeDates.filter(
    (d) => d >= intakeFrom && d < intakeToExcl && (intakeByDate.get(d) ?? 0) >= MIN_LOGGED_KCAL,
  )
  const meanIntake = daysUsed.length
    ? daysUsed.reduce((s, d) => s + (intakeByDate.get(d) ?? 0), 0) / daysUsed.length
    : undefined

  let empirical: number | undefined
  // Minimum data before the empirical estimate is trusted at all.
  if (hasSpan && spanDays >= 10 && meanIntake !== undefined && daysUsed.length >= 8) {
    empirical = meanIntake - (trendDeltaLb! * energy.kcalPerLb) / spanDays
    empirical = clamp(empirical, 800, 6000)
  }

  // Blend weight ramps with intake coverage, weigh-in span, AND weigh-in
  // density — two weigh-ins a month apart shouldn't earn full trust, since
  // EWMA shrinkage understates the true delta with sparse data. Reaches 1.0
  // after ~24 fully-logged days spanning ~24 days with ~16 weigh-ins.
  let blendWeight = 0
  if (empirical !== undefined) {
    const weighInsInSpan = trend.filter((p) => p.date >= startP!.date && p.date <= endP!.date).length
    const intakeScore = clamp(daysUsed.length / 24, 0, 1)
    const spanScore = clamp(spanDays / 24, 0, 1)
    const densityScore = clamp(weighInsInSpan / 16, 0, 1)
    blendWeight = round(Math.min(intakeScore, spanScore, densityScore), 2)
  }

  const tdee = Math.round(blendWeight * (empirical ?? prior) + (1 - blendWeight) * prior)
  const confidence: TdeeEstimate['confidence'] =
    blendWeight >= 0.7 ? 'high' : blendWeight >= 0.35 ? 'medium' : 'low'

  return {
    date: asOf,
    tdee,
    empirical: empirical !== undefined ? Math.round(empirical) : undefined,
    prior: Math.round(prior),
    blendWeight,
    windowDays,
    intakeDaysUsed: daysUsed.length,
    meanIntake: meanIntake !== undefined ? Math.round(meanIntake) : undefined,
    trendDeltaLb: trendDeltaLb !== undefined ? round(trendDeltaLb, 2) : undefined,
    spanDays: spanDays || undefined,
    confidence,
  }
}

// ---------------------------------------------------------------------------
// Weekly check-in — turns the TDEE estimate into a calorie + macro target.
// ---------------------------------------------------------------------------

export function computeMacroTargets(kcal: number, weightLb: number, m: MacroSettings): MacroSet {
  const protein = Math.round(m.proteinMode === 'perLb' ? m.proteinPerLb * weightLb : m.proteinG)
  const fat = Math.round(m.fatFloorPerLb * weightLb)
  // Carbs fill whatever calories remain after the protein target and fat floor.
  const carbs = Math.max(0, Math.round((kcal - protein * 4 - fat * 9) / 4))
  return { kcal, protein, fat, carbs, fiber: m.fiberG }
}

export function buildCheckIn(
  est: TdeeEstimate,
  settings: Settings,
  prev: CheckIn | null,
  trendWeightLb: number,
): CheckIn {
  const { goal, macros, profile, energy } = settings
  const desiredDailyDelta = (goal.rateLbPerWeek * energy.kcalPerLb) / 7 // negative = deficit
  let target = est.tdee + desiredDailyDelta

  // Safety rails: never below ~BMR, never a surplus beyond +1000.
  const bmr = mifflinBMR(profile.sex, ageOn(est.date, profile.birthYear), profile.heightIn, trendWeightLb)
  target = clamp(target, Math.max(1200, bmr * 0.85), est.tdee + 1000)

  // Stability: a weekly update never moves the target more than 200 kcal.
  if (prev) target = clamp(target, prev.targetKcal - 200, prev.targetKcal + 200)
  target = Math.round(target / 5) * 5

  const macroTargets = computeMacroTargets(target, trendWeightLb, macros)

  const parts: string[] = []
  if (est.empirical !== undefined && est.meanIntake !== undefined) {
    parts.push(
      `Estimated expenditure ${fmtInt(est.tdee)} kcal — from ${est.intakeDaysUsed} logged days averaging ${fmtInt(est.meanIntake)} kcal while trend weight moved ${fmtSigned(est.trendDeltaLb ?? 0, 1)} lb over ${est.spanDays} days (empirical ${fmtInt(est.empirical)}, formula prior ${fmtInt(est.prior)}, ${Math.round(est.blendWeight * 100)}% data-driven).`,
    )
  } else {
    parts.push(
      `Not enough logged data yet, so expenditure is the Mifflin-St Jeor formula estimate: ${fmtInt(est.tdee)} kcal. It becomes data-driven as you log weight and food.`,
    )
  }
  parts.push(
    `Goal ${fmtSigned(goal.rateLbPerWeek, 1)} lb/week → ${fmtSigned(desiredDailyDelta)} kcal/day → target ${fmtInt(target)} kcal.`,
  )
  if (prev && Math.abs(target - prev.targetKcal) >= 5) {
    parts.push(`Previous target was ${fmtInt(prev.targetKcal)} kcal.`)
  }
  const floorKcal = macroTargets.protein * 4 + macroTargets.fat * 9
  if (macroTargets.carbs === 0 && floorKcal > target) {
    parts.push(
      `Heads up: the protein target and fat floor alone come to ${fmtInt(floorKcal)} kcal, above this calorie target — carbs are pinned at 0. Lower protein or the fat floor in Settings, or ease the goal rate.`,
    )
  }

  return {
    date: est.date,
    tdee: est,
    targetKcal: target,
    prevTargetKcal: prev?.targetKcal,
    macroTargets,
    rationale: parts.join(' '),
  }
}

// ---------------------------------------------------------------------------
// Analytics helpers
// ---------------------------------------------------------------------------

/** Sum food-log entries into a per-day kcal map; drops days under minKcal. */
export function dailyIntakeMap(entries: FoodLogEntry[], minKcal = 0): Map<ISODate, number> {
  const m = new Map<ISODate, number>()
  for (const e of entries) m.set(e.date, (m.get(e.date) ?? 0) + e.kcal)
  if (minKcal > 0) {
    for (const [d, k] of [...m]) if (k < minKcal) m.delete(d)
  }
  return m
}

/** Trend-weight slope in lb/week over the trailing lookback. */
export function rateOfChangePerWeek(trend: TrendPoint[], asOf: ISODate, lookbackDays = 14): number | undefined {
  const end = trendAsOf(trend, asOf)
  const start = trendAsOf(trend, addDays(asOf, -lookbackDays))
  if (!end || !start || start.date >= end.date) return undefined
  const days = daysBetween(start.date, end.date)
  if (days < 7) return undefined
  return ((end.trend - start.trend) / days) * 7
}

/** Historical expenditure series: the estimate as of each step through time. */
export function tdeeSeries(
  weights: WeightEntry[],
  intakeByDate: Map<ISODate, number>,
  settings: Settings,
  from: ISODate,
  to: ISODate,
  stepDays = 7,
): TdeeEstimate[] {
  const out: TdeeEstimate[] = []
  for (let d = from; d <= to; d = addDays(d, stepDays)) {
    out.push(estimateTdee({ weights, intakeByDate, settings, asOf: d }))
  }
  return out
}

export interface AdherenceStats {
  days: number
  daysLogged: number
  pctLogged: number
  avgIntake?: number
  avgVsTarget?: number // avg intake minus target
}

export function adherenceStats(
  intakeByDate: Map<ISODate, number>,
  targetKcal: number,
  asOf: ISODate,
  days = 7,
): AdherenceStats {
  const start = addDays(asOf, -(days - 1))
  const vals: number[] = []
  for (let d = start; d <= asOf; d = addDays(d, 1)) {
    const k = intakeByDate.get(d)
    if (k !== undefined && k >= MIN_LOGGED_KCAL) vals.push(k)
  }
  const avgIntake = vals.length ? Math.round(vals.reduce((s, x) => s + x, 0) / vals.length) : undefined
  return {
    days,
    daysLogged: vals.length,
    pctLogged: Math.round((vals.length / days) * 100),
    avgIntake,
    avgVsTarget: avgIntake !== undefined ? avgIntake - targetKcal : undefined,
  }
}

// ---------------------------------------------------------------------------
// Small shared math
// ---------------------------------------------------------------------------

export function sumMacros(list: MacroSet[]): MacroSet {
  const out: MacroSet = { kcal: 0, protein: 0, fat: 0, carbs: 0, fiber: 0 }
  for (const m of list) {
    out.kcal += m.kcal; out.protein += m.protein; out.fat += m.fat
    out.carbs += m.carbs; out.fiber += m.fiber
  }
  return out
}

export function scaleMacros(per100g: MacroSet, grams: number): MacroSet {
  const f = grams / 100
  return {
    kcal: round(per100g.kcal * f, 0),
    protein: round(per100g.protein * f, 1),
    fat: round(per100g.fat * f, 1),
    carbs: round(per100g.carbs * f, 1),
    fiber: round(per100g.fiber * f, 1),
  }
}

export function epley1RM(weight: number, reps: number): number {
  return reps <= 1 ? weight : weight * (1 + reps / 30)
}
