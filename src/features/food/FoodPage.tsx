import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { PageProps } from '../../App'
import { Card, Empty, ListRow, Seg } from '../../components/ui'
import { addFoodLog, getCustomFoods, getFavorites, getRecentFoods, getRecipes } from '../../lib/db'
import { dbLoadFailed, loadFoodDb, searchFoods } from '../../lib/foodSearch'
import { useDbData, useSettings } from '../../lib/hooks'
import type { CustomFood, DbFood, Favorite, FoodLogEntry, Recipe } from '../../lib/types'
import { fmtInt } from '../../lib/util'
import { BarcodeIcon, PlusButton } from './bits'
// Lazy: keeps the heavy zxing decoder out of the main bundle until a scan starts.
const BarcodeSheet = lazy(() => import('./BarcodeSheet'))
import CustomFoodSheet from './CustomFoodSheet'
import {
  FALLBACK_SLOTS, buildEntry, defaultSlot, fmtNum, macrosOf,
  modelFromCustom, modelFromDbFood, modelFromEntry, modelFromFavorite, modelFromOff, modelFromRecipe,
  recipePerServing, type LogModel, type RefSources,
} from './helpers'
import LogSheet from './LogSheet'
import QuickAddSheet from './QuickAddSheet'
import RecipeSheet from './RecipeSheet'

type FoodTab = 'recent' | 'search' | 'favorites' | 'custom' | 'recipes'

const TAB_OPTIONS: { value: FoodTab; label: string }[] = [
  { value: 'recent', label: 'Recent' },
  { value: 'search', label: 'Search' },
  { value: 'favorites', label: 'Favorites' },
  { value: 'custom', label: 'Custom' },
  { value: 'recipes', label: 'Recipes' },
]

export default function FoodPage(_props: PageProps) {
  const { settings } = useSettings()
  const slots = settings?.mealSlots?.length ? settings.mealSlots : FALLBACK_SLOTS

  const [tab, setTab] = useState<FoodTab>('recent')
  const [query, setQuery] = useState('')
  const [debounced, setDebounced] = useState('')
  useEffect(() => {
    const t = window.setTimeout(() => setDebounced(query), 150)
    return () => window.clearTimeout(t)
  }, [query])

  // Bundled USDA db — loaded once, cached in state.
  const [foods, setFoods] = useState<DbFood[]>([])
  const [dbFailed, setDbFailed] = useState(false)
  const [dbReady, setDbReady] = useState(false)
  useEffect(() => {
    let ok = true
    void loadFoodDb().then((f) => {
      if (!ok) return
      setFoods(f)
      setDbFailed(dbLoadFailed())
      setDbReady(true)
    })
    return () => { ok = false }
  }, [])

  const { data: recents } = useDbData(() => getRecentFoods(20))
  const { data: favorites } = useDbData(getFavorites)
  const { data: customFoods } = useDbData(getCustomFoods)
  const { data: recipes } = useDbData(getRecipes)

  const refs: RefSources = { foods, customFoods: customFoods ?? [], recipes: recipes ?? [] }

  const results = useMemo(() => searchFoods(foods, debounced), [foods, debounced])

  // ---------- sheets ----------
  const [logModel, setLogModel] = useState<LogModel | null>(null)
  const [logKey, setLogKey] = useState(0)
  const [quickAdd, setQuickAdd] = useState<{ name?: string } | null>(null)
  const [customEditor, setCustomEditor] = useState<{ food: CustomFood | null; name?: string } | null>(null)
  const [recipeEditor, setRecipeEditor] = useState<{ recipe: Recipe | null } | null>(null)
  const [barcodeOpen, setBarcodeOpen] = useState(false)

  function openLog(m: LogModel) {
    setLogKey((k) => k + 1)
    setLogModel(m)
  }

  // ---------- brief confirmation toast ----------
  const [toast, setToast] = useState<ReactNode>(null)
  const toastTimer = useRef<number | undefined>(undefined)
  function showToast(node: ReactNode) {
    window.clearTimeout(toastTimer.current)
    setToast(node)
    toastTimer.current = window.setTimeout(() => setToast(null), 1800)
  }
  useEffect(() => () => window.clearTimeout(toastTimer.current), [])

  function loggedToast(e: FoodLogEntry) {
    showToast(
      <>Logged {e.name} — <span className="mono">{fmtInt(e.kcal)}</span> kcal</>,
    )
  }

  // ---------- 1-tap instant relog paths ----------
  async function instantRelog(e: FoodLogEntry) {
    const entry = buildEntry({
      name: e.name, source: e.source, refId: e.refId, macros: macrosOf(e),
      slot: defaultSlot(slots), grams: e.grams, portionDesc: e.portionDesc,
    })
    await addFoodLog(entry)
    loggedToast(entry)
  }

  async function instantRelogFavorite(f: Favorite) {
    if (!f.lastMacros) {
      openLog(modelFromFavorite(f, refs))
      return
    }
    const entry = buildEntry({
      name: f.name, source: f.source, refId: f.refId, macros: f.lastMacros,
      slot: defaultSlot(slots), grams: f.defaultGrams, portionDesc: f.portionDesc,
    })
    await addFoodLog(entry)
    loggedToast(entry)
  }

  // ---------- tab content ----------
  let content: ReactNode = null

  if (tab === 'recent') {
    content = !recents ? null : recents.length === 0 ? (
      <Empty>Nothing logged yet. Search for a food, scan a barcode, or use Quick add.</Empty>
    ) : (
      <Card>
        {recents.map((e) => (
          <ListRow
            key={e.id}
            title={e.name}
            sub={
              <>
                last: <span className="mono">{fmtInt(e.kcal)}</span> kcal
                {e.portionDesc ? ` · ${e.portionDesc}` : ''}
              </>
            }
            right={<PlusButton label={`Log ${e.name} again`} onClick={() => { void instantRelog(e) }} />}
            onClick={() => openLog(modelFromEntry(e, refs))}
          />
        ))}
      </Card>
    )
  }

  if (tab === 'search') {
    if (dbFailed) {
      content = (
        <Card title="Food database missing">
          <p className="small dim" style={{ marginBottom: 12 }}>
            The bundled food database didn't load. Run <span className="mono">npm run food-db</span> and
            rebuild to enable search. You can still log everything else:
          </p>
          <div className="row">
            <button className="btn" style={{ flex: 1 }} onClick={() => setQuickAdd({ name: query.trim() || undefined })}>
              Quick add
            </button>
            <button className="btn" style={{ flex: 1 }} onClick={() => setCustomEditor({ food: null, name: query.trim() || undefined })}>
              Custom food
            </button>
          </div>
        </Card>
      )
    } else if (!debounced.trim()) {
      content = dbReady ? (
        <Empty>Search <span className="mono">{fmtInt(foods.length)}</span> foods by name.</Empty>
      ) : null
    } else if (results.length === 0) {
      content = (
        <Empty>
          <div style={{ marginBottom: 12 }}>No results for &ldquo;{debounced.trim()}&rdquo; — add it manually?</div>
          <div className="row" style={{ justifyContent: 'center' }}>
            <button className="btn" onClick={() => setQuickAdd({ name: debounced.trim() })}>
              Quick add
            </button>
            <button className="btn" onClick={() => setCustomEditor({ food: null, name: debounced.trim() })}>
              Custom food
            </button>
          </div>
        </Empty>
      )
    } else {
      content = (
        <Card>
          {results.map((f) => (
            <ListRow
              key={f.id}
              title={f.name}
              sub={f.cat}
              right={
                <>
                  <div className="mono" style={{ fontSize: 15, fontWeight: 600 }}>{fmtInt(f.per100g.kcal)}</div>
                  <div className="lr-sub">kcal/100g</div>
                </>
              }
              onClick={() => openLog(modelFromDbFood(f))}
            />
          ))}
        </Card>
      )
    }
  }

  if (tab === 'favorites') {
    content = !favorites ? null : favorites.length === 0 ? (
      <Empty>No favorites yet. Star a food in the log sheet to pin it here for one-tap logging.</Empty>
    ) : (
      <Card>
        {favorites.map((f) => (
          <ListRow
            key={f.key}
            title={f.name}
            sub={
              f.lastMacros ? (
                <>
                  <span className="mono">{fmtInt(f.lastMacros.kcal)}</span> kcal
                  {f.portionDesc ? ` · ${f.portionDesc}` : ''}
                </>
              ) : f.portionDesc
            }
            right={<PlusButton label={`Log ${f.name}`} onClick={() => { void instantRelogFavorite(f) }} />}
            onClick={() => openLog(modelFromFavorite(f, refs))}
          />
        ))}
      </Card>
    )
  }

  if (tab === 'custom') {
    const list = (customFoods ?? []).slice().sort((a, b) => b.createdAt - a.createdAt)
    content = (
      <>
        <button className="btn block" style={{ marginBottom: 12 }} onClick={() => setCustomEditor({ food: null })}>
          New custom food
        </button>
        {!customFoods ? null : list.length === 0 ? (
          <Empty>No custom foods yet. Create one for anything not in the database — homemade meals, local brands.</Empty>
        ) : (
          <Card>
            {list.map((f) => (
              <ListRow
                key={f.id}
                title={f.name}
                sub={f.per.unit === 'g' ? `per ${fmtNum(f.per.amount)} g` : `per ${f.per.desc ?? 'serving'}`}
                right={
                  <>
                    <div className="mono" style={{ fontSize: 15, fontWeight: 600 }}>{fmtInt(f.macros.kcal)}</div>
                    <div className="lr-sub">kcal</div>
                  </>
                }
                onClick={() => openLog(modelFromCustom(f))}
              />
            ))}
          </Card>
        )}
      </>
    )
  }

  if (tab === 'recipes') {
    const list = (recipes ?? []).slice().sort((a, b) => b.createdAt - a.createdAt)
    content = (
      <>
        <button className="btn block" style={{ marginBottom: 12 }} onClick={() => setRecipeEditor({ recipe: null })}>
          New recipe
        </button>
        {!recipes ? null : list.length === 0 ? (
          <Empty>No recipes yet. Build one from ingredients, then log it by the serving.</Empty>
        ) : (
          <Card>
            {list.map((r) => (
              <ListRow
                key={r.id}
                title={r.name}
                sub={
                  <>
                    <span className="mono">{fmtNum(r.servings)}</span> servings · <span className="mono">{fmtInt(recipePerServing(r).kcal)}</span> kcal/serving
                  </>
                }
                onClick={() => openLog(modelFromRecipe(r))}
              />
            ))}
          </Card>
        )}
      </>
    )
  }

  return (
    <>
      <div className="page-title">Food</div>

      <div className="row" style={{ marginBottom: 10 }}>
        <input
          value={query}
          placeholder="Search foods…"
          aria-label="Search foods"
          onChange={(e) => {
            const v = e.target.value
            setQuery(v)
            if (v.trim() && tab !== 'search') setTab('search')
          }}
          style={{ flex: 1 }}
        />
        <button
          className="icon-btn"
          aria-label="Scan barcode"
          onClick={() => setBarcodeOpen(true)}
          style={{
            border: '1px solid var(--line-strong)',
            borderRadius: 'var(--radius-sm)',
            background: 'var(--card-2)',
            color: 'var(--text)',
          }}
        >
          <BarcodeIcon />
        </button>
      </div>

      <button
        className="btn block"
        style={{ marginBottom: 10, justifyContent: 'space-between' }}
        onClick={() => setQuickAdd({})}
      >
        <span>Quick add</span>
        <span className="small" style={{ color: 'var(--dim)', fontWeight: 500 }}>raw macros</span>
      </button>

      <Seg options={TAB_OPTIONS} value={tab} onChange={setTab} />

      <div style={{ marginTop: 12 }}>{content}</div>

      {logModel && (
        <LogSheet
          key={logKey}
          model={logModel}
          slots={slots}
          favorites={favorites ?? []}
          onClose={() => setLogModel(null)}
          onLogged={(e) => { setLogModel(null); loggedToast(e) }}
          onEditCustom={(f) => { setLogModel(null); setCustomEditor({ food: f }) }}
          onEditRecipe={(r) => { setLogModel(null); setRecipeEditor({ recipe: r }) }}
          onDeleted={(msg) => { setLogModel(null); showToast(msg) }}
        />
      )}

      {quickAdd && (
        <QuickAddSheet
          initialName={quickAdd.name}
          slots={slots}
          onClose={() => setQuickAdd(null)}
          onLogged={(e) => { setQuickAdd(null); loggedToast(e) }}
        />
      )}

      {customEditor && (
        <CustomFoodSheet
          food={customEditor.food}
          initialName={customEditor.name}
          onClose={() => setCustomEditor(null)}
          onSaved={(f) => {
            setCustomEditor(null)
            openLog(modelFromCustom(f))
          }}
        />
      )}

      {recipeEditor && (
        <RecipeSheet
          recipe={recipeEditor.recipe}
          foods={foods}
          onClose={() => setRecipeEditor(null)}
          onSaved={(r) => {
            setRecipeEditor(null)
            setTab('recipes')
            showToast(<>Saved {r.name}</>)
          }}
          onDeleted={(msg) => { setRecipeEditor(null); showToast(msg) }}
        />
      )}

      {barcodeOpen && (
        <Suspense fallback={null}>
          <BarcodeSheet
            onClose={() => setBarcodeOpen(false)}
            onProduct={(p) => { setBarcodeOpen(false); openLog(modelFromOff(p)) }}
            onCreateCustom={(name) => { setBarcodeOpen(false); setCustomEditor({ food: null, name }) }}
          />
        </Suspense>
      )}

      {toast && (
        <div
          style={{
            position: 'fixed', left: 0, right: 0,
            bottom: 'calc(96px + var(--safe-bottom))',
            display: 'flex', justifyContent: 'center',
            zIndex: 60, pointerEvents: 'none',
          }}
          role="status"
        >
          <div
            style={{
              background: 'var(--card-2)', border: '1px solid var(--line-strong)',
              borderRadius: 999, padding: '10px 18px',
              fontSize: 14, fontWeight: 600,
              maxWidth: '88%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
              animation: 'fadeIn 0.15s ease',
            }}
          >
            {toast}
          </div>
        </div>
      )}
    </>
  )
}
