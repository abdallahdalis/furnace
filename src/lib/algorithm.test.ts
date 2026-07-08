import { describe, expect, it } from 'vitest'
import {
  MIN_LOGGED_KCAL,
  adherenceStats,
  buildCheckIn,
  computeMacroTargets,
  computeTrend,
  dailyIntakeMap,
  epley1RM,
  estimateTdee,
  mifflinBMR,
  rateOfChangePerWeek,
  scaleMacros,
  sumMacros,
} from './algorithm'
import { defaultSettings } from './profile'
import type {
  CheckIn, FoodLogEntry, ISODate, Settings, TdeeEstimate, WeightEntry,
} from './types'
import { addDays } from './util'

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const D0: ISODate = '2026-01-01'
const d = (i: number): ISODate => addDays(D0, i)

const w = (i: number, lb: number): WeightEntry => ({ date: d(i), weightLb: lb, loggedAt: 0 })

/** Daily weigh-ins for `n` days starting at `startLb`, moving `deltaPerDay` lb/day. */
function linearWeights(n: number, startLb: number, deltaPerDay: number): WeightEntry[] {
  return Array.from({ length: n }, (_, i) => w(i, startLb + i * deltaPerDay))
}

/** Intake map: day index -> kcal. */
function intakeMap(pairs: Array<[number, number]>): Map<ISODate, number> {
  return new Map(pairs.map(([i, k]) => [d(i), k]))
}

/** n consecutive fully-logged days at a constant kcal, starting at day `from`. */
function constantIntake(n: number, kcal: number, from = 0): Map<ISODate, number> {
  return intakeMap(Array.from({ length: n }, (_, i) => [from + i, kcal] as [number, number]))
}

function settings(mut?: (s: Settings) => void): Settings {
  const s = defaultSettings()
  s.profile.startDate = D0
  if (mut) mut(s)
  return s
}

// Mirror defaultSettings' template profile: male, birthYear 1995 -> age 31, height 70 in.
const AGE = 31
const HEIGHT_IN = 70

// ---------------------------------------------------------------------------
// 1. computeTrend
// ---------------------------------------------------------------------------

describe('computeTrend', () => {
  it('returns [] for no entries and seeds trend at the first raw weight', () => {
    expect(computeTrend([])).toEqual([])
    const one = computeTrend([w(0, 171.4)])
    expect(one).toHaveLength(1)
    expect(one[0].trend).toBe(171.4)
    expect(one[0].raw).toBe(171.4)
  })

  it('keeps the trend exactly constant on constant weights (even across gaps)', () => {
    const entries = [w(0, 170), w(1, 170), w(2, 170), w(5, 170), w(6, 170), w(12, 170)]
    const trend = computeTrend(entries, 0.1)
    for (const p of trend) expect(p.trend).toBe(170)
  })

  it('caps a single +10 lb outlier at effAlpha × maxJump and recovers', () => {
    // Baseline 135 lb -> maxJump = max(3.5, 135*0.025) = 3.5, so the outlier
    // can move the trend by at most 0.1 * 3.5 = 0.35 lb.
    const entries = [
      ...linearWeights(6, 135, 0), // days 0..5 at 135, trend settles at 135
      w(6, 145), // +10 outlier
      ...Array.from({ length: 14 }, (_, i) => w(7 + i, 135)), // recovery
    ]
    const trend = computeTrend(entries, 0.1)
    const beforeOutlier = trend[5].trend
    const atOutlier = trend[6].trend
    expect(beforeOutlier).toBe(135)
    const jump = atOutlier - beforeOutlier
    expect(jump).toBeGreaterThan(0)
    expect(jump).toBeLessThanOrEqual(0.35 + 1e-9)
    expect(jump).toBeCloseTo(0.35, 10)
    // Recovery: deviation decays by 0.9/day -> 0.35 * 0.9^14 ≈ 0.08
    const final = trend[trend.length - 1].trend
    expect(Math.abs(final - 135)).toBeLessThan(0.1)
    expect(final).toBeLessThan(atOutlier)
  })

  it('uses catch-up alpha across gaps: a 5-day gap moves more than a 1-day gap for the same innovation', () => {
    const oneDay = computeTrend([w(0, 150), w(1, 152)], 0.1)
    const fiveDay = computeTrend([w(0, 150), w(5, 152)], 0.1)
    const move1 = oneDay[1].trend - 150
    const move5 = fiveDay[1].trend - 150
    expect(move1).toBeCloseTo(0.1 * 2, 10) // effAlpha = 0.1
    expect(move5).toBeCloseTo((1 - 0.9 ** 5) * 2, 10) // effAlpha = 1 - 0.9^5 ≈ 0.41
    expect(move5).toBeGreaterThan(move1)
  })

  it('sorts output by date and aligns raw values with input dates', () => {
    const shuffled = [w(3, 168.2), w(0, 169.0), w(4, 168.0), w(1, 168.8), w(2, 168.5)]
    const trend = computeTrend(shuffled, 0.1)
    expect(trend.map((p) => p.date)).toEqual([d(0), d(1), d(2), d(3), d(4)])
    const byDate = new Map(shuffled.map((e) => [e.date, e.weightLb]))
    for (const p of trend) expect(p.raw).toBe(byDate.get(p.date))
  })

  it('tracks raw exactly with alpha = 1 when daily changes are within the clip', () => {
    const entries = [w(0, 170), w(1, 170.4), w(2, 169.9), w(3, 170.2), w(4, 169.8)]
    const trend = computeTrend(entries, 1)
    for (let i = 0; i < entries.length; i++) {
      expect(trend[i].trend).toBeCloseTo(trend[i].raw!, 10)
    }
  })
})

// ---------------------------------------------------------------------------
// 2. estimateTdee — spec acceptance examples (alpha = 1 so trend == raw)
// ---------------------------------------------------------------------------

describe('estimateTdee — spec examples', () => {
  it('−1 lb over 14 days at 2,400 kcal mean intake → empirical 2,650 ± 2', () => {
    const s = settings((x) => { x.energy.trendAlpha = 1 })
    const weights = linearWeights(15, 168, -1 / 14) // 168 → 167 across days 0..14
    const intake = constantIntake(14, 2400) // days 0..13
    const est = estimateTdee({ weights, intakeByDate: intake, settings: s, asOf: d(14) })
    expect(est.empirical).toBeDefined()
    expect(Math.abs(est.empirical! - 2650)).toBeLessThanOrEqual(2)
    expect(est.meanIntake).toBe(2400)
    expect(est.trendDeltaLb).toBeCloseTo(-1, 2)
    expect(est.spanDays).toBe(14)
    expect(est.intakeDaysUsed).toBe(14)
  })

  it('perfectly flat weight at 2,400 kcal intake → empirical 2,400 ± 2 (maintenance)', () => {
    const s = settings((x) => { x.energy.trendAlpha = 1 })
    const weights = linearWeights(15, 168, 0)
    const intake = constantIntake(14, 2400)
    const est = estimateTdee({ weights, intakeByDate: intake, settings: s, asOf: d(14) })
    expect(est.empirical).toBeDefined()
    expect(Math.abs(est.empirical! - 2400)).toBeLessThanOrEqual(2)
  })
})

// ---------------------------------------------------------------------------
// 3. estimateTdee — guards and blending
// ---------------------------------------------------------------------------

describe('estimateTdee — guards', () => {
  it('no data → tdee equals the Mifflin prior, blendWeight 0, confidence low', () => {
    const s = settings()
    const est = estimateTdee({ weights: [], intakeByDate: new Map(), settings: s, asOf: d(14) })
    const expectedPrior = Math.round(
      mifflinBMR('male', AGE, HEIGHT_IN, s.profile.startWeightLb) * s.energy.activityFactor,
    )
    expect(est.empirical).toBeUndefined()
    expect(est.blendWeight).toBe(0)
    expect(est.confidence).toBe('low')
    expect(est.prior).toBe(expectedPrior)
    expect(est.tdee).toBe(est.prior)
  })

  it('only 5 logged intake days → empirical undefined (below the ≥8-day threshold)', () => {
    const s = settings((x) => { x.energy.trendAlpha = 1 })
    const weights = linearWeights(15, 168, -1 / 14) // span 14 ≥ 10 — span guard passes
    const intake = constantIntake(5, 2400) // only 5 logged days
    const est = estimateTdee({ weights, intakeByDate: intake, settings: s, asOf: d(14) })
    expect(est.intakeDaysUsed).toBe(5)
    expect(est.empirical).toBeUndefined()
    expect(est.blendWeight).toBe(0)
    expect(est.tdee).toBe(est.prior)
  })

  it('weigh-in span under 10 days → empirical undefined even with plenty of intake days', () => {
    const s = settings((x) => { x.energy.trendAlpha = 1 })
    const weights = linearWeights(7, 168, 0).map((e, i) => w(7 + i, e.weightLb)) // days 7..13, span 6
    const intake = constantIntake(14, 2400) // days 0..13 all logged
    const est = estimateTdee({ weights, intakeByDate: intake, settings: s, asOf: d(13) })
    // Intake is counted over the weigh-in span [day 7, day 13) — the same days
    // the weight delta covers — so 6 of the 14 logged days are in scope here.
    expect(est.intakeDaysUsed).toBe(6)
    expect(est.spanDays).toBe(6)
    expect(est.empirical).toBeUndefined()
  })

  it('intake days below MIN_LOGGED_KCAL are excluded from the mean', () => {
    const s = settings((x) => { x.energy.trendAlpha = 1 })
    const weights = linearWeights(15, 168, -1 / 14)
    const intake = constantIntake(14, 2400)
    intake.set(d(3), 500) // snack-only days — must not drag the mean down
    intake.set(d(9), MIN_LOGGED_KCAL - 1)
    const est = estimateTdee({ weights, intakeByDate: intake, settings: s, asOf: d(14) })
    expect(est.intakeDaysUsed).toBe(12)
    expect(est.meanIntake).toBe(2400) // mean over the 12 kept days only
    expect(est.empirical).toBe(2650)
  })

  it('blendWeight reaches 1.0 with 28 logged days spanning 27 days; confidence high', () => {
    const s = settings((x) => { x.energy.trendAlpha = 1 })
    const weights = linearWeights(28, 168, 0)
    const intake = constantIntake(28, 2400)
    const est = estimateTdee({ weights, intakeByDate: intake, settings: s, asOf: d(27) })
    expect(est.blendWeight).toBe(1)
    expect(est.confidence).toBe('high')
    expect(est.tdee).toBe(2400) // fully data-driven: tdee == empirical
  })

  it('stays finite and sane under absurd inputs (huge gain on low intake clamps empirical to 800)', () => {
    const s = settings((x) => { x.energy.trendAlpha = 1 })
    // +20 lb in 14 days on 900 kcal/day: raw empirical = 900 − 5000 = −4100
    const weights = linearWeights(15, 170, 20 / 14)
    const intake = constantIntake(14, 900)
    const est = estimateTdee({ weights, intakeByDate: intake, settings: s, asOf: d(14) })
    expect(est.empirical).toBe(800)
    expect(Number.isFinite(est.tdee)).toBe(true)
    expect(est.tdee).toBeGreaterThanOrEqual(800)
    expect(est.tdee).toBeLessThanOrEqual(est.prior + 6000)
  })
})

// ---------------------------------------------------------------------------
// 4. buildCheckIn
// ---------------------------------------------------------------------------

function mkEstimate(tdee: number, date: ISODate = d(14)): TdeeEstimate {
  return {
    date,
    tdee,
    empirical: tdee,
    prior: 2500,
    blendWeight: 0.58,
    windowDays: 15,
    intakeDaysUsed: 14,
    meanIntake: 2400,
    trendDeltaLb: -1,
    spanDays: 14,
    confidence: 'medium',
  }
}

function mkPrevCheckIn(targetKcal: number): CheckIn {
  return {
    date: d(7),
    tdee: mkEstimate(2650, d(7)),
    targetKcal,
    macroTargets: { kcal: targetKcal, protein: 160, fat: 59, carbs: 200, fiber: 30 },
    rationale: '',
  }
}

describe('buildCheckIn', () => {
  it('TDEE 2650 at −1 lb/wk → target 2,150 and the rationale names it', () => {
    const ci = buildCheckIn(mkEstimate(2650), settings(), null, 167)
    expect(Math.abs(ci.targetKcal - 2150)).toBeLessThanOrEqual(5)
    expect(ci.targetKcal).toBe(2150)
    expect(ci.rationale).toContain('2,150')
  })

  it('rate −0.5 lb/wk → exactly a 250 kcal deficit', () => {
    const s = settings((x) => { x.goal.rateLbPerWeek = -0.5 })
    const ci = buildCheckIn(mkEstimate(2650), s, null, 167)
    expect(ci.targetKcal).toBe(2400)
    expect(2650 - ci.targetKcal).toBe(250)
  })

  it('stability clamp: prev 2,400 with new math at 1,900 → clamped to 2,200', () => {
    const ci = buildCheckIn(mkEstimate(2400), settings(), mkPrevCheckIn(2400), 168)
    expect(ci.targetKcal).toBe(2200) // 2400 − 200, not 1900
    expect(ci.prevTargetKcal).toBe(2400)
  })

  it('no previous check-in → no clamp, raw math stands', () => {
    const ci = buildCheckIn(mkEstimate(2400), settings(), null, 168)
    expect(ci.targetKcal).toBe(1900)
    expect(ci.prevTargetKcal).toBeUndefined()
  })

  it('BMR floor engages for an absurd deficit', () => {
    const s = settings((x) => { x.goal.rateLbPerWeek = -5 }) // −2500 kcal/day of desired deficit
    const ci = buildCheckIn(mkEstimate(2650), s, null, 167)
    const floor = Math.max(1200, mifflinBMR('male', AGE, HEIGHT_IN, 167) * 0.85)
    expect(ci.targetKcal).toBe(Math.round(floor / 5) * 5) // 1470, not 150
    expect(ci.targetKcal).toBeGreaterThanOrEqual(1200)
  })
})

// ---------------------------------------------------------------------------
// 5. computeMacroTargets
// ---------------------------------------------------------------------------

describe('computeMacroTargets', () => {
  it('fixed protein 160 at 2,150 kcal / 168 lb / 0.35 fat floor → exact split', () => {
    const m = computeMacroTargets(2150, 168, settings().macros)
    expect(m.protein).toBe(160)
    expect(m.fat).toBe(59) // round(0.35 × 168)
    expect(m.carbs).toBe(245) // round((2150 − 160·4 − 59·9) / 4) = round(979/4)
    expect(m.kcal).toBe(2150)
    expect(m.fiber).toBe(30)
  })

  it('perLb protein mode scales with body weight', () => {
    const s = settings((x) => { x.macros.proteinMode = 'perLb' })
    const m = computeMacroTargets(2150, 168, s.macros)
    expect(m.protein).toBe(168) // 1.0 g/lb
    expect(m.carbs).toBe(237) // round((2150 − 672 − 531)/4)
  })

  it('carbs never go negative when kcal is tiny', () => {
    const m = computeMacroTargets(500, 168, settings().macros)
    expect(m.carbs).toBe(0)
  })
})

// ---------------------------------------------------------------------------
// 6. Helpers
// ---------------------------------------------------------------------------

const food = (date: ISODate, kcal: number): FoodLogEntry => ({
  id: `${date}-${kcal}-${Math.random()}`,
  date,
  slot: 'Lunch',
  name: 'test food',
  source: 'custom',
  kcal,
  protein: 0,
  fat: 0,
  carbs: 0,
  fiber: 0,
  loggedAt: 0,
})

describe('helpers', () => {
  it('scaleMacros is linear in grams', () => {
    const per100 = { kcal: 165, protein: 31, fat: 3.6, carbs: 2, fiber: 0.5 }
    expect(scaleMacros(per100, 100)).toEqual(per100)
    expect(scaleMacros(per100, 200)).toEqual({ kcal: 330, protein: 62, fat: 7.2, carbs: 4, fiber: 1 })
    const half = scaleMacros(per100, 50)
    expect(half.kcal).toBe(83) // round(82.5) — banker's-free Math.round
    expect(half.protein).toBe(15.5)
    expect(half.fat).toBe(1.8)
  })

  it('epley1RM: 100×10 ≈ 133.3; single reps return the weight itself', () => {
    expect(epley1RM(100, 10)).toBeCloseTo(133.33, 1)
    expect(epley1RM(225, 1)).toBe(225)
  })

  it('dailyIntakeMap sums entries per date and drops sub-minimum days', () => {
    const entries = [food(d(0), 500), food(d(0), 700), food(d(1), 600), food(d(2), 2000)]
    const all = dailyIntakeMap(entries)
    expect(all.get(d(0))).toBe(1200)
    expect(all.get(d(1))).toBe(600)
    const filtered = dailyIntakeMap(entries, MIN_LOGGED_KCAL)
    expect(filtered.get(d(0))).toBe(1200) // 500+700 crosses the floor together
    expect(filtered.has(d(1))).toBe(false) // 600 < 800 dropped
    expect(filtered.get(d(2))).toBe(2000)
  })

  it('rateOfChangePerWeek reads ≈ −1 lb/wk off a clean linear trend', () => {
    const trend = computeTrend(linearWeights(22, 170, -1 / 7), 1) // alpha 1: trend == raw
    const rate = rateOfChangePerWeek(trend, d(21), 14)
    expect(rate).toBeDefined()
    expect(rate!).toBeCloseTo(-1, 6)
  })

  it('rateOfChangePerWeek returns undefined when the lookback span is too short', () => {
    const trend = computeTrend(linearWeights(4, 170, -0.1), 1)
    expect(rateOfChangePerWeek(trend, d(3), 14)).toBeUndefined()
  })

  it('adherenceStats counts only fully-logged days', () => {
    const intake = intakeMap([[0, 2000], [1, 2200], [2, 500], [4, 1800]]) // day 2 below minimum
    const stats = adherenceStats(intake, 2150, d(6), 7)
    expect(stats.daysLogged).toBe(3)
    expect(stats.pctLogged).toBe(43) // round(3/7 × 100)
    expect(stats.avgIntake).toBe(2000) // (2000+2200+1800)/3
    expect(stats.avgVsTarget).toBe(-150)
  })

  it('sumMacros totals each field', () => {
    const total = sumMacros([
      { kcal: 500, protein: 40, fat: 20, carbs: 30, fiber: 5 },
      { kcal: 300, protein: 10, fat: 5, carbs: 45, fiber: 8 },
    ])
    expect(total).toEqual({ kcal: 800, protein: 50, fat: 25, carbs: 75, fiber: 13 })
  })
})

// ---------------------------------------------------------------------------
// 7. Property-style sweep: simulated energy balance must recover the true TDEE
// ---------------------------------------------------------------------------

describe('estimateTdee — recovers true TDEE from simulated energy balance', () => {
  const trueTdees = [2000, 2300, 2600, 2900, 3200]
  const intakes = [1600, 1950, 2300, 2650, 3000]

  it('empirical within ±25 kcal of true TDEE across the whole grid', () => {
    for (const tdee of trueTdees) {
      for (const intake of intakes) {
        const s = settings((x) => { x.energy.trendAlpha = 1 })
        const deltaPerDay = (intake - tdee) / s.energy.kcalPerLb
        const weights = linearWeights(28, 175, deltaPerDay)
        const intakeByDate = constantIntake(28, intake)
        const est = estimateTdee({ weights, intakeByDate, settings: s, asOf: d(27) })
        expect(est.empirical, `tdee=${tdee} intake=${intake}`).toBeDefined()
        expect(
          Math.abs(est.empirical! - tdee),
          `tdee=${tdee} intake=${intake} → empirical=${est.empirical}`,
        ).toBeLessThanOrEqual(25)
      }
    }
  })
})
