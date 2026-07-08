import { useMemo, useState } from 'react'
import { Empty, Field, ListRow, NumInput, Seg, Sheet } from '../../components/ui'
import { sumMacros } from '../../lib/algorithm'
import { deleteRecipe, putRecipe } from '../../lib/db'
import { macrosForGrams, searchFoods } from '../../lib/foodSearch'
import type { DbFood, Recipe, RecipeIngredient } from '../../lib/types'
import { fmtInt, uid } from '../../lib/util'
import { MacroLine } from './bits'
import { fmtNum, scaleServings } from './helpers'

/** Recipe builder: name + servings + ingredients (USDA search or manual macros). */
export default function RecipeSheet({ recipe, foods, onClose, onSaved, onDeleted }: {
  recipe: Recipe | null // null = new
  foods: DbFood[]
  onClose: () => void
  onSaved: (r: Recipe) => void
  onDeleted: (msg: string) => void
}) {
  const [name, setName] = useState(recipe?.name ?? '')
  const [servings, setServings] = useState<number | ''>(recipe?.servings ?? 1)
  const [ingredients, setIngredients] = useState<RecipeIngredient[]>(recipe?.ingredients ?? [])
  const [busy, setBusy] = useState(false)

  // --- add-ingredient state ---
  const [addMode, setAddMode] = useState<'search' | 'manual'>('search')
  const [query, setQuery] = useState('')
  const [picked, setPicked] = useState<DbFood | null>(null)
  const [pickedGrams, setPickedGrams] = useState<number | ''>(100)
  const [mName, setMName] = useState('')
  const [mGrams, setMGrams] = useState<number | ''>('')
  const [mKcal, setMKcal] = useState<number | ''>('')
  const [mProtein, setMProtein] = useState<number | ''>('')
  const [mFat, setMFat] = useState<number | ''>('')
  const [mCarbs, setMCarbs] = useState<number | ''>('')
  const [mFiber, setMFiber] = useState<number | ''>('')

  const results = useMemo(
    () => (picked ? [] : searchFoods(foods, query, 6)),
    [foods, query, picked],
  )

  const servingsNum = typeof servings === 'number' && servings > 0 ? servings : 0
  const total = useMemo(() => sumMacros(ingredients.map((i) => i.macros)), [ingredients])
  const perServing = servingsNum > 0 ? scaleServings(total, 1 / servingsNum) : null

  const canSave = name.trim().length > 0 && servingsNum > 0 && ingredients.length > 0

  function addPicked() {
    if (!picked || typeof pickedGrams !== 'number' || pickedGrams <= 0) return
    setIngredients((list) => [...list, {
      name: picked.name,
      grams: pickedGrams,
      macros: macrosForGrams(picked.per100g, pickedGrams),
    }])
    setPicked(null)
    setPickedGrams(100)
    setQuery('')
  }

  function addManual() {
    if (mKcal === '') return
    setIngredients((list) => [...list, {
      name: mName.trim() || 'Ingredient',
      grams: typeof mGrams === 'number' && mGrams > 0 ? mGrams : undefined,
      macros: {
        kcal: Math.round(mKcal),
        protein: mProtein === '' ? 0 : mProtein,
        fat: mFat === '' ? 0 : mFat,
        carbs: mCarbs === '' ? 0 : mCarbs,
        fiber: mFiber === '' ? 0 : mFiber,
      },
    }])
    setMName(''); setMGrams(''); setMKcal(''); setMProtein(''); setMFat(''); setMCarbs(''); setMFiber('')
  }

  function removeIngredient(idx: number) {
    setIngredients((list) => list.filter((_, i) => i !== idx))
  }

  async function save() {
    if (busy || !canSave) return
    setBusy(true)
    try {
      const r: Recipe = {
        id: recipe?.id ?? uid(),
        name: name.trim(),
        servings: servingsNum,
        ingredients,
        createdAt: recipe?.createdAt ?? Date.now(),
      }
      await putRecipe(r)
      onSaved(r)
    } finally {
      setBusy(false)
    }
  }

  async function del() {
    if (!recipe) return
    if (!window.confirm(`Delete "${recipe.name}"? Past log entries keep their macros.`)) return
    await deleteRecipe(recipe.id)
    onDeleted(`Deleted ${recipe.name}`)
  }

  return (
    <Sheet open onClose={onClose} title={recipe ? 'Edit recipe' : 'New recipe'}>
      <Field label="Name">
        <input value={name} placeholder="e.g. Chicken & rice bowl" onChange={(e) => setName(e.target.value)} />
      </Field>
      <Field label="Servings the recipe makes">
        <NumInput value={servings} min={0.25} step={1} placeholder="1" onChange={setServings} />
      </Field>

      <div className="num-label" style={{ marginBottom: 6 }}>Ingredients</div>
      {ingredients.length === 0 ? (
        <Empty>No ingredients yet — add from the food database or enter macros manually.</Empty>
      ) : (
        <div style={{ marginBottom: 10 }}>
          {ingredients.map((ing, idx) => (
            <ListRow
              key={`${ing.name}-${idx}`}
              title={ing.name}
              sub={
                <>
                  {ing.grams ? <><span className="mono">{fmtNum(ing.grams)}</span> g · </> : null}
                  <span className="mono">{fmtInt(ing.macros.kcal)}</span> kcal
                </>
              }
              right={
                <button
                  className="icon-btn"
                  aria-label={`Remove ${ing.name}`}
                  onClick={(e) => { e.stopPropagation(); removeIngredient(idx) }}
                >
                  ✕
                </button>
              }
            />
          ))}
        </div>
      )}

      <Field label="Add ingredient">
        <Seg
          options={[
            { value: 'search' as const, label: 'Search database' },
            { value: 'manual' as const, label: 'Manual macros' },
          ]}
          value={addMode}
          onChange={(v) => { setAddMode(v); setPicked(null) }}
        />
      </Field>

      {addMode === 'search' && !picked && (
        <>
          <input
            value={query}
            placeholder="Search foods…"
            onChange={(e) => setQuery(e.target.value)}
            style={{ marginBottom: 8 }}
          />
          {query.trim() && results.length === 0 && (
            <Empty>No matches — try manual macros.</Empty>
          )}
          {results.map((f) => (
            <ListRow
              key={f.id}
              title={f.name}
              sub={f.cat}
              right={<span className="mono small">{fmtInt(f.per100g.kcal)} kcal/100g</span>}
              onClick={() => { setPicked(f); setPickedGrams(100) }}
            />
          ))}
        </>
      )}

      {addMode === 'search' && picked && (
        <div style={{ marginBottom: 12 }}>
          <div className="row-between" style={{ marginBottom: 8 }}>
            <div style={{ fontWeight: 600, fontSize: 15 }}>{picked.name}</div>
            <button className="icon-btn" aria-label="Cancel ingredient" onClick={() => setPicked(null)}>✕</button>
          </div>
          {picked.portions && picked.portions.length > 0 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
              {picked.portions.map((p) => (
                <button
                  key={`${p.desc}-${p.grams}`}
                  className="btn small"
                  style={{ minHeight: 44, borderRadius: 10 }}
                  onClick={() => setPickedGrams(p.grams)}
                >
                  {p.desc}
                  <span className="mono" style={{ opacity: 0.6, fontSize: 12 }}>{p.grams}g</span>
                </button>
              ))}
            </div>
          )}
          <div className="row">
            <NumInput value={pickedGrams} min={0} step={1} placeholder="100" onChange={setPickedGrams} style={{ flex: 1 }} />
            <button
              className="btn"
              disabled={typeof pickedGrams !== 'number' || pickedGrams <= 0}
              onClick={addPicked}
            >
              Add
            </button>
          </div>
          {typeof pickedGrams === 'number' && pickedGrams > 0 && (
            <div className="small dim" style={{ marginTop: 6 }}>
              <MacroLine m={macrosForGrams(picked.per100g, pickedGrams)} />
            </div>
          )}
        </div>
      )}

      {addMode === 'manual' && (
        <div style={{ marginBottom: 4 }}>
          <div className="grid-2">
            <Field label="Ingredient name">
              <input value={mName} placeholder="e.g. Olive oil" onChange={(e) => setMName(e.target.value)} />
            </Field>
            <Field label="Grams (optional)">
              <NumInput value={mGrams} min={0} step={1} placeholder="—" onChange={setMGrams} />
            </Field>
            <Field label="Calories (kcal)">
              <NumInput value={mKcal} min={0} step={10} placeholder="0" onChange={setMKcal} />
            </Field>
            <Field label="Protein (g)">
              <NumInput value={mProtein} min={0} step={1} placeholder="0" onChange={setMProtein} />
            </Field>
            <Field label="Fat (g)">
              <NumInput value={mFat} min={0} step={1} placeholder="0" onChange={setMFat} />
            </Field>
            <Field label="Carbs (g)">
              <NumInput value={mCarbs} min={0} step={1} placeholder="0" onChange={setMCarbs} />
            </Field>
            <Field label="Fiber (g)">
              <NumInput value={mFiber} min={0} step={1} placeholder="0" onChange={setMFiber} />
            </Field>
          </div>
          <button className="btn block" disabled={mKcal === ''} onClick={addManual}>
            Add ingredient
          </button>
        </div>
      )}

      <hr className="divider" />
      <div className="row-between" style={{ marginBottom: 4 }}>
        <span className="small dim">Total</span>
        <MacroLine m={total} />
      </div>
      <div className="row-between" style={{ marginBottom: 12 }}>
        <span className="small dim">Per serving{servingsNum > 0 ? ` (of ${fmtNum(servingsNum)})` : ''}</span>
        {perServing ? <MacroLine m={perServing} /> : <span className="small faint">set servings</span>}
      </div>

      <button className="btn primary block" disabled={!canSave || busy} onClick={() => { void save() }} style={{ marginBottom: 8 }}>
        Save recipe
      </button>
      {recipe && (
        <button className="btn danger block" onClick={() => { void del() }} style={{ marginBottom: 8 }}>
          Delete recipe
        </button>
      )}
    </Sheet>
  )
}
