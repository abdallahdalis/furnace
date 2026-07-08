# Furnace

A local-first, adaptive nutrition and training tracker built for one person and daily
use. Furnace measures what your body actually burns from your own logs — the approach
popularized by MacroFactor, implemented from scratch — and adjusts your calorie and
macro targets weekly. Everything runs in the browser and stays on your device.

**Features**

- Adaptive energy engine: expenditure (TDEE) estimated from your weigh-ins and food
  logs, not a static formula
- Trend weight: exponentially smoothed scale weight that ignores daily water noise
- Weekly check-ins that move your calorie target with a written rationale
- Food logging from a bundled USDA database, Open Food Facts barcode scans, custom
  foods, recipes, and quick-add
- Workout tracking with a seeded program, per-set logging, and progression targets
- True-black OLED interface, all-grayscale, built for one-handed use in a kitchen or gym
- PWA: installable on iPhone, works fully offline, no backend, no account

## Quickstart (Mac)

```sh
npm install
npm run food-db   # builds the bundled USDA food subset — needs internet, one time
npm run icons     # generates the PWA icons (no dependencies, pure Node)
npm run dev       # → http://localhost:5173
```

`npm test` runs the algorithm unit tests. `npm run build` type-checks and produces a
static build in `dist/`.

## Installing on iPhone

Three honest options, in order of recommendation:

### A. Deploy the static build to any HTTPS host (recommended)

The app is a static `dist/` folder — any HTTPS static host works. GitHub Pages
example:

```sh
FURNACE_BASE=/your-repo-name/ npm run build   # base path must match the repo name
# publish dist/ to GitHub Pages (e.g. push to a gh-pages branch or use an action)
```

Then on the iPhone: open the URL in Safari → Share → **Add to Home Screen**. You get
the full experience: offline caching via the service worker and camera barcode
scanning (both require a secure context, which HTTPS provides).

Note on privacy: the app *code* being publicly hosted does **not** expose any personal
data. All of your logs live in the phone's IndexedDB — nothing is ever uploaded.

### B. Local network with HTTPS via mkcert

Full PWA features without any hosting:

```sh
brew install mkcert
mkcert -install
mkcert <your-mac-lan-ip>       # e.g. mkcert 192.168.1.20
```

Trust the mkcert root CA on the iPhone (AirDrop the `rootCA.pem` from
`mkcert -CAROOT`, install the profile, then enable it under Settings → General →
About → Certificate Trust Settings). Serve `dist/` (or the Vite dev/preview server)
with those certs over your LAN and add to Home Screen as above.

### C. Plain HTTP over LAN (quick, degraded)

```sh
npm run build && npm run preview   # preview serves with --host
```

Open `http://<your-mac-ip>:4173` on the iPhone. This works for quick use, but Safari
requires a secure context for service workers and camera access, so there is **no
offline caching and no camera barcode scanning** over plain HTTP. Manual barcode
entry still works, as does everything else.

## The adaptive algorithm

This is the heart of the app. Everything below describes what
`src/lib/algorithm.ts` actually computes.

### 1. Trend weight

Daily scale weight is noise: water, sodium, glycogen, gut contents. Furnace smooths
weigh-ins with an exponentially weighted moving average (EWMA):

```
trend ← trend + α × (today's weigh-in − trend)
```

- **α (alpha)** defaults to 0.1 and is adjustable in Settings (0.05–0.30). Higher
  alpha means the trend follows the scale faster — and picks up more noise.
- **Gaps**: if you skip days between weigh-ins, the update uses an effective alpha of
  `1 − (1−α)^gap`, so the trend's responsiveness doesn't depend on how often you
  weigh in.
- **Outlier damping**: a single wild weigh-in can move the trend by at most
  max(3.5 lb, 2.5% of trend) before smoothing — one bad scale reading can't wreck
  the estimate.

### 2. Expenditure (TDEE) estimation

Energy balance over a trailing window:

```
TDEE = mean daily intake − (trend-weight change in lb × 3,500) / days in span
```

Worked example: you averaged 2,400 kcal/day for 14 days and trend weight dropped
1 lb. The lost pound represents ~3,500 kcal, or 250 kcal/day, so your expenditure was
about **2,400 + 250 ≈ 2,650 kcal/day** — regardless of what any formula predicts.

Details, exactly as implemented:

- The window starts at 14 days and expands to 28 as history accrues (both
  configurable).
- The weight change is anchored on **trend** points, not raw weigh-ins.
- The 3,500 kcal/lb constant is an editable approximation, not physiology.

### 3. Weekly check-in

Once a week (checked at every app launch; a new check-in is created when the last one
is 7+ days old), the target is recomputed:

```
target = TDEE + (goal rate in lb/week × 3,500) / 7
```

A goal of −1 lb/week is a 500 kcal/day deficit: with a 2,650 TDEE the target becomes
2,150 kcal. Macros are then filled in priority order: protein first (fixed grams or
grams per lb of trend weight), fat at its floor (g/lb, roughly the hormonal minimum),
and carbs take every remaining calorie. Each check-in stores a human-readable
rationale explaining the numbers.

### 4. Cold start

With no data, TDEE falls back to a **Mifflin-St Jeor** BMR × activity factor prior.
As logging accrues, the empirical estimate is blended in with weight
`min(logged days / 24, weigh-in span / 24, weigh-ins / 16)` — so the estimate
becomes fully data-driven after about **4 weeks of consistent logging**, and the
activity factor stops mattering entirely. The third term keeps two weigh-ins a
month apart from earning full trust: with sparse weigh-ins, EWMA smoothing
understates the true weight change. Estimate confidence (low / medium / high) is
shown from this same blend weight. Mean intake is computed over the same days the
weigh-in span covers, so both sides of the energy-balance equation always describe
the same period.

### 5. Guardrails

- A day only counts as "logged" for the energy math if it totals **≥ 800 kcal** — a
  lone logged snack would otherwise read as a huge phantom deficit.
- The empirical estimate is not used at all until there are **≥ 8 logged days** and
  the weigh-in span covers **≥ 10 days**; it is also clamped to a sane 800–6,000
  range.
- A weekly check-in never moves the target by more than **±200 kcal** — one weird
  week can't whipsaw your plan. (Deliberately changing your goal in Settings skips
  this clamp and applies immediately.)
- The target never goes below max(1,200 kcal, 85% of BMR), and never above
  TDEE + 1,000.

## Food data and honest limits

- **Bundled USDA subset** (`npm run food-db`): a curated slice of USDA FoodData
  Central SR Legacy — whole foods and generic staples. This coverage is strong: raw
  and cooked meats, grains, legumes, produce, dairy, eggs.
- **Open Food Facts** for barcodes: packaged foods, queried live when you scan (the
  app's only network call — it sends nothing but the barcode). Coverage varies by
  region and product; it requires internet.
- **No licensed restaurant or branded-food database.** Those datasets aren't freely
  redistributable. That's why custom foods, recipes, and quick-add (log calories and
  macros directly) are first-class citizens rather than afterthoughts.

## Export / import

Settings → Data → **Export backup** produces a single JSON file with everything:
settings, weigh-ins, food logs, custom foods, recipes, favorites, check-ins,
workouts, and program. Move it between iPhone and Mac with AirDrop or the Files app.
**Import** validates the file, previews the record counts, and then **fully
replaces** all data on the device — it is a restore, not a merge.

## V2 upgrade path (documented, not built)

The deliberate seam for growing out of local-first:

- **Optional local backend**: a small FastAPI or Express + SQLite service importing
  the *full* USDA FoodData Central dump (the bundled subset trades completeness for
  size), plus true multi-device sync over LAN.
- **The seam**: `src/lib/db.ts` is the single IO layer — every feature reads and
  writes through its helpers. Swapping its internals for HTTP calls touches nothing
  in `src/features/`.
- **Migration format**: the export/import JSON bundle doubles as the migration
  format — a V2 backend can ingest a backup file as its initial state.

## License and attribution

- Food data: **USDA FoodData Central** — public domain.
- Barcode lookups: **Open Food Facts** — data under the Open Database License
  (ODbL), queried live per scan and not redistributed with this app.
- Furnace is a personal, original project. The adaptive-target approach is inspired
  by MacroFactor; this project is not affiliated with or endorsed by it.
