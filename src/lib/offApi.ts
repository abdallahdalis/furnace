import type { MacroSet } from './types'

/**
 * Open Food Facts barcode lookup — the app's ONLY external network call,
 * used on demand when logging a packaged food. Nothing is sent except the
 * barcode itself.
 */

export interface OffProduct {
  barcode: string
  name: string
  brand?: string
  per100g: MacroSet
  servingG?: number
  servingDesc?: string
}

export type OffResult =
  | { status: 'ok'; product: OffProduct }
  | { status: 'not-found' }
  | { status: 'error' } // offline / network failure

export async function lookupBarcode(code: string): Promise<OffResult> {
  const clean = code.replace(/\D/g, '')
  if (!clean) return { status: 'not-found' }
  try {
    const res = await fetch(
      `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(clean)}.json`,
      { headers: { Accept: 'application/json' } },
    )
    if (res.status === 404) return { status: 'not-found' }
    if (!res.ok) return { status: 'error' }
    const j = await res.json()
    if (j.status !== 1 || !j.product) return { status: 'not-found' }
    const p = j.product
    const n = p.nutriments ?? {}
    const kcal =
      toNum(n['energy-kcal_100g']) ??
      (toNum(n['energy_100g']) !== undefined ? toNum(n['energy_100g'])! / 4.184 : undefined)
    if (kcal === undefined) return { status: 'not-found' } // no usable nutrition data
    const per100g: MacroSet = {
      kcal: Math.round(kcal),
      protein: toNum(n['proteins_100g']) ?? 0,
      fat: toNum(n['fat_100g']) ?? 0,
      carbs: toNum(n['carbohydrates_100g']) ?? 0,
      fiber: toNum(n['fiber_100g']) ?? 0,
    }
    const servingG = toNum(p.serving_quantity)
    return {
      status: 'ok',
      product: {
        barcode: clean,
        name: p.product_name || p.generic_name || `Product ${clean}`,
        brand: p.brands || undefined,
        per100g,
        servingG: servingG && servingG > 0 ? servingG : undefined,
        servingDesc: typeof p.serving_size === 'string' ? p.serving_size : undefined,
      },
    }
  } catch {
    return { status: 'error' }
  }
}

function toNum(x: unknown): number | undefined {
  const n = typeof x === 'string' ? parseFloat(x) : typeof x === 'number' ? x : NaN
  return Number.isFinite(n) ? n : undefined
}
