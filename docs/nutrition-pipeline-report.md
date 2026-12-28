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
| `providers/usda.ts` | USDA FoodData Central lookup. Signed-in users use the authenticated Supabase Edge Function proxy; signed-out users skip USDA and keep fallback providers; there is no personal client key or direct USDA call. Branded/Survey/Foundation/SR groups, per-100 g nutrient mapping, food measures/serving weights, country, published date. No runtime `DEMO_KEY`. See `docs/usda-shared-access.md`. |
| `providers/openfoodfacts.ts` | OFF name search with relevance filtering, pack weight/country/serving mapping, ODbL note. |
| `providers/geminiResearch.ts` | Google-Search-grounded research; rejects ungrounded/uncited sources; source type derived from URL host; citations checked against `groundingMetadata`; marked `aiAssisted` and never `verified`. |
| `providers/webResearch.ts` | Discovers official brand/restaurant sites via DuckDuckGo Instant Answer entity metadata (`official_website`/official result), Bing RSS fallback (nutrition, calories/facts, product/ingredients, nutrition-PDF, menu-PDF and official-site queries) and optional AI URL hint; prefers exact product/nutrition links over variants and generic pages; crawls same-site menu/nutrition/product links up to depth 2 with per-fetch timeouts and a 12 s lookup budget; fetches HTML/PDF through the Rust `web_fetch` command (SSRF guards, size/time limits, PDF text extraction); parses serving tables and two-column per-100g/per-serving label tables deterministically; and uses the existing Groq/Gemini provider (`generateAiText`) only as a time-bounded, value-checked extraction fallback when no deterministic table matched. |
| `providers/aiEstimate.ts` | Wraps existing AI parser as last-resort estimate; asks the model for totals for the stated quantity, stores per-unit values so the resolver scales once, always `estimated` and requires confirmation. |
| `rank.ts` | Deterministic source-type, exactness, entity, variant, country, recency, serving, inference and validation penalties; confidence classes `verified` / `strong` / `estimated` / `ambiguous`; close competing matches become ambiguous; AI/recipe never verified. |
| `normalize.ts` | Basis-aware scaling; never converts ml<->g without a source-published density/measure; uses source piece/pack weights; refuses missing weights; rescaling for confirmation UI. |
| `validate.ts` | Negative values, missing fields, Atwater energy consistency, implausible density, per-serving vs per-100 g cross-checks. |
| `cache.ts` | Normalized entity/item/variant/country/quantity-unit/category key (version-prefixed `v12`); TTLs by source type; memory cache; SQLite adapter in `db.ts` (`nutrition_cache`). AI entries are cached as estimated and returned unchanged; results personalized by a food profile bypass the shared cache. |
| `resolve.ts` | Personal food preference matching and restriction conflicts -> cache -> mixed-component recursion -> provider fan-out with per-provider timeout/abort -> ranking -> conversion fallback to next usable candidate -> AI last resort -> evidence/alternatives/cache. |
| `entry.ts` | Converts a resolution to `FoodEntry` with provenance JSON (source, URL, type, dates, matched food, serving+basis, per-basis and final values, method, confidence, components). |

## 3. Persistence, UI and settings

- `entries` SQLite migration adds `confidence`, `source_name`, `source_url`, `resolution_method`, `evidence_json`; row read/write, import/export and Supabase push/pull updated with legacy-column fallback. Existing barcode columns untouched.
- `nutrition_cache` SQLite table wired as `ResolutionCache` for all categories, including mixed meals and AI results.
- `NutritionConfirm` modal shows matched food, portion/quantity editor, calories/macros, confidence badge, source attribution link, publication/retrieval dates, per-basis notes, warnings, alternative matches, re-lookup field, AI estimate button and manual-entry fallback.
- `LogInput` auto-logs only `requiresConfirmation === false` results (verified/strong); queues confirmation for ambiguous/estimated/unresolved or conversion issues. Barcode scanner button and flow unchanged.
- `TodaysLog` shows a confidence badge whose title contains source/matched-food/serving metadata.
- Settings no longer exposes a personal USDA key input; signed-in users get built-in USDA access through the shared Supabase Edge Function proxy (60 uncached lookups/hour per user, 180-day shared cache, global upstream 429 breaker). Legacy local `usdaApiKey` rows are deleted on startup and stripped from Supabase settings sync.
- Settings exposes Dietary preferences (`src/components/DietaryPreferences.tsx`, `src/lib/preferences.ts`): diet type, allergies/intolerances/avoided ingredients/restrictions, cooking/spice/sweetness/milk/portion preferences, and per-food definitions (aliases, preparation, ingredients, serving default). Saved definitions resolve as source `personal` (`personal-preference`); hard restriction conflicts require confirmation; repeated corrections can offer to save a usual preparation; profiles are stored per owner in SQLite `food_profiles` and synced via `foodProfile`.
- `NutritionConfirm` includes a meal-type selector, so resolved foods can be logged to a different meal than the input selector.
- Settings includes `Coastal`, `Coffeehouse`, and `Cheese Board` theme presets alongside editable Light/Dark palettes; `themePreset` stays local and is excluded from Supabase sync.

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

Command: `npm run eval:nutrition:live` (5 cases, no cache, 15 s timeout; run before the shared-proxy migration, when a personal `USDA_API_KEY` was supplied via `.env` and never bundled. The current script skips USDA outside a signed-in app and no longer reads `USDA_API_KEY`).

- Open Food Facts search probe: HTTP 200, 1 hit.
- Latest run: resolved 5/5, 4 verified/strong, calorie MAE vs reference values 33.0 kcal; USDA returned 3/5 successes (2 intermittent HTTP 400 failures fell back to OFF).
- Prior personal-key run: USDA 5/5 succeeded, resolved 5/5, 4 verified/strong, calorie MAE 33.6 kcal.
- Gemini grounded research: not part of the default resolution pipeline (removed from `defaultProviders`); Gemini keys are only used for AI estimates/failover. The provider module remains unit-tested but is not invoked. Mocked grounded/ungrounded behavior covered by tests.
- OFF + USDA results across runs:
  - Banana: 122 kcal vs reference 105, verified (USDA `Banana, raw`, 126 g serving)
  - 2 boiled eggs: 143–147 kcal vs reference 155, verified (USDA egg piece or OFF peeled egg)
  - Paneer 150 g: 449–450 kcal vs reference 449, verified
  - 1 cup cooked white rice: 340 kcal vs reference 205, ambiguous, confirmation required (competing matches)
  - Amul Butter 100 g: 724 kcal vs reference 720, verified (OFF label)
- Official-site path verified for `Rolls Mania Veg Cheese Roll`: live Bing RSS/site crawl found the official menu page and nutrition PDF; deterministic parser returns `VEG CHEESE ROLL`, 255 g serving, 618.54 kcal, 17.84 g protein, 60.67 g carbs, 34.13 g fat, `verified`, no confirmation, source URL `https://www.rollsmania.com/assets/RM%20Nutritional%20Value%20A4.pdf`. Rust live test confirmed actual PDF download and text extraction; crawl+parse test used the extracted PDF text with live site HTML (not a full automated GUI test).
- Live latencies: ~0.6–2.4 s per query in the script.

## 6. Known limitations

- USDA FDC can return HTTP 400/429 or be globally unavailable (confirmed outage on 2026-12-20); signed-in users use the shared proxy with 60 uncached lookups/hour and a global 429 breaker. There is no personal client USDA key or `DEMO_KEY`; signed-out users skip USDA. App runtime does not read `.env`'s `USDA_API_KEY` automatically; it is the Edge Function secret and the live-eval script no longer uses a USDA key. When USDA fails, Open Food Facts/official/AI fallbacks still run; OFF brand queries also search the flavor term (e.g. `Amul vanilla`) so products like Amul Vanilla Ice Cream can surface. Legacy local `usdaApiKey` rows are deleted on startup, and cached resolutions no longer replay transient provider-unavailable warnings; cache key version is `v12`.
- Shared USDA proxy migration and Edge Function were deployed to production on 2026-12-20 (unauthenticated/anon probes `401`); an authenticated end-to-end proxy lookup is not yet measured because USDA itself was down. Shared proxy handler behavior is tested with in-memory fakes. See `docs/usda-shared-access.md`.
- Groq default model is `openai/gpt-oss-120b`. Local AI provider/model choices win over remote settings merges, so a user-selected model persists across reloads and syncs.
- OFF search availability may vary and OFF nutrition is community-contributed; labels can differ by brand/serving. Confirmation handles close competing products.
- Gemini research is not part of the default resolution pipeline (no `gemini-research` provider calls or warnings). Gemini keys are only used for AI estimates/failover. If Google grounding returns 429, it no longer affects resolution.
- Plain unbranded generic foods (e.g. `apple`, `banana`, `milk`) never surface branded Open Food Facts products; packaged-product matches are only allowed when the query names that brand (e.g. `Oreo`, `Amul Butter`, `Lay's`). The filter is structural, not a list of foods: Open Food Facts and ranking drop unrelated branded candidates when the identification has no brand/restaurant entity and is not packaged. Plain `roti`/`chapati`/`phulka`/`chutney` without a brand or packaging cue are also treated as homemade staples, so packaged Open Food Facts products are skipped; branded inputs still use normal providers. If ranked sources exist but none can convert to the requested unit (e.g. `1 TBSP` against per-100g-only entries without a density), the resolver falls back to an AI estimate instead of a dead end. AI estimates respect explicit quantities without double-scaling (5 chapati ≈ 550-600 kcal, not 2750), with Indian home-cooked reference portions in the prompt.
- Instant/homemade composite meals rely on recipe/AI estimates marked estimated and confirmed by the user.
- Supabase remote schema migration applied via `supabase/migrations/20261217000000_entries_provenance.sql`; `barcode` plus provenance columns verified present through REST. Legacy fallback remains for older self-hosted schemas.
- SQLite cache/migration paths are compiled and exercised indirectly; no automated Tauri SQLite runtime test.

## 7. Shared USDA proxy verification (2026-12-20)

- `npm run test:preferences`: personal definition resolution, explicit overrides, restriction/allergy conflicts, missing-quantity warnings, most-specific matching, usual-preparation suggestions, owner isolation/recency merge, and sync payload checks.
- `npm run test:usda`: 19 checks passed (Edge Function auth/validation, cache hit/miss and negative cache, concurrent dedupe, 60/hour per-user limit, global 429 breaker, upstream failures, fixed endpoint/normalization, credential-leakage checks, proxy-only client flow/fallback, settings-sync stripping, GPT-OSS 120B default and local model precedence).
- `npm run test:nutrition`: 41 checks passed. `npm run test:webresearch`: 11 checks passed (including DuckDuckGo official-site discovery, Tauri binary-JSON direct-fetch fallback, trusted non-matching official domains, exact product preference over no-added-sugar variants, broader official-site search queries, direct product-page preference, product-link crawl priority, official-site fallback, two-column per-100g label parsing, Naturals Mango Ice Cream official page resolution). `npm run test:eval`: 22 fixture cases passed. `npm run test:barcode`: 26 checks passed.
- Live probe 2026-12-22: `5 Roti` and `5 Chapati` resolve as homemade via AI estimate to 550 kcal for 5 (~110 kcal each) with no Open Food Facts candidates; `2 rotis` resolves to 220 kcal. AI estimate no longer multiplies an explicit quantity twice. `1 TBSP Peanut Chutney` now resolves to an estimated value instead of a no-convertible-source dead end. `Apple` no longer shows branded Open Food Facts products; it falls back to generic USDA/AI data unless the query names a brand.
- Live probe 2026-12-20: `naturals Mango Ice Cream` resolved in ~0.8 s to verified `222 kcal, 6 g protein, 22 g carbs, 9 g fat per 100 g` from `https://naturalicecreams.in/product/mango-ice-cream/` with no warnings; Open Food Facts' generic `Natural mango chunks` is listed only as an alternative. DuckDuckGo's Instant Answer API returns `Content-Type: application/x-javascript`; Rust `web_fetch` now treats JavaScript/ECMAScript content types as text (previously classified as binary, discarding the body), and web research also falls back to a direct CORS-enabled fetch when a runtime returns that response as binary. Rust `web_fetch` also raises the body cap from 250k to 2M chars because large official pages (e.g. naturalicecreams.in homepage 854k chars, product nutrition table at ~553k chars) had their product links and nutrition tables truncated before the frontend parser saw them.
- `npx tsc --noEmit` and `npm run build`: pass. Edge Function `index.ts` bundles with esbuild (syntax/import check only).
- **Deployed 2026-12-20:** `20261217000000_entries_provenance.sql` and `20261220000000_usda_shared_proxy.sql` applied; `usda-search` version 1 deployed with `verify_jwt: true`; `USDA_API_KEY` secret set; live unauthenticated and anon-bearer probes both returned HTTP 401. Not measured: authenticated end-to-end proxy lookup from a user session.
