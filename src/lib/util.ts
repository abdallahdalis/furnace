import type { ISODate } from './types'

export function toISO(d: Date): ISODate {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export function todayISO(): ISODate {
  return toISO(new Date())
}

export function parseISO(s: ISODate): Date {
  const [y, m, d] = s.split('-').map(Number)
  return new Date(y, m - 1, d)
}

// DST-safe: compares calendar days via UTC. Positive when b is after a.
export function daysBetween(a: ISODate, b: ISODate): number {
  const [ay, am, ad] = a.split('-').map(Number)
  const [by, bm, bd] = b.split('-').map(Number)
  return Math.round((Date.UTC(by, bm - 1, bd) - Date.UTC(ay, am - 1, ad)) / 86400000)
}

export function addDays(s: ISODate, n: number): ISODate {
  const d = parseISO(s)
  d.setDate(d.getDate() + n)
  return toISO(d)
}

export function fmtDateShort(s: ISODate): string {
  return parseISO(s).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

export function fmtDateLong(s: ISODate): string {
  return parseISO(s).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })
}

export function uid(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : Math.random().toString(36).slice(2) + Date.now().toString(36)
}

export function clamp(x: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, x))
}

export function round(x: number, dp = 0): number {
  const f = 10 ** dp
  return Math.round(x * f) / f
}

export function fmtInt(n: number): string {
  return Math.round(n).toLocaleString('en-US')
}

export function fmt1(n: number): string {
  return round(n, 1).toFixed(1)
}

export function fmtSigned(n: number, dp = 0): string {
  const r = round(n, dp)
  const s = dp > 0 ? r.toFixed(dp) : Math.round(r).toLocaleString('en-US')
  return r > 0 ? `+${s}` : s
}
