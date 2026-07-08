import { useEffect, useMemo, useRef, useState } from 'react'
import type { PageProps } from '../../App'
import { Bar, BigStat, Card, Empty, ListRow, NumInput, Sheet } from '../../components/ui'
import { computeTrend, rateOfChangePerWeek, sumMacros, trendAsOf } from '../../lib/algorithm'
import { isCheckInNew } from '../../lib/coach'
import { deleteFoodLog, deleteWeight, getFoodLogByDate, getLatestCheckIn, getWeights, putWeight } from '../../lib/db'
import { useDbData, useSettings } from '../../lib/hooks'
import type { FoodLogEntry, ISODate, MacroSet } from '../../lib/types'
import { addDays, fmt1, fmtDateLong, fmtInt, fmtSigned, round, todayISO } from '../../lib/util'

const MACRO_ROWS: { label: string; key: 'protein' | 'fat' | 'carbs' | 'fiber' }[] = [
  { label: 'Protein', key: 'protein' },
  { label: 'Fat', key: 'fat' },
  { label: 'Carbs', key: 'carbs' },
  { label: 'Fiber', key: 'fiber' },
]

function ChevronLeft() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M15 5l-7 7 7 7" />
    </svg>
  )
}

function ChevronRight() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M9 5l7 7-7 7" />
    </svg>
  )
}

function PlusIcon() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <path d="M12 5v14M5 12h14" />
    </svg>
  )
}

/** Label / mono-value row used inside sheets. */
function StatRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="row-between" style={{ padding: '9px 0', borderBottom: '1px solid var(--line)' }}>
      <span className="small dim">{label}</span>
      <span className="mono" style={{ fontSize: 14, fontWeight: 600 }}>{value}</span>
    </div>
  )
}

export default function TodayPage({ nav }: PageProps) {
  const today = todayISO()
  const [date, setDate] = useState<ISODate>(today)
  const [checkInOpen, setCheckInOpen] = useState(false)
  const [selected, setSelected] = useState<FoodLogEntry | null>(null)
  const [weightInput, setWeightInput] = useState<number | ''>('')
  const [savedFlash, setSavedFlash] = useState(false)
  const [weightError, setWeightError] = useState<string | null>(null)
  const flashTimer = useRef<number | undefined>(undefined)

  const { data: dayLog } = useDbData(() => getFoodLogByDate(date), [date])
  const { data: weights } = useDbData(getWeights)
  const { data: checkIn } = useDbData(getLatestCheckIn)
  const { settings } = useSettings()

  const isToday = date === today

  const eaten: MacroSet = useMemo(() => sumMacros(dayLog ?? []), [dayLog])

  const trendPoints = useMemo(
    () => computeTrend(weights ?? [], settings?.energy.trendAlpha ?? 0.1),
    [weights, settings],
  )
  const latestTrend = trendPoints.length ? trendPoints[trendPoints.length - 1] : undefined
  const trendAtDate = trendAsOf(trendPoints, date)
  const weekRate = rateOfChangePerWeek(trendPoints, date)

  const existingWeight = useMemo(() => (weights ?? []).find((w) => w.date === date), [weights, date])

  // Prefill the weight input from the selected date's weigh-in.
  useEffect(() => {
    setWeightInput(existingWeight ? existingWeight.weightLb : '')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [date, existingWeight?.weightLb])

  useEffect(() => () => window.clearTimeout(flashTimer.current), [])

  // Entries grouped by meal slot, in settings order; unknown slots appended.
  const groups = useMemo(() => {
    const log = dayLog ?? []
    const order = [...(settings?.mealSlots ?? [])]
    for (const e of log) if (!order.includes(e.slot)) order.push(e.slot)
    return order
      .map((slot) => ({ slot, items: log.filter((e) => e.slot === slot) }))
      .filter((g) => g.items.length > 0)
  }, [dayLog, settings])

  const canSaveWeight = typeof weightInput === 'number' && weightInput > 0
  async function saveWeight() {
    if (typeof weightInput !== 'number' || !(weightInput > 0)) return
    // Range guard: a fat-fingered weigh-in (1,680 for 168.0) would poison the
    // trend for weeks — the EWMA recovers from clipped outliers only slowly.
    if (weightInput < 50 || weightInput > 500) {
      setWeightError('That doesn’t look like a body weight — enter 50–500 lb.')
      return
    }
    setWeightError(null)
    await putWeight({ date, weightLb: round(weightInput, 1), loggedAt: Date.now() })
    setSavedFlash(true)
    window.clearTimeout(flashTimer.current)
    flashTimer.current = window.setTimeout(() => setSavedFlash(false), 1600)
  }

  async function removeWeight() {
    if (!existingWeight) return
    if (!window.confirm(`Remove the ${fmt1(existingWeight.weightLb)} lb weigh-in for this day?`)) return
    await deleteWeight(date)
    setWeightError(null)
  }

  // Initial IndexedDB load resolves in milliseconds; avoid empty-state flash.
  if (dayLog === undefined || weights === undefined || checkIn === undefined) {
    return <div className="empty">Loading…</div>
  }

  const target = checkIn?.targetKcal
  const remaining = target !== undefined ? target - eaten.kcal : undefined
  const over = remaining !== undefined && remaining < 0
  const est = checkIn?.tdee
  const showBanner = isCheckInNew(checkIn) && !!checkIn

  return (
    <>
      {/* ---------- date navigator ---------- */}
      <div className="row-between" style={{ marginBottom: 8 }}>
        <button className="icon-btn" aria-label="Previous day" onClick={() => setDate(addDays(date, -1))}>
          <ChevronLeft />
        </button>
        <button
          className="mono"
          style={{
            background: 'none', border: 'none', cursor: 'pointer', minHeight: 'var(--tap)',
            color: isToday ? 'var(--text)' : 'var(--dim)', fontSize: 15, fontWeight: 600,
            padding: '0 12px', touchAction: 'manipulation',
          }}
          onClick={() => setDate(today)}
          aria-label={isToday ? 'Today' : 'Jump to today'}
        >
          {fmtDateLong(date)}
        </button>
        <button
          className="icon-btn"
          aria-label="Next day"
          disabled={isToday}
          style={isToday ? { opacity: 0.25 } : undefined}
          onClick={() => { if (!isToday) setDate(addDays(date, 1)) }}
        >
          <ChevronRight />
        </button>
      </div>

      {/* ---------- hero: remaining kcal ---------- */}
      <Card>
        {checkIn && remaining !== undefined ? (
          <>
            <BigStat
              label={over ? 'Over target' : 'Remaining'}
              size="xl"
              over={over}
              value={fmtInt(remaining)}
              sub={<span className="mono">eaten {fmtInt(eaten.kcal)} · target {fmtInt(checkIn.targetKcal)}</span>}
            />
            <div style={{ margin: '14px 0 12px' }}>
              <Bar value={eaten.kcal} max={checkIn.targetKcal} />
            </div>
            <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
              <span className="chip mono">TDEE ~{fmtInt(checkIn.tdee.tdee)} kcal ({checkIn.tdee.confidence})</span>
              {latestTrend && <span className="chip mono">trend {fmt1(latestTrend.trend)} lb</span>}
            </div>
          </>
        ) : (
          <Empty>No calorie target yet — the first check-in runs automatically when the app opens. If this persists, reload the app or check Settings.</Empty>
        )}
      </Card>

      {/* ---------- weekly check-in banner ---------- */}
      {showBanner && checkIn && (
        <section
          className="card"
          style={{ background: 'var(--card-2)', borderColor: 'var(--line-strong)', cursor: 'pointer' }}
          onClick={() => setCheckInOpen(true)}
        >
          <div className="card-title">
            <span>Weekly check-in</span>
            <span style={{ letterSpacing: 0, textTransform: 'none', fontWeight: 500 }}>why?</span>
          </div>
          <div style={{ fontSize: 15 }}>
            New target <span className="mono" style={{ fontWeight: 700 }}>{fmtInt(checkIn.targetKcal)}</span> kcal
            {checkIn.prevTargetKcal !== undefined && (
              <span className="dim"> (was <span className="mono">{fmtInt(checkIn.prevTargetKcal)}</span>)</span>
            )}
          </div>
        </section>
      )}

      {/* ---------- macros ---------- */}
      <Card title="Macros">
        {checkIn ? (
          MACRO_ROWS.map(({ label, key }, i) => (
            <div key={key} style={{ marginBottom: i < MACRO_ROWS.length - 1 ? 14 : 0 }}>
              <div className="row-between" style={{ marginBottom: 5 }}>
                <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--dim)' }}>{label}</span>
                <span className="mono" style={{ fontSize: 13 }}>
                  {fmtInt(eaten[key])} / {fmtInt(checkIn.macroTargets[key])} g
                </span>
              </div>
              <Bar value={eaten[key]} max={checkIn.macroTargets[key]} />
            </div>
          ))
        ) : (
          <Empty>Macro targets appear after the first check-in.</Empty>
        )}
      </Card>

      {/* ---------- weight ---------- */}
      <Card title="Weight">
        <div className="row" style={{ gap: 10 }}>
          <NumInput
            value={weightInput}
            onChange={(v) => { setWeightInput(v); setWeightError(null) }}
            step={0.1}
            min={0}
            placeholder="lb"
            style={{ flex: 1, minWidth: 0 }}
          />
          <button className="btn" disabled={!canSaveWeight} onClick={saveWeight} style={{ minWidth: 84 }}>
            {savedFlash ? 'Saved' : 'Save'}
          </button>
        </div>
        {weightError && (
          <div className="small" style={{ color: 'var(--hot)', marginTop: 8 }}>{weightError}</div>
        )}
        {existingWeight && (
          <button className="btn ghost small" style={{ marginTop: 8, paddingLeft: 0 }} onClick={() => { void removeWeight() }}>
            Remove this weigh-in
          </button>
        )}
        <div className="row" style={{ gap: 24, marginTop: 14 }}>
          <div>
            <div className="num-label">Trend</div>
            <div className="mono" style={{ fontSize: 17, fontWeight: 600 }}>
              {trendAtDate ? `${fmt1(trendAtDate.trend)} lb` : '—'}
            </div>
          </div>
          <div>
            <div className="num-label">7-day change</div>
            <div className="mono" style={{ fontSize: 17, fontWeight: 600 }}>
              {weekRate !== undefined ? `${fmtSigned(weekRate, 1)} lb` : '—'}
            </div>
          </div>
        </div>
      </Card>

      {/* ---------- food log ---------- */}
      <Card title="Food log">
        {(dayLog ?? []).length === 0 ? (
          <Empty>
            Nothing logged {isToday ? 'yet today' : 'on this day'}.
            <div style={{ marginTop: 14 }}>
              <button className="btn" onClick={() => nav('food')}>Log food</button>
            </div>
          </Empty>
        ) : (
          groups.map(({ slot, items }, gi) => (
            <div key={slot} style={{ marginTop: gi > 0 ? 6 : 0 }}>
              <div className="row-between">
                <span className="num-label">{slot}</span>
                <button className="icon-btn" aria-label={`Add food to ${slot}`} onClick={() => nav('food')}>
                  <PlusIcon />
                </button>
              </div>
              {items.map((e) => (
                <ListRow
                  key={e.id}
                  title={e.name}
                  sub={e.portionDesc}
                  right={<span className="mono" style={{ fontSize: 15, fontWeight: 600 }}>{fmtInt(e.kcal)}</span>}
                  onClick={() => setSelected(e)}
                />
              ))}
            </div>
          ))
        )}
      </Card>

      {/* ---------- primary action ---------- */}
      <button className="btn primary block" onClick={() => nav('food')}>Add food</button>

      {/* ---------- check-in details sheet ---------- */}
      <Sheet open={checkInOpen} onClose={() => setCheckInOpen(false)} title="Weekly check-in">
        {checkIn && est && (
          <>
            <p className="small dim" style={{ marginBottom: 14, lineHeight: 1.55 }}>{checkIn.rationale}</p>
            <StatRow label="New target" value={`${fmtInt(checkIn.targetKcal)} kcal`} />
            {checkIn.prevTargetKcal !== undefined && (
              <StatRow label="Previous target" value={`${fmtInt(checkIn.prevTargetKcal)} kcal`} />
            )}
            <StatRow label="Empirical TDEE" value={est.empirical !== undefined ? `${fmtInt(est.empirical)} kcal` : '—'} />
            <StatRow label="Formula prior" value={`${fmtInt(est.prior)} kcal`} />
            <StatRow label="Data blend" value={`${Math.round(est.blendWeight * 100)}%`} />
            <StatRow label="Window" value={`${est.windowDays} days`} />
            <StatRow label="Logged days" value={`${est.intakeDaysUsed}`} />
            <StatRow
              label="Trend change"
              value={est.trendDeltaLb !== undefined ? `${fmtSigned(est.trendDeltaLb, 1)} lb${est.spanDays ? ` / ${est.spanDays} d` : ''}` : '—'}
            />
          </>
        )}
      </Sheet>

      {/* ---------- food entry sheet ---------- */}
      <Sheet open={selected !== null} onClose={() => setSelected(null)} title={selected?.name}>
        {selected && (
          <>
            <div className="small dim" style={{ marginBottom: 10 }}>
              {[selected.portionDesc, selected.slot].filter(Boolean).join(' · ')}
            </div>
            <StatRow label="Calories" value={`${fmtInt(selected.kcal)} kcal`} />
            <StatRow label="Protein" value={`${fmt1(selected.protein)} g`} />
            <StatRow label="Fat" value={`${fmt1(selected.fat)} g`} />
            <StatRow label="Carbs" value={`${fmt1(selected.carbs)} g`} />
            <StatRow label="Fiber" value={`${fmt1(selected.fiber)} g`} />
            <button
              className="btn danger block"
              style={{ marginTop: 18 }}
              onClick={async () => {
                await deleteFoodLog(selected.id)
                setSelected(null)
              }}
            >
              Delete entry
            </button>
          </>
        )}
      </Sheet>
    </>
  )
}
