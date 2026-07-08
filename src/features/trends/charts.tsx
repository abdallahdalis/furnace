/**
 * Hand-rolled SVG chart primitives for the Trends page. No chart libraries.
 * Responsive via viewBox + width:100%. Grayscale only — var(--hot) appears
 * solely on over-target bars. Axis text inherits mono from theme.css.
 */
import type { ReactNode } from 'react'
import type { ISODate, TdeeEstimate, TrendPoint } from '../../lib/types'
import { addDays, daysBetween, fmtDateShort, fmtInt } from '../../lib/util'

// ---------------------------------------------------------------------------
// Generic helpers: dims, scales, ticks, paths
// ---------------------------------------------------------------------------

export interface Dims { w: number; h: number; top: number; right: number; bottom: number; left: number }

export const DIMS: Dims = { w: 340, h: 160, top: 10, right: 8, bottom: 20, left: 40 }

/** Plot rectangle. yBottom is the baseline (larger SVG y), yTop the max-value edge. */
export function plotArea(d: Dims) {
  return { x0: d.left, x1: d.w - d.right, yBottom: d.h - d.bottom, yTop: d.top }
}

export type Scale = (v: number) => number

export function scaleLinear([d0, d1]: [number, number], [r0, r1]: [number, number]): Scale {
  const span = d1 - d0
  return (v) => (span === 0 ? (r0 + r1) / 2 : r0 + ((v - d0) / span) * (r1 - r0))
}

/** Round-numbered tick values covering [lo, hi]. */
export function niceTicks(lo: number, hi: number, count = 4): number[] {
  if (!(hi > lo)) return [lo]
  const raw = (hi - lo) / Math.max(1, count)
  const mag = 10 ** Math.floor(Math.log10(raw))
  const norm = raw / mag
  const step = (norm >= 7.5 ? 10 : norm >= 3.5 ? 5 : norm >= 1.5 ? 2 : 1) * mag
  const out: number[] = []
  for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-9; v += step) {
    out.push(Math.round(v * 1e6) / 1e6)
  }
  return out
}

/** SVG polyline path through points. */
export function linePath(pts: { x: number; y: number }[]): string {
  return pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ')
}

/** n evenly spaced dates from..to inclusive, for x-axis ticks. */
export function dateTicks(from: ISODate, to: ISODate, n = 3): ISODate[] {
  const span = daysBetween(from, to)
  if (span <= 0) return [from]
  const out: ISODate[] = []
  for (let i = 0; i < n; i++) out.push(addDays(from, Math.round((span * i) / (n - 1))))
  return [...new Set(out)]
}

export interface XTick { x: number; label: string; anchor: 'start' | 'middle' | 'end' }
export interface YTick { y: number; label: string }

function anchorFor(i: number, n: number): XTick['anchor'] {
  return i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'
}

function dateXTicks(from: ISODate, to: ISODate, xOf: (d: ISODate) => number, n = 3): XTick[] {
  const ds = dateTicks(from, to, n)
  return ds.map((d, i) => ({ x: xOf(d), label: fmtDateShort(d), anchor: anchorFor(i, ds.length) }))
}

/** Shared chart shell: responsive viewBox, grid lines, axis labels. */
export function ChartFrame({ dims = DIMS, xTicks, yTicks, children }: {
  dims?: Dims
  xTicks: XTick[]
  yTicks: YTick[]
  children: ReactNode
}) {
  const a = plotArea(dims)
  return (
    <svg viewBox={`0 0 ${dims.w} ${dims.h}`} style={{ width: '100%', display: 'block' }} role="img">
      {yTicks.map((t) => (
        <g key={`y${t.y}`}>
          <line x1={a.x0} x2={a.x1} y1={t.y} y2={t.y} stroke="var(--line)" strokeWidth={1} />
          <text x={a.x0 - 6} y={t.y + 3} textAnchor="end" fontSize={10} fill="var(--faint)">{t.label}</text>
        </g>
      ))}
      {xTicks.map((t) => (
        <text key={`x${t.x}`} x={t.x} y={dims.h - 6} textAnchor={t.anchor} fontSize={10} fill="var(--faint)">
          {t.label}
        </text>
      ))}
      {children}
    </svg>
  )
}

// ---------------------------------------------------------------------------
// Weight: raw weigh-ins as faint noise dots, EWMA trend as the signal line
// ---------------------------------------------------------------------------

export function WeightChart({ points, from, to }: { points: TrendPoint[]; from: ISODate; to: ISODate }) {
  const a = plotArea(DIMS)
  const x = scaleLinear([0, Math.max(1, daysBetween(from, to))], [a.x0, a.x1])
  const xOf = (d: ISODate) => x(daysBetween(from, d))

  const vals = points.flatMap((p) => (p.raw !== undefined ? [p.raw, p.trend] : [p.trend]))
  const lo = Math.min(...vals) - 1
  const hi = Math.max(...vals) + 1
  const y = scaleLinear([lo, hi], [a.yBottom, a.yTop])

  const fmtTick = (t: number) => (Number.isInteger(t) ? String(t) : t.toFixed(1))
  const yTicks = niceTicks(lo, hi, 4).map((t) => ({ y: y(t), label: fmtTick(t) }))
  const raws = points.filter((p): p is TrendPoint & { raw: number } => p.raw !== undefined)

  return (
    <ChartFrame xTicks={dateXTicks(from, to, xOf)} yTicks={yTicks}>
      {raws.map((p) => (
        <circle key={p.date} cx={xOf(p.date)} cy={y(p.raw)} r={2.5} fill="var(--faint)" fillOpacity={0.85} />
      ))}
      <path
        d={linePath(points.map((p) => ({ x: xOf(p.date), y: y(p.trend) })))}
        fill="none"
        stroke="var(--text)"
        strokeWidth={2}
        strokeLinejoin="round"
        strokeLinecap="round"
      />
    </ChartFrame>
  )
}

// ---------------------------------------------------------------------------
// Expenditure: the TDEE estimate stepping through history.
// Hollow faint dots mark low-confidence estimates.
// ---------------------------------------------------------------------------

export function TdeeChart({ series, from, to }: { series: TdeeEstimate[]; from: ISODate; to: ISODate }) {
  const a = plotArea(DIMS)
  const x = scaleLinear([0, Math.max(1, daysBetween(from, to))], [a.x0, a.x1])
  const xOf = (d: ISODate) => x(daysBetween(from, d))

  const vals = series.map((s) => s.tdee)
  const pad = Math.max(75, (Math.max(...vals) - Math.min(...vals)) * 0.2)
  const lo = Math.min(...vals) - pad
  const hi = Math.max(...vals) + pad
  const y = scaleLinear([lo, hi], [a.yBottom, a.yTop])

  const yTicks = niceTicks(lo, hi, 3).map((t) => ({ y: y(t), label: fmtInt(t) }))
  const pts = series.map((s) => ({ s, x: xOf(s.date), y: y(s.tdee) }))

  return (
    <ChartFrame xTicks={dateXTicks(from, to, xOf)} yTicks={yTicks}>
      <path
        d={linePath(pts)}
        fill="none"
        stroke="var(--text)"
        strokeWidth={2}
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      {pts.map((p) =>
        p.s.confidence === 'low' ? (
          <circle key={p.s.date} cx={p.x} cy={p.y} r={3} fill="var(--bg)" stroke="var(--faint)" strokeWidth={1.5} />
        ) : (
          <circle key={p.s.date} cx={p.x} cy={p.y} r={2} fill="var(--text)" />
        ),
      )}
    </ChartFrame>
  )
}

// ---------------------------------------------------------------------------
// Intake vs target: daily kcal bars against the dashed target in force.
// Over-target bars are the ONLY var(--hot) usage on this page's charts.
// ---------------------------------------------------------------------------

export interface IntakeDay {
  date: ISODate
  kcal: number
  logged: boolean // >= MIN_LOGGED_KCAL; under-logged days render as faint stubs
  target?: number // target in force that day (latest check-in on/before)
}

export function IntakeChart({ days }: { days: IntakeDay[] }) {
  const a = plotArea(DIMS)
  const n = days.length
  const slot = (a.x1 - a.x0) / Math.max(1, n)
  const barW = Math.max(2, slot * 0.62)

  const yMax = Math.max(1200, ...days.map((d) => d.kcal), ...days.map((d) => d.target ?? 0)) * 1.06
  const y = scaleLinear([0, yMax], [a.yBottom, a.yTop])
  const yTicks = niceTicks(0, yMax, 3)
    .filter((t) => t > 0)
    .map((t) => ({ y: y(t), label: fmtInt(t) }))

  const xFor = (i: number) => a.x0 + i * slot + slot / 2
  const tickIdx = n >= 3 ? [0, Math.floor((n - 1) / 2), n - 1] : days.map((_, i) => i)
  const xTicks: XTick[] = tickIdx.map((i, j) => ({
    x: xFor(i),
    label: fmtDateShort(days[i].date),
    anchor: anchorFor(j, tickIdx.length),
  }))

  // Consecutive days sharing a target collapse into one dashed segment,
  // so target changes at check-ins read as visible steps.
  const segs: { i0: number; i1: number; target: number }[] = []
  for (let i = 0; i < n; i++) {
    const t = days[i].target
    if (t === undefined) continue
    const last = segs[segs.length - 1]
    if (last && last.i1 === i - 1 && last.target === t) last.i1 = i
    else segs.push({ i0: i, i1: i, target: t })
  }

  return (
    <ChartFrame xTicks={xTicks} yTicks={yTicks}>
      <line x1={a.x0} x2={a.x1} y1={a.yBottom} y2={a.yBottom} stroke="var(--line-strong)" strokeWidth={1} />
      {days.map((d, i) => {
        const h = Math.max(d.logged ? 1 : 2, a.yBottom - y(d.kcal))
        const over = d.logged && d.target !== undefined && d.kcal > d.target
        return (
          <rect
            key={d.date}
            x={a.x0 + i * slot + (slot - barW) / 2}
            y={a.yBottom - h}
            width={barW}
            height={h}
            rx={1}
            fill={d.logged ? (over ? 'var(--hot)' : 'var(--text)') : 'var(--faint)'}
            fillOpacity={d.logged ? 0.8 : 0.45}
          />
        )
      })}
      {segs.map((s) => (
        <line
          key={`t${s.i0}`}
          x1={a.x0 + s.i0 * slot + 1}
          x2={a.x0 + (s.i1 + 1) * slot - 1}
          y1={y(s.target)}
          y2={y(s.target)}
          stroke="var(--dim)"
          strokeWidth={1.5}
          strokeDasharray="4 3"
        />
      ))}
    </ChartFrame>
  )
}
