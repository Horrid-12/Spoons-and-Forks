# Nutrition resolution pipeline report

## 1. Audit (before changes)

- Text logging called `parseFoodWithAI` once per comma-split item and immediately accepted Groq/Gemini macros as the final entry. No source retrieval, serving weight, basis, provenance, validation or cache existed for text foods.
- Barcode flow (`BarcodeScanner` -> Open Food Facts barcode lookup -> `ProductConfirm`) already had basis-aware scaling and local `cached_products`; left intact.
- `src/lib/openfoodfacts.ts` name search used `/api/v2/search`, which now returns HTTP 503 for unauthenticated callers or ignores `search_terms`; replaced with the public Search-a-licious endpoint (`search.openfoodfacts.org/search`).
- Legacy AI path is preserved (`parseFoodWithAI`, `splitMealItems`, provider failover, settings); text logging now resolves through the new pipeline.

## 2. Architecture

`src/lib/nutrition/`:

| File | Responsibility |
|---|---|
| `identify.ts` | Deterministic entity/item split, quantity/unit parsing, variants, preparation, country, category, mixed-component splitting. Generic vocabulary only; no brand/restaurant names or fixture values. |
| `providers/usda.ts` | USDA FoodData Central live lookup. Branded/Survey/Foundation/SR groups, per-100 g nutrient mapping, food measures/serving weights, country, published date, 429/5xx retry, `DEMO_KEY` fallback. |
| `providers/openfoodfacts.ts` | OFF name search with relevance filtering, pack weight/country/serving mapping, ODbL note. |
| `providers/geminiResearch.ts` | Google-Search-grounded research; rejects ungrounded/uncited sources; source type derived from URL host; citations checked against `groundingMetadata`; marked `aiAssisted` and never `verified`. |
| `providers/webResearch.ts` | Discovers official brand/restaurant sites via Bing RSS and optional AI URL hint, crawls same-site menu/nutrition links, fetches HTML/PDF through the Rust `web_fetch` command (SSRF guards, size/time limits, PDF text extraction), parses serving tables deterministically, and uses the existing Groq/Gemini provider (`generateAiText`) as a value-checked extraction fallback. |
| `providers/aiEstimate.ts` | Wraps existing AI parser as last-resort estimate; always `estimated` and requires confirmation. |
| `rank.ts` | Deterministic source-type, exactness, entity, variant, country, recency, serving, inference and validation penalties; confidence classes `verified` / `strong` / `estimated` / `ambiguous`; close competing matches become ambiguous; AI/recipe never verified. |
| `normalize.ts` | Basis-aware scaling; never converts ml<->g without a source-published density/measure; uses source piece/pack weights; refuses missing weights; rescaling for confirmation UI. |
| `validate.ts` | Negative values, missing fields, Atwater energy consistency, implausible density, per-serving vs per-100 g cross-checks. |
| `cache.ts` | Normalized entity/item/variant/country/quantity-unit/category key (version-prefixed `v2`); TTLs by source type; memory cache; SQLite adapter in `db.ts` (`nutrition_cache`). AI entries are cached as estimated and returned unchanged. |
| `resolve.ts` | Cache -> mixed-component recursion -> provider fan-out with per-provider timeout/abort -> ranking -> conversion fallback to next usable candidate -> AI last resort -> evidence/alternatives/cache. |
| `entry.ts` | Converts a resolution to `FoodEntry` with provenance JSON (source, URL, type, dates, matched food, serving+basis, per-basis and final values, method, confidence, components). |

## 3. Persistence, UI and settings

- `entries` SQLite migration adds `confidence`, `source_name`, `source_url`, `resolution_method`, `evidence_json`; row read/write, import/export and Supabase push/pull updated with legacy-column fallback. Existing barcode columns untouched.
- `nutrition_cache` SQLite table wired as `ResolutionCache` for all categories, including mixed meals and AI results.
- `NutritionConfirm` modal shows matched food, portion/quantity editor, calories/macros, confidence badge, source attribution link, publication/retrieval dates, per-basis notes, warnings, alternative matches, re-lookup field, AI estimate button and manual-entry fallback.
- `LogInput` auto-logs only `requiresConfirmation === false` results (verified/strong); queues confirmation for ambiguous/estimated/unresolved or conversion issues. Barcode scanner button and flow unchanged.
- `TodaysLog` shows a confidence badge whose title contains source/matched-food/serving metadata.
- Settings adds optional free USDA FDC key (blank uses `DEMO_KEY`), persisted locally and in synced settings.

## 4. Policy compliance

- No hardcoded restaurant/fixture logic in production code.
- No paid services; live sources are free USDA FDC, OFF, official brand/restaurant websites, and optional user-key Gemini grounded research. Existing Groq/Gemini chat keys are reused for optional URL hints and checked extraction fallback.
- Official-source crawling is same-domain only, blocks private/localhost URLs, limits document size/time and refuses candidate values not present in the fetched source text.
- Original source basis preserved; undefined macros stay undefined until final aggregation; no invented densities or piece weights.
- AI estimates are never verified/strong; grounded AI research is capped at strong (never verified) with method `ai-assisted-research`.
- Licensing: USDA FDC public domain; OFF data ODbL with attribution/URL; Gemini use subject to user's Google API terms. No ICMR-NIN/IFCT dataset was downloaded or bundled; NIN domains are not treated as government-db and license terms were not reviewed/integrated.

## 5. Measured verification

Commands run on 2026-12-17 (Windows, Node v26.12.1):

- `npx tsc --noEmit`: pass
- `npm run build`: pass (Vite production build)
- `npm run test:barcode`: 26 checks passed
- `npm run test:nutrition`: 33 checks passed (identification, normalization, refusal cases, validation, ranking, confidence, cache/AI policy, citation verification, mocked USDA/OFF/Gemini response mapping, provenance serialization)
- `npm run test:webresearch`: 3 checks passed (serving-table parser, generic official-host matching, end-to-end official crawl mock producing a verified 619 kcal result)
- `npm run test:eval`: 22 recorded-fixture cases passed
- `cargo check` in `src-tauri`: pass; live ignored Rust test `parses_official_pdf` fetched and extracted the actual official nutrition PDF (contains `VEG CHEESE ROLL` and `618.54`)

### Offline evaluation (recorded fixtures, not live source claims)

| Metric | Result |
|---|---|
| Cases | 22 |
| Resolved | 21 / 22 (95.45%) |
| Exact item match (eligible cases) | 100% |
| False exact matches | 0 |
| Credible source rate (official/label/government-db/nutrition-db among resolved) | 80.95% (17/21; remaining are 2 recipe estimates, 1 third-party menu fixture, 1 AI estimate) |
| Serving-size accuracy | 100% |
| Calorie MAE | 0.048 kcal |
| Generic-dish baseline calorie MAE | 132.71 kcal |
| Macro MAE | 0 g |
| Requires-correction/confirmation rate | 27.27% (6/22) |
| Confidence classification accuracy | 100% |
| Confirmation policy accuracy | 100% |
| Simulated provider failure rate | 5.26% (2/38 calls; deliberate failure cases) |
| Mock latency | avg 1.6 ms, p95 8.2 ms |

Regression fixture `Rolls Mania Veg Cheese Roll`: 619 kcal from the exact official-style fixture match, `verified`, no confirmation; generic fixture baseline 200 kcal. This is a fixture result, not a live accuracy claim.

### Live network evaluation (measured this run)

Command: `npm run eval:nutrition:live` (5 cases, no cache, 15 s timeout, personal `USDA_API_KEY` supplied via `.env`, never bundled).

- Open Food Facts search probe: HTTP 200, 1 hit.
- Latest run: resolved 5/5, 4 verified/strong, calorie MAE vs reference values 33.0 kcal; USDA returned 3/5 successes (2 intermittent HTTP 400 failures fell back to OFF).
- Prior personal-key run: USDA 5/5 succeeded, resolved 5/5, 4 verified/strong, calorie MAE 33.6 kcal.
- Gemini grounded research: no Gemini API key in environment for the eval script; skipped live. The app's live Gemini key currently hits HTTP 429 for Google-Search-grounded requests, which is why the direct official-site provider was added. Mocked grounded/ungrounded behavior covered by tests.
- OFF + USDA results across runs:
  - Banana: 122 kcal vs reference 105, verified (USDA `Banana, raw`, 126 g serving)
  - 2 boiled eggs: 143–147 kcal vs reference 155, verified (USDA egg piece or OFF peeled egg)
  - Paneer 150 g: 449–450 kcal vs reference 449, verified
  - 1 cup cooked white rice: 340 kcal vs reference 205, ambiguous, confirmation required (competing matches)
  - Amul Butter 100 g: 724 kcal vs reference 720, verified (OFF label)
- Official-site path verified for `Rolls Mania Veg Cheese Roll`: live Bing RSS/site crawl found the official menu page and nutrition PDF; deterministic parser returns `VEG CHEESE ROLL`, 255 g serving, 618.54 kcal, 17.84 g protein, 60.67 g carbs, 34.13 g fat, `verified`, no confirmation, source URL `https://www.rollsmania.com/assets/RM%20Nutritional%20Value%20A4.pdf`. Rust live test confirmed actual PDF download and text extraction; crawl+parse test used the extracted PDF text with live site HTML (not a full automated GUI test).
- Live latencies: ~0.6–2.4 s per query in the script.

## 6. Known limitations

- USDA FDC can still rate-limit `DEMO_KEY` or intermittently return HTTP 400/429; configure a free personal key in Settings. App runtime does not read `.env`'s `USDA_API_KEY` automatically.
- OFF search availability may vary and OFF nutrition is community-contributed; labels can differ by brand/serving. Confirmation handles close competing products.
- Gemini grounded research requires web-search quota; if Google grounding returns 429, direct official-site research and other providers still run.
- Instant/homemade composite meals rely on recipe/AI estimates marked estimated and confirmed by the user.
- Supabase remote schema migration applied via `supabase/migrations/20261217000000_entries_provenance.sql`; `barcode` plus provenance columns verified present through REST. Legacy fallback remains for older self-hosted schemas.
- SQLite cache/migration paths are compiled and exercised indirectly; no automated Tauri SQLite runtime test.
