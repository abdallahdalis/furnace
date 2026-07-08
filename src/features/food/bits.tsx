import type { MacroSet } from '../../lib/types'
import { fmtInt } from '../../lib/util'
import { fmtG } from './helpers'

/* Small presentational pieces shared across the Food page sheets/lists. */

export function MacroPreview({ m }: { m: MacroSet }) {
  return (
    <div style={{ margin: '2px 0 14px' }}>
      <div className="row" style={{ alignItems: 'baseline', gap: 6 }}>
        <span className="big-num lg">{fmtInt(m.kcal)}</span>
        <span className="num-sub">kcal</span>
      </div>
      <div className="row small dim" style={{ gap: 14, marginTop: 4, flexWrap: 'wrap' }}>
        <span><span className="mono">{fmtG(m.protein)}</span>g protein</span>
        <span><span className="mono">{fmtG(m.fat)}</span>g fat</span>
        <span><span className="mono">{fmtG(m.carbs)}</span>g carbs</span>
        <span><span className="mono">{fmtG(m.fiber)}</span>g fiber</span>
      </div>
    </div>
  )
}

/** Compact one-line macro summary, used in the recipe builder totals. */
export function MacroLine({ m }: { m: MacroSet }) {
  return (
    <span className="mono" style={{ fontSize: 13 }}>
      {fmtInt(m.kcal)} kcal · {fmtG(m.protein)}p {fmtG(m.fat)}f {fmtG(m.carbs)}c
    </span>
  )
}

export function StarButton({ active, onClick }: { active: boolean; onClick: () => void }) {
  return (
    <button
      className="icon-btn"
      aria-label={active ? 'Remove from favorites' : 'Add to favorites'}
      aria-pressed={active}
      onClick={onClick}
      style={{
        border: '1px solid var(--line-strong)',
        borderRadius: 'var(--radius-sm)',
        background: 'var(--card-2)',
        color: active ? 'var(--text)' : 'var(--faint)',
      }}
    >
      <svg width="22" height="22" viewBox="0 0 24 24" fill={active ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.8">
        <path d="M12 3l2.7 5.6 6.1.8-4.5 4.3 1.1 6-5.4-2.9-5.4 2.9 1.1-6L3.2 9.4l6.1-.8L12 3z" strokeLinejoin="round" />
      </svg>
    </button>
  )
}

/** Prominent 44px "+" — the one-tap instant relog path. */
export function PlusButton({ onClick, label }: { onClick: () => void; label: string }) {
  return (
    <button
      className="btn"
      aria-label={label}
      style={{ width: 44, minWidth: 44, height: 44, minHeight: 44, padding: 0, borderRadius: 12, fontSize: 24, lineHeight: 1 }}
      onClick={(e) => { e.stopPropagation(); onClick() }}
    >
      +
    </button>
  )
}

export function BarcodeIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
      <path d="M4 6v12M8 6v12M11 6v8M14 6v12M17 6v8M20 6v12" />
    </svg>
  )
}
