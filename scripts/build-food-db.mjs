#!/usr/bin/env node
// Build the bundled food database for Furnace from USDA FoodData Central "SR Legacy".
// Pure Node (no npm deps); uses system `curl` for download and `unzip` for extraction.
//
// Output: public/data/foods.json — minified array of DbFood:
//   { id, name, cat?, staple?, per100g: { kcal, protein, fat, carbs, fiber }, portions? }
//
// Usage: node scripts/build-food-db.mjs

import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
const OUT_FILE = path.join(ROOT, 'public', 'data', 'foods.json')

const SCRATCH =
  process.env.FURNACE_SCRATCH ||
  '/private/tmp/claude-501/-Users-abdallahdalis/abd77230-9f19-4023-8727-a6398ebb1e27/scratchpad'
const ZIP_PATH = path.join(SCRATCH, 'sr_legacy_csv.zip')
const EXTRACT_DIR = path.join(SCRATCH, 'sr_legacy_extracted')

const CANDIDATE_URLS = [
  'https://fdc.nal.usda.gov/fdc-datasets/FoodData_Central_sr_legacy_csv_2018-04.zip',
  'https://fdc.nal.usda.gov/fdc-datasets/FoodData_Central_sr_legacy_food_csv_2018-04.zip',
]
const DATASETS_PAGE = 'https://fdc.nal.usda.gov/download-datasets/'

// nutrient_nbr -> our macro key (per 100 g)
const NUTRIENT_NBR = { 208: 'kcal', 203: 'protein', 204: 'fat', 205: 'carbs', 291: 'fiber' }

// ---------------------------------------------------------------------------
// download + extract
// ---------------------------------------------------------------------------

function curl(args) {
  return execFileSync('curl', args, { maxBuffer: 1024 * 1024 * 64 })
}

function tryDownload(url, dest) {
  const tmp = dest + '.part'
  try {
    console.log(`  trying ${url}`)
    curl(['-fL', '--retry', '2', '--max-time', '600', '-o', tmp, url])
    fs.renameSync(tmp, dest)
    return true
  } catch {
    fs.rmSync(tmp, { force: true })
    return false
  }
}

function ensureZip() {
  fs.mkdirSync(SCRATCH, { recursive: true })
  if (fs.existsSync(ZIP_PATH) && fs.statSync(ZIP_PATH).size > 1024 * 1024) {
    console.log(`Using cached zip: ${ZIP_PATH}`)
    return
  }
  console.log('Downloading USDA SR Legacy CSV bundle...')
  for (const url of CANDIDATE_URLS) {
    if (tryDownload(url, ZIP_PATH)) return
  }
  // Last resort: scrape the download-datasets page for the current SR Legacy CSV link.
  console.log(`  scraping ${DATASETS_PAGE} for SR Legacy csv link...`)
  const html = curl(['-fsL', '--max-time', '120', DATASETS_PAGE]).toString('utf8')
  const matches = [...html.matchAll(/href="([^"]*sr_legacy[^"]*csv[^"]*\.zip)"/gi)].map((m) => m[1])
  for (let href of matches) {
    if (href.startsWith('/')) href = 'https://fdc.nal.usda.gov' + href
    if (tryDownload(href, ZIP_PATH)) return
  }
  throw new Error('Could not download SR Legacy CSV bundle from any known URL')
}

function extractZip() {
  fs.rmSync(EXTRACT_DIR, { recursive: true, force: true })
  fs.mkdirSync(EXTRACT_DIR, { recursive: true })
  execFileSync('unzip', ['-oq', ZIP_PATH, '-d', EXTRACT_DIR])
}

function findCsv(name) {
  const stack = [EXTRACT_DIR]
  while (stack.length) {
    const dir = stack.pop()
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, entry.name)
      if (entry.isDirectory()) stack.push(p)
      else if (entry.name === name) return p
    }
  }
  throw new Error(`${name} not found under ${EXTRACT_DIR}`)
}

// ---------------------------------------------------------------------------
// CSV parsing (RFC 4180: quoted fields, embedded commas/quotes/newlines)
// ---------------------------------------------------------------------------

function parseCsv(text) {
  const rows = []
  let row = []
  let field = ''
  let inQuotes = false
  const n = text.length
  for (let i = 0; i < n; i++) {
    const c = text[i]
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"'
          i++
        } else {
          inQuotes = false
        }
      } else {
        field += c
      }
    } else if (c === '"') {
      inQuotes = true
    } else if (c === ',') {
      row.push(field)
      field = ''
    } else if (c === '\n') {
      row.push(field)
      field = ''
      rows.push(row)
      row = []
    } else if (c === '\r') {
      // ignore (handles \r\n)
    } else {
      field += c
    }
  }
  if (field !== '' || row.length) {
    row.push(field)
    rows.push(row)
  }
  return rows
}

function readCsv(name) {
  const rows = parseCsv(fs.readFileSync(findCsv(name), 'utf8'))
  const header = rows.shift()
  const idx = Object.fromEntries(header.map((h, i) => [h.trim(), i]))
  return { rows: rows.filter((r) => r.length > 1), idx }
}

// ---------------------------------------------------------------------------
// staples: curated halal/budget staples, matched by tight description regexes
// ---------------------------------------------------------------------------

const STAPLE_PATTERNS = [
  // chicken breast & thigh, meat only (raw + cooked); incl. skinless-boneless variants
  /^chicken, broilers? or fryers?, (dark meat, )?(breast|thigh), (skinless, boneless, )?meat only, (raw|cooked, [a-z -]+)$/i,
  // ground beef 85/90/93% lean (raw + cooked patties/crumbles)
  /^beef, ground, (85|90|93)% lean meat \/\s?\d+% fat, (raw|patty, cooked, (pan-broiled|broiled)|crumbles, cooked, pan-browned)$/i,
  // eggs, whole (raw + cooked variants)
  /^egg, whole, raw, fresh$/i,
  /^egg, whole, cooked, (hard-boiled|scrambled|fried|poached|omelet)$/i,
  // rice: white long-grain regular (cooked + raw), brown long-grain
  /^rice, white, long-grain, regular, (raw|cooked|enriched|unenriched)/i,
  /^rice, brown, long-grain, (raw|cooked)$/i,
  // lentils
  /^lentils, (raw|mature seeds, cooked, boiled, (with|without) salt)$/i,
  // chickpeas & black beans
  /^chickpeas \(garbanzo beans, bengal gram\), mature seeds, (raw|cooked, boiled, (with|without) salt)$/i,
  /^beans, black, mature seeds, (raw|cooked, boiled, (with|without) salt)$/i,
  // oats
  /^oats$/i,
  /^cereals, oats, regular and quick, not fortified, dry$/i,
  // fruit
  /^bananas, raw$/i,
  /^apples, raw, with skin$/i,
  /^oranges, raw, all commercial varieties$/i,
  /^dates, (medjool|deglet noor)$/i,
  // vegetables
  /^broccoli, raw$/i,
  /^broccoli, cooked, boiled, drained, without salt$/i,
  /^broccoli, frozen, chopped, (unprepared|cooked, boiled, drained, without salt)$/i,
  /^spinach, raw$/i,
  /^spinach, cooked, boiled, drained, without salt$/i,
  /^spinach, frozen, chopped or leaf, (unprepared|cooked, boiled, drained, without salt)$/i,
  /^potatoes, boiled, cooked without skin, flesh, without salt$/i,
  /^potatoes, baked, flesh( and skin)?, without salt$/i,
  /^sweet potato, cooked, (baked in skin, flesh, without salt|boiled, without skin)$/i,
  /^onions, raw$/i,
  /^tomatoes, red, ripe, raw, year round average$/i,
  // pantry
  /^oil, olive, salad or cooking$/i,
  /^peanut butter, smooth style, (with|without) salt$/i,
  /^nuts, almonds$/i,
  /^fish, tuna, light, canned in water, (drained solids|without salt, drained solids)$/i,
  /^fish, sardine, atlantic, canned in oil, drained solids with bone$/i,
  /^bread, whole-wheat, commercially prepared$/i,
  /^pasta, cooked, enriched, with(out)? added salt$/i,
  /^pasta, whole-wheat, cooked$/i,
  /^honey$/i,
]

const isStaple = (name) => STAPLE_PATTERNS.some((re) => re.test(name))

// ---------------------------------------------------------------------------
// build
// ---------------------------------------------------------------------------

function main() {
  ensureZip()
  console.log('Extracting...')
  extractZip()

  // --- nutrient.csv: map nutrient row -> macro key, via BOTH id and nutrient_nbr
  const nut = readCsv('nutrient.csv')
  const idToKey = new Map() // nutrient.id -> key
  const nbrToKey = new Map() // nutrient.nutrient_nbr -> key
  for (const r of nut.rows) {
    const nbr = parseFloat(r[nut.idx.nutrient_nbr])
    const key = NUTRIENT_NBR[nbr]
    if (!key) continue
    idToKey.set(String(parseFloat(r[nut.idx.id])), key)
    nbrToKey.set(String(nbr), key)
  }
  if (idToKey.size < 5) throw new Error('nutrient.csv: did not find all 5 target nutrients')

  // --- food.csv: all sr_legacy_food rows
  // Strip the boilerplate "(Includes foods for USDA's Food Distribution Program)" suffix
  // that ~1,000 descriptions carry — pure noise in a food-search UI.
  const FDP_SUFFIX = /\s*\(includes foods for usda's food distribution program\)\s*$/i
  const food = readCsv('food.csv')
  const foods = new Map() // fdc_id -> { id, name, catId }
  for (const r of food.rows) {
    if (r[food.idx.data_type] !== 'sr_legacy_food') continue
    const id = String(parseInt(r[food.idx.fdc_id], 10))
    const name = r[food.idx.description].trim().replace(FDP_SUFFIX, '')
    foods.set(id, { id, name, catId: r[food.idx.food_category_id] })
  }
  console.log(`sr_legacy_food rows: ${foods.size}`)

  // --- food_category.csv
  const cats = new Map()
  const catCsv = readCsv('food_category.csv')
  for (const r of catCsv.rows) cats.set(r[catCsv.idx.id], r[catCsv.idx.description])

  // --- food_nutrient.csv: decide whether nutrient_id references nutrient.id or nutrient_nbr
  const fn = readCsv('food_nutrient.csv')
  let idHits = 0
  let nbrHits = 0
  for (let i = 0; i < Math.min(fn.rows.length, 5000); i++) {
    const nid = String(parseFloat(fn.rows[i][fn.idx.nutrient_id]))
    if (idToKey.has(nid)) idHits++
    if (nbrToKey.has(nid)) nbrHits++
  }
  const lookup = idHits >= nbrHits ? idToKey : nbrToKey
  console.log(
    `food_nutrient.nutrient_id references nutrient.${idHits >= nbrHits ? 'id' : 'nutrient_nbr'} ` +
      `(sample hits: id=${idHits}, nbr=${nbrHits})`
  )

  const macros = new Map() // fdc_id -> partial MacroSet
  for (const r of fn.rows) {
    const fdcId = String(parseInt(r[fn.idx.fdc_id], 10))
    if (!foods.has(fdcId)) continue
    const key = lookup.get(String(parseFloat(r[fn.idx.nutrient_id])))
    if (!key) continue
    const amount = parseFloat(r[fn.idx.amount])
    if (!Number.isFinite(amount)) continue
    let m = macros.get(fdcId)
    if (!m) macros.set(fdcId, (m = {}))
    m[key] = amount
  }

  // --- portions: measure_unit.csv + food_portion.csv
  const units = new Map()
  const mu = readCsv('measure_unit.csv')
  for (const r of mu.rows) units.set(r[mu.idx.id], r[mu.idx.name])

  const portions = new Map() // fdc_id -> DbPortion[]
  const fp = readCsv('food_portion.csv')
  const fpRows = fp.rows
    .map((r) => ({
      fdcId: String(parseInt(r[fp.idx.fdc_id], 10)),
      seq: parseFloat(r[fp.idx.seq_num]) || 0,
      amount: parseFloat(r[fp.idx.amount]),
      unit: units.get(r[fp.idx.measure_unit_id]) || '',
      pdesc: (r[fp.idx.portion_description] || '').trim(),
      modifier: (r[fp.idx.modifier] || '').trim(),
      grams: parseFloat(r[fp.idx.gram_weight]),
    }))
    .sort((a, b) => a.seq - b.seq)
  const JUNK = /quantity not specified|not specified|guideline amount/i
  for (const p of fpRows) {
    if (!foods.has(p.fdcId)) continue
    if (!Number.isFinite(p.grams) || p.grams <= 0) continue
    const unitText = p.unit && !/^undetermined$/i.test(p.unit) ? p.unit : ''
    const label = [unitText, p.pdesc, p.modifier].filter(Boolean).join(', ')
    if (!label || JUNK.test(label)) continue
    const amountStr = Number.isFinite(p.amount) && p.amount > 0 ? `${+p.amount.toFixed(3)} ` : ''
    const grams = +p.grams.toFixed(1)
    const desc = `${amountStr}${label} (${grams} g)`
    let list = portions.get(p.fdcId)
    if (!list) portions.set(p.fdcId, (list = []))
    if (list.length < 3) list.push({ desc, grams })
  }

  // --- assemble: all SR Legacy foods with kcal data; missing macros -> 0
  const round1 = (v) => Math.round(v * 10) / 10
  const out = []
  const stapleNames = []
  for (const f of foods.values()) {
    const m = macros.get(f.id)
    if (!m || !Number.isFinite(m.kcal)) continue
    const entry = {
      id: f.id,
      name: f.name,
    }
    const cat = cats.get(f.catId)
    if (cat) entry.cat = cat
    if (isStaple(f.name)) {
      entry.staple = true
      stapleNames.push(f.name)
    }
    entry.per100g = {
      kcal: Math.round(m.kcal),
      protein: round1(m.protein ?? 0),
      fat: round1(m.fat ?? 0),
      carbs: round1(m.carbs ?? 0),
      fiber: round1(m.fiber ?? 0),
    }
    const ps = portions.get(f.id)
    if (ps && ps.length) entry.portions = ps
    out.push(entry)
  }
  out.sort((a, b) => a.name.localeCompare(b.name))

  // --- verify pass
  for (const e of out) {
    if (!e.name || typeof e.name !== 'string') throw new Error(`empty name for id ${e.id}`)
    for (const k of ['kcal', 'protein', 'fat', 'carbs', 'fiber']) {
      const v = e.per100g[k]
      if (!Number.isFinite(v) || v < 0) throw new Error(`bad ${k}=${v} for ${e.name} (${e.id})`)
    }
    if (e.portions) {
      for (const p of e.portions) {
        if (!p.desc || !Number.isFinite(p.grams) || p.grams <= 0)
          throw new Error(`bad portion for ${e.name} (${e.id})`)
      }
    }
  }

  fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true })
  const json = JSON.stringify(out)
  fs.writeFileSync(OUT_FILE, json)

  stapleNames.sort()
  console.log(`\nStaples matched (${stapleNames.length}):`)
  for (const n of stapleNames) console.log(`  ${n}`)
  console.log(`\nWrote ${OUT_FILE}`)
  console.log(`Foods: ${out.length}`)
  console.log(`Size: ${(Buffer.byteLength(json) / 1024 / 1024).toFixed(2)} MB`)
}

main()
