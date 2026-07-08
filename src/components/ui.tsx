import type { ReactNode } from 'react'
import { useEffect } from 'react'

/* Shared primitives. Feature pages compose these — don't reinvent them. */

export function Card({ title, action, children, onClick }: {
  title?: string
  action?: ReactNode
  children: ReactNode
  onClick?: () => void
}) {
  return (
    <section className="card" onClick={onClick}>
      {title !== undefined && (
        <div className="card-title">
          <span>{title}</span>
          {action}
        </div>
      )}
      {children}
    </section>
  )
}

export function BigStat({ label, value, sub, size = 'lg', over = false }: {
  label?: string
  value: ReactNode
  sub?: ReactNode
  size?: 'xl' | 'lg' | 'md'
  over?: boolean
}) {
  return (
    <div>
      {label && <div className="num-label">{label}</div>}
      <div className={`big-num ${size}${over ? ' over' : ''}`}>{value}</div>
      {sub && <div className="num-sub">{sub}</div>}
    </div>
  )
}

export function Bar({ value, max, over }: { value: number; max: number; over?: boolean }) {
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0
  const isOver = over ?? (max > 0 && value > max)
  return (
    <div className="bar-track">
      <div className={`bar-fill${isOver ? ' over' : ''}`} style={{ width: `${pct}%` }} />
    </div>
  )
}

export function Seg<T extends string>({ options, value, onChange }: {
  options: { value: T; label: string }[]
  value: T
  onChange: (v: T) => void
}) {
  return (
    <div className="seg">
      {options.map((o) => (
        <button key={o.value} className={o.value === value ? 'active' : ''} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function Sheet({ open, onClose, title, children }: {
  open: boolean
  onClose: () => void
  title?: string
  children: ReactNode
}) {
  useEffect(() => {
    if (!open) return
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = prev }
  }, [open])
  if (!open) return null
  return (
    <>
      <div className="sheet-backdrop" onClick={onClose} />
      <div className="sheet" role="dialog" aria-modal="true">
        <div className="sheet-header">
          <div className="sheet-title">{title}</div>
          <button className="icon-btn" onClick={onClose} aria-label="Close">✕</button>
        </div>
        <div className="sheet-body">{children}</div>
      </div>
    </>
  )
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
    </label>
  )
}

export function ListRow({ title, sub, right, onClick }: {
  title: ReactNode
  sub?: ReactNode
  right?: ReactNode
  onClick?: () => void
}) {
  return (
    <div className="list-row" onClick={onClick}>
      <div className="lr-main">
        <div className="lr-title">{title}</div>
        {sub && <div className="lr-sub">{sub}</div>}
      </div>
      {right && <div className="lr-right">{right}</div>}
    </div>
  )
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty">{children}</div>
}

export function Stepper({ value, onChange, step = 1, min = 0, format }: {
  value: number
  onChange: (v: number) => void
  step?: number
  min?: number
  format?: (v: number) => string
}) {
  // Full 44px tap targets — steppers get hammered mid-set with shaky hands.
  return (
    <div className="row" style={{ gap: 6 }}>
      <button className="btn" style={{ minWidth: 48, padding: 0 }} onClick={() => onChange(Math.max(min, +(value - step).toFixed(2)))}>−</button>
      <div className="mono" style={{ minWidth: 56, textAlign: 'center', fontSize: 17, fontWeight: 600 }}>
        {format ? format(value) : value}
      </div>
      <button className="btn" style={{ minWidth: 48, padding: 0 }} onClick={() => onChange(+(value + step).toFixed(2))}>+</button>
    </div>
  )
}

/** Numeric input that tolerates being cleared while typing. */
export function NumInput({ value, onChange, placeholder, step, min, max, style }: {
  value: number | ''
  onChange: (v: number | '') => void
  placeholder?: string
  step?: number
  min?: number
  max?: number
  style?: React.CSSProperties
}) {
  return (
    <input
      type="number"
      inputMode="decimal"
      value={value}
      placeholder={placeholder}
      step={step}
      min={min}
      max={max}
      style={style}
      onChange={(e) => {
        const raw = e.target.value
        if (raw === '') return onChange('')
        const n = Number(raw)
        if (Number.isFinite(n)) onChange(n)
      }}
    />
  )
}
