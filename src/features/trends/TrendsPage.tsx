/**
 * Trends — the analytics dashboard proving the adaptive engine works.
 * Weight signal vs noise, the evolving TDEE estimate, intake vs target,
 * pace vs goal, and the check-in audit trail.
 */
import { useMemo, useState, type ReactNode } from 'react'
import type { PageProps } from '../../App'
import { BigStat, Card, Empty, ListRow, Seg, Sheet } from '../../components/ui'
import {
  adherenceStats, computeTrend, dailyIntakeMap, estimateTdee, MIN_LOGGED_KCAL,
  rateOfChangePerWeek, tdeeSeries, trendAsOf, type AdherenceStats,
} from '../../lib/algorithm'
import { getCheckIns, getFoodLogRange, getSettings, getWeights } from '../../lib/db'
import { useDbData } from '../../lib/hooks'
import type {
  CheckIn, FoodLogEntry, ISODate, Settings, TdeeEstimate, TrendPoint, WeightEntry,
} from '../../lib/types'
import { addDays, fmt1, fmtDateLong, fmtInt, fmtSigned, todayISO } from '../../lib/util'
import { IntakeChart, TdeeChart, WeightChart, type IntakeDay } from './charts'

// ---------------------------------------------------------------------------
// Data loading — one reactive query so the whole page refreshes on any write.
// ---------------------------------------------------------------------------

interface Loaded {
  settings: Settings | null
  weights: WeightEntry[]
  checkIns: CheckIn[]
  logs: FoodLogEntry[]
  today: ISODate
  earliest: ISODate // first date with any relevance (profile start or first weigh-in)
}

async function loadTrendsData(): Promise<Loaded> {
  const today = todayISO()
  const [settings, weights, checkIns] = await Promise.all([getSettings(), getWeights(), getCheckIns()])
  const candidates = [settings?.profile.startDate, weights[0]?.date]
    .filter((x): x is ISODate => typeof x === 'string')
    .sort()
  let earliest = candidates[0] ?? today
  if (earliest > today) earliest = today
  // 42-day buffer so every TDEE window (max 28d) inside the range has intake data.
  const logs = await getFoodLogRange(addDays(earliest, -42), today)
  return { settings, weights, checkIns, logs, today, earliest }
}

// ---------------------------------------------------------------------------
// Derivations
// ---------------------------------------------------------------------------

type RangeKey = '4w' | '3m' | '1y' | 'all'

const RANGE_OPTIONS: { value: RangeKey; label: string }[] = [
  { value: '4w', label: '4W' },
  { value: '3m', label: '3M' },
  { value: '1y', label: '1Y' },
  { value: 'all', label: 'All' },
]

const RANGE_DAYS: Record<Exclude<RangeKey, 'all'>, number> = { '4w': 27, '3m': 90, '1y': 364 }

interface TrendsView {
  today: ISODate
  from: ISODate
  weightsCount: number
  latestTrend: TrendPoint | undefined
  weightChartPts: TrendPoint[]
  rate: number | undefined
  goal: number
  est: TdeeEstimate
  series: TdeeEstimate[]
  hasEnergyData: boolean
  barDays: IntakeDay[]
  anyIntake: boolean
  adherence: AdherenceStats
  currentTarget: number | undefined
  checkInsDesc: CheckIn[]
}

function buildView(d: Loaded, range: RangeKey): TrendsView | null {
  const s = d.settings
  if (!s) return null
  const { weights, logs, checkIns, today, earliest } = d

  const trend = computeTrend(weights, s.energy.trendAlpha)
  const intakeAll = dailyIntakeMap(logs)
  const intakeLogged = dailyIntakeMap(logs, MIN_LOGGED_KCAL)

  const rangeStart = range === 'all' ? earliest : addDays(today, -RANGE_DAYS[range])
  const from = rangeStart < earliest ? earliest : rangeStart

  // Weight chart: points in range, anchored at the left edge when history predates it.
  let weightChartPts = trend.filter((p) => p.date >= from)
  const anchor = trendAsOf(trend, from)
  if (anchor && anchor.date < from && weightChartPts.length) {
    weightChartPts = [{ date: from, trend: anchor.trend }, ...weightChartPts]
  }

  const latestTrend = trend.length ? trend[trend.length - 1] : undefined
  const rate = rateOfChangePerWeek(trend, today, 14)

  const est = estimateTdee({ weights, intakeByDate: intakeLogged, settings: s, asOf: today })
  let series = tdeeSeries(weights, intakeLogged, s, from, today, 7)
  if (!series.length || series[series.length - 1].date !== today) series = [...series, est]
  const hasEnergyData = weights.length > 0 || intakeLogged.size > 0

  // Intake vs target: last 28 days, target = latest check-in on/before each day.
  const targetFor = (day: ISODate): number | undefined => {
    let t: number | undefined
    for (const c of checkIns) {
      if (c.date <= day) t = c.targetKcal
      else break
    }
    return t
  }
  const barDays: IntakeDay[] = []
  for (let day = addDays(today, -27); day <= today; day = addDays(day, 1)) {
    const kcal = intakeAll.get(day) ?? 0
    barDays.push({ date: day, kcal, logged: kcal >= MIN_LOGGED_KCAL, target: targetFor(day) })
  }

  const currentTarget = checkIns.length ? checkIns[checkIns.length - 1].targetKcal : undefined
  const adherence = adherenceStats(intakeLogged, currentTarget ?? 0, today, 28)

  return {
    today,
    from,
    weightsCount: weights.length,
    latestTrend,
    weightChartPts,
    rate,
    goal: s.goal.rateLbPerWeek,
    est,
    series,
    hasEnergyData,
    barDays,
    anyIntake: barDays.some((b) => b.kcal > 0),
    adherence,
    currentTarget,
    checkInsDesc: [...checkIns].reverse(),
  }
}

function paceSentence(rate: number | undefined, goal: number): string {
  if (rate === undefined) return 'Not enough data yet — need about 2 weeks of weigh-ins to measure your pace.'
  if (Math.abs(rate - goal) <= 0.25) return 'On pace — within 0.25 lb/wk of your goal.'
  if (goal === 0) return rate > 0 ? 'Gaining while the goal is maintenance.' : 'Losing while the goal is maintenance.'
  if (goal < 0) {
    if (rate > 0) return 'Trending up — weight is moving opposite your goal.'
    return rate < goal ? 'Losing faster than your goal.' : 'Losing slower than your goal.'
  }
  if (rate < 0) return 'Trending down — weight is moving opposite your goal.'
  return rate > goal ? 'Gaining faster than your goal.' : 'Gaining slower than your goal.'
}

// ---------------------------------------------------------------------------
// Small render helpers
// ---------------------------------------------------------------------------

function DetailRow({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="row-between" style={{ padding: '9px 0', borderBottom: '1px solid var(--line)' }}>
      <span className="small dim">{label}</span>
      <span className="mono" style={{ fontSize: 14 }}>{value}</span>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export default function TrendsPage({ nav }: PageProps) {
  const [range, setRange] = useState<RangeKey>('3m')
  const [selected, setSelected] = useState<CheckIn | null>(null)
  const { data } = useDbData(loadTrendsData)
  const view = useMemo(() => (data ? buildView(data, range) : null), [data, range])

  if (!data) return <div className="page-title">Trends</div>

  if (!view) {
    return (
      <>
        <div className="page-title">Trends</div>
        <Card>
          <Empty>
            Finish setup first — Trends needs your profile to do the math.
            <div style={{ marginTop: 12 }}>
              <button className="btn small" onClick={() => nav('settings')}>Open Settings</button>
            </div>
          </Empty>
        </Card>
      </>
    )
  }

  const { est, adherence: adh, rate, goal } = view
  const within = rate !== undefined && Math.abs(rate - goal) <= 0.25
  const adverse =
    rate !== undefined && !within &&
    (goal < 0 ? rate > 0 : goal > 0 ? rate < 0 : Math.abs(rate) > 0.25)
  const sel = selected?.tdee

  return (
    <>
      <div className="page-title">Trends</div>

      <div style={{ marginBottom: 12 }}>
        <Seg options={RANGE_OPTIONS} value={range} onChange={setRange} />
      </div>

      {/* ---------------- Weight ---------------- */}
      <Card title="Weight">
        {view.latestTrend ? (
          <>
            <div className="row-between" style={{ marginBottom: 10 }}>
              <BigStat size="md" value={fmt1(view.latestTrend.trend)} sub="lb trend weight" />
              {view.rate !== undefined && (
                <span className="chip mono">{fmtSigned(view.rate, 1)} lb/wk</span>
              )}
            </div>
            {view.weightChartPts.length >= 2 ? (
              <WeightChart points={view.weightChartPts} from={view.from} to={view.today} />
            ) : (
              <Empty>
                {view.weightsCount < 2
                  ? 'Log a few days of weigh-ins and the trend line appears — dots are daily noise, the line is the signal.'
                  : 'No weigh-ins in this range.'}
              </Empty>
            )}
          </>
        ) : (
          <Empty>No weigh-ins yet. Log your weight on the Today tab to start the trend.</Empty>
        )}
      </Card>

      {/* ---------------- Expenditure ---------------- */}
      <Card title="Expenditure">
        <div className="row-between" style={{ marginBottom: est.empirical !== undefined ? 4 : 10 }}>
          <BigStat size="md" value={fmtInt(est.tdee)} sub="kcal/day estimated burn" />
          <span className="chip">{est.confidence} confidence</span>
        </div>
        {est.empirical !== undefined && (
          <div className="small dim" style={{ marginBottom: 10 }}>
            empirical <span className="mono">{fmtInt(est.empirical)}</span>
            {' · '}prior <span className="mono">{fmtInt(est.prior)}</span>
            {' · '}<span className="mono">{Math.round(est.blendWeight * 100)}%</span> data-driven
          </div>
        )}
        {view.hasEnergyData ? (
          <TdeeChart series={view.series} from={view.from} to={view.today} />
        ) : (
          <Empty>
            This starts as a formula estimate. Log a few days of food and weigh-ins and it becomes
            data-driven — hollow points mean low confidence.
          </Empty>
        )}
      </Card>

      {/* ---------------- Intake vs target ---------------- */}
      <Card title="Intake vs target · 28 days">
        {view.anyIntake ? (
          <>
            <IntakeChart days={view.barDays} />
            <div className="small faint" style={{ marginTop: 8 }}>
              Faint stubs are days logged under <span className="mono">{fmtInt(MIN_LOGGED_KCAL)}</span> kcal
              — left out of the averages.
            </div>
            <div className="grid-3" style={{ marginTop: 12 }}>
              <BigStat
                label="Avg logged"
                size="md"
                value={adh.avgIntake !== undefined ? fmtInt(adh.avgIntake) : '—'}
                sub="kcal"
              />
              <BigStat
                label="Vs target"
                size="md"
                value={
                  view.currentTarget !== undefined && adh.avgVsTarget !== undefined
                    ? fmtSigned(adh.avgVsTarget)
                    : '—'
                }
                over={view.currentTarget !== undefined && (adh.avgVsTarget ?? 0) > 0}
                sub="kcal"
              />
              <BigStat label="Logged" size="md" value={`${adh.pctLogged}%`} sub="of days" />
            </div>
          </>
        ) : (
          <Empty>
            Nothing logged in the last 28 days. Log meals on the Food tab to compare intake against
            your target.
          </Empty>
        )}
      </Card>

      {/* ---------------- Pace ---------------- */}
      <Card title="Pace">
        <div className="grid-2">
          <BigStat
            label="Actual"
            size="lg"
            value={rate !== undefined ? fmtSigned(rate, 1) : '—'}
            sub="lb/wk"
            over={adverse}
          />
          <BigStat label="Goal" size="lg" value={fmtSigned(goal, 1)} sub="lb/wk" />
        </div>
        <p className="small dim" style={{ marginTop: 10 }}>{paceSentence(rate, goal)}</p>
      </Card>

      {/* ---------------- Check-in history ---------------- */}
      <Card title="Check-ins">
        {view.checkInsDesc.length ? (
          view.checkInsDesc.map((c) => (
            <ListRow
              key={c.date}
              title={fmtDateLong(c.date)}
              sub={
                <>
                  TDEE <span className="mono">{fmtInt(c.tdee.tdee)}</span> · {c.tdee.confidence} confidence
                </>
              }
              right={
                <div>
                  <div className="mono" style={{ fontSize: 15, fontWeight: 600 }}>{fmtInt(c.targetKcal)}</div>
                  <div className="faint" style={{ fontSize: 11 }}>kcal target</div>
                </div>
              }
              onClick={() => setSelected(c)}
            />
          ))
        ) : (
          <Empty>No check-ins yet. The first weekly check-in is created automatically once you're set up.</Empty>
        )}
      </Card>

      {/* ---------------- Check-in detail sheet ---------------- */}
      <Sheet
        open={selected !== null}
        onClose={() => setSelected(null)}
        title={selected ? `Check-in · ${fmtDateLong(selected.date)}` : undefined}
      >
        {selected && sel && (
          <>
            <p className="small dim" style={{ lineHeight: 1.55, marginBottom: 14 }}>{selected.rationale}</p>
            <DetailRow label="Target" value={`${fmtInt(selected.targetKcal)} kcal`} />
            {selected.prevTargetKcal !== undefined && (
              <DetailRow label="Previous target" value={`${fmtInt(selected.prevTargetKcal)} kcal`} />
            )}
            <DetailRow label="TDEE estimate" value={`${fmtInt(sel.tdee)} kcal`} />
            <DetailRow label="Empirical" value={sel.empirical !== undefined ? `${fmtInt(sel.empirical)} kcal` : '—'} />
            <DetailRow label="Formula prior" value={`${fmtInt(sel.prior)} kcal`} />
            <DetailRow label="Data-driven weight" value={`${Math.round(sel.blendWeight * 100)}%`} />
            <DetailRow label="Window" value={`${sel.windowDays} days`} />
            <DetailRow label="Logged days used" value={String(sel.intakeDaysUsed)} />
            <DetailRow label="Mean intake" value={sel.meanIntake !== undefined ? `${fmtInt(sel.meanIntake)} kcal` : '—'} />
            <DetailRow label="Trend change" value={sel.trendDeltaLb !== undefined ? `${fmtSigned(sel.trendDeltaLb, 1)} lb` : '—'} />
            <DetailRow label="Span" value={sel.spanDays !== undefined ? `${sel.spanDays} days` : '—'} />
            <DetailRow label="Confidence" value={sel.confidence} />
          </>
        )}
      </Sheet>
    </>
  )
}
