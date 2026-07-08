import { useState } from 'react'
import { Field, NumInput, Seg, Sheet, Stepper } from '../../components/ui'
import { addFoodLog, deleteCustomFood, deleteFavorite, deleteRecipe, putFavorite } from '../../lib/db'
import { macrosForGrams } from '../../lib/foodSearch'
import type { CustomFood, FoodLogEntry, Favorite, MacroSet, Recipe } from '../../lib/types'
import { MacroPreview, StarButton } from './bits'
import {
  ZERO_MACROS, buildEntry, defaultSlot, favKeyFor, fmtNum, scaleServings, type LogModel,
} from './helpers'

/**
 * The single logging sheet used by every source (search, recent, favorites,
 * custom, recipes, barcode). Mount fresh per open (parent keys it) so state
 * initializes from the model.
 */
export default function LogSheet({ model, slots, favorites, onClose, onLogged, onEditCustom, onEditRecipe, onDeleted }: {
  model: LogModel
  slots: string[]
  favorites: Favorite[]
  onClose: () => void
  onLogged: (e: FoodLogEntry) => void
  onEditCustom: (f: CustomFood) => void
  onEditRecipe: (r: Recipe) => void
  onDeleted: (msg: string) => void
}) {
  const [grams, setGrams] = useState<number | ''>(model.initialGrams ?? 100)
  const [portionDesc, setPortionDesc] = useState<string | undefined>(model.initialPortionDesc)
  const [servings, setServings] = useState(model.initialServings ?? 1)
  const [slot, setSlot] = useState(() => defaultSlot(slots))
  const [busy, setBusy] = useState(false)

  const gramsNum = typeof grams === 'number' ? grams : 0
  const macros: MacroSet = model.mode === 'grams'
    ? macrosForGrams(model.per100g ?? ZERO_MACROS, gramsNum)
    : scaleServings(model.perServing ?? ZERO_MACROS, servings)

  const canLog = model.mode === 'grams' ? gramsNum > 0 : servings > 0

  function currentPortionDesc(): string | undefined {
    if (model.mode === 'grams') return portionDesc ?? (gramsNum > 0 ? `${fmtNum(gramsNum)} g` : undefined)
    const desc = model.servingDesc
    if (!desc || desc === 'serving') return `${fmtNum(servings)} serving${servings === 1 ? '' : 's'}`
    return servings === 1 ? desc : `${fmtNum(servings)} × ${desc}`
  }

  const favKey = favKeyFor(model.source, model.refId, model.name)
  const isFav = favorites.some((f) => f.key === favKey)

  async function toggleFav() {
    if (isFav) {
      await deleteFavorite(favKey)
    } else {
      await putFavorite({
        key: favKey,
        source: model.source,
        refId: model.refId,
        name: model.name,
        defaultGrams: model.mode === 'grams' && gramsNum > 0 ? gramsNum : undefined,
        portionDesc: currentPortionDesc(),
        lastMacros: macros,
        addedAt: Date.now(),
      })
    }
  }

  async function log() {
    if (busy || !canLog) return
    setBusy(true)
    try {
      const entry = buildEntry({
        name: model.name,
        source: model.source,
        refId: model.refId,
        macros,
        slot,
        grams: model.mode === 'grams' ? gramsNum : undefined,
        portionDesc: currentPortionDesc(),
      })
      await addFoodLog(entry)
      onLogged(entry)
    } finally {
      setBusy(false)
    }
  }

  const custom = model.custom
  const recipe = model.recipe

  async function delCustom(f: CustomFood) {
    if (!window.confirm(`Delete "${f.name}"? Past log entries keep their macros.`)) return
    await deleteCustomFood(f.id)
    onDeleted(`Deleted ${f.name}`)
  }

  async function delRecipe(r: Recipe) {
    if (!window.confirm(`Delete "${r.name}"? Past log entries keep their macros.`)) return
    await deleteRecipe(r.id)
    onDeleted(`Deleted ${r.name}`)
  }

  return (
    <Sheet open onClose={onClose} title={model.name}>
      <MacroPreview m={macros} />

      {model.mode === 'grams' && (
        <>
          {model.portions && model.portions.length > 0 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 14 }}>
              {model.portions.map((p) => {
                const active = portionDesc === p.desc && gramsNum === p.grams
                return (
                  <button
                    key={`${p.desc}-${p.grams}`}
                    className="btn small"
                    style={{
                      minHeight: 44,
                      borderRadius: 10,
                      ...(active ? { background: 'var(--text)', color: '#000', borderColor: 'var(--text)' } : {}),
                    }}
                    onClick={() => { setGrams(p.grams); setPortionDesc(p.desc) }}
                  >
                    {p.desc}
                    <span className="mono" style={{ opacity: 0.6, fontSize: 12 }}>{p.grams}g</span>
                  </button>
                )
              })}
            </div>
          )}
          <Field label="Grams">
            <NumInput
              value={grams}
              min={0}
              step={1}
              placeholder="100"
              onChange={(v) => { setGrams(v); setPortionDesc(undefined) }}
            />
          </Field>
        </>
      )}

      {model.mode === 'servings' && (
        <Field label={model.servingDesc && model.servingDesc !== 'serving' ? `Servings — ${model.servingDesc}` : 'Servings'}>
          <Stepper
            value={servings}
            step={0.25}
            min={0.25}
            format={fmtNum}
            onChange={setServings}
          />
        </Field>
      )}

      <Field label="Meal">
        <Seg
          options={slots.map((s) => ({ value: s, label: s }))}
          value={slot}
          onChange={setSlot}
        />
      </Field>

      <div className="row" style={{ marginTop: 4, marginBottom: 10 }}>
        <StarButton active={isFav} onClick={() => { void toggleFav() }} />
        <button className="btn primary" style={{ flex: 1 }} disabled={!canLog || busy} onClick={() => { void log() }}>
          Log
        </button>
      </div>

      {custom && (
        <div className="row" style={{ marginBottom: 8 }}>
          <button className="btn small" style={{ flex: 1, minHeight: 44 }} onClick={() => onEditCustom(custom)}>
            Edit food
          </button>
          <button className="btn small danger" style={{ flex: 1, minHeight: 44 }} onClick={() => { void delCustom(custom) }}>
            Delete
          </button>
        </div>
      )}

      {recipe && (
        <div className="row" style={{ marginBottom: 8 }}>
          <button className="btn small" style={{ flex: 1, minHeight: 44 }} onClick={() => onEditRecipe(recipe)}>
            Edit recipe
          </button>
          <button className="btn small danger" style={{ flex: 1, minHeight: 44 }} onClick={() => { void delRecipe(recipe) }}>
            Delete
          </button>
        </div>
      )}
    </Sheet>
  )
}
