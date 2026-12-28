# Spoons and Forks — Architecture

> **Version:** `2.0.1` · **App ID:** `com.spoonsandforks.app` · **License:** MIT  
> Cross-platform (desktop + Android) offline-first food, calorie, and macro tracker built with **Tauri v2**, **React 18**, **TypeScript**, **SQLite**, and **Supabase**.

---

## Table of Contents

1. [High-Level System Architecture](#high-level-system-architecture)
2. [Tech Stack & Connections](#tech-stack--connections)
3. [Repository Layout](#repository-layout)
4. [Application Flows](#application-flows)
   - [Startup, Auth & Sync Lifecycle](#1-startup-auth--sync-lifecycle)
   - [Food Logging & Multi-Tier Nutrition Resolution](#2-food-logging--multi-tier-nutrition-resolution)
   - [Barcode Scanning & Product Lookup](#3-barcode-scanning--product-lookup)
   - [AI Provider Failover & Retry Logic](#4-ai-provider-failover--retry-logic)
   - [Local-First Persistence & Cloud Sync](#5-local-first-persistence--cloud-sync)
   - [Theming & Platform Adaptation](#6-theming--platform-adaptation)
   - [Auto-Update & Deep Linking](#7-auto-update--deep-linking)
5. [Data Model](#data-model)
6. [Tauri IPC & Plugin Bridge](#tauri-ipc--plugin-bridge)
7. [Environment Variables & External Endpoints](#environment-variables--external-endpoints)
8. [Security & Trust Boundaries](#security--trust-boundaries)
9. [Build & Testing](#build--testing)

---

## High-Level System Architecture

Spoons and Forks runs a **React + TypeScript SPA inside a Tauri v2 WebView**, backed by a **thin Rust host shell** for native plugins, safe remote fetching/PDF extraction, and platform integrations. All user data is written **locally first** to SQLite and synchronized asynchronously with **Supabase** when signed in.

- **Frontend WebView (React 18 + Vite + Tailwind CSS):** `App.tsx` orchestrates lifecycle, auth gating, sync, and theming across UI components, hooks (`useFoodLog`, `useSettings`), domain libraries (`src/lib/*`), the multi-tier nutrition pipeline (`src/lib/nutrition/*`), and the lazy-loaded on-device ZXing barcode decoder.
- **Tauri v2 Rust Shell (`src-tauri`):** Exposes `web_fetch` (used by official web research with SSRF guard and `pdf-extract`) and `web_ocr_image` (registered `ocrs`/`rten` ONNX OCR pipeline, currently unused by the UI), plus plugins (`sql`, `updater`, `deep-link`, `opener`, `m3`, `single-instance`) and the custom Android `google-auth` plugin (Credential Manager).
- **Local Storage:** SQLite database (`spoons-and-forks.db`) storing `entries`, `settings`, `food_profiles`, `cached_products`, and `nutrition_cache`; app cache dir reserved for `ocr-models/*.onnx`.
- **External Services:** Supabase Auth (PKCE, email/password, Google ID token), Supabase Postgres (`entries`, `user_settings`, and service-role-only `usda_*` proxy tables), the `usda-search` Edge Function proxy, USDA FoodData Central, Open Food Facts (Product v2 + Search-a-licious), official brand websites/PDFs (via Bing RSS + Rust `web_fetch`), Groq API, Google Gemini API (including Search Grounding), and GitHub Releases (desktop updater + Android APK).

---

## Tech Stack & Connections

### Frontend (WebView)

| Technology | Version | Role | How It Connects |
| --- | --- | --- | --- |
| **React** | `^18.3.1` | UI rendering & state orchestration | Entry at [main.tsx](src/main.tsx) -> [App.tsx](src/App.tsx). Coordinates modals, dashboard/statistics views, auth gate, and sync triggers. |
| **TypeScript** | `^5.5.3` | Static typing across app & tests | Compiles via `tsc` before `vite build`; defines core contracts in [types.ts](src/types.ts) and [nutrition/types.ts](src/lib/nutrition/types.ts). |
| **Vite** | `^5.3.3` | Dev server & production bundler | Serves `http://localhost:5173` for `tauri dev` and emits `dist/` for Tauri bundling (`vite.config.ts`). Ignores `src-tauri/**` during HMR. |
| **Tailwind CSS** | `^3.4.4` | Utility-first styling | Paired with PostCSS & Autoprefixer; consumes dynamic CSS custom properties (`--bg`, `--card`, `--primary`, `--accent`, etc.) produced by [theme.ts](src/lib/theme.ts) or `tauri-plugin-m3`. |
| **lucide-react** | `^0.395.0` | Iconography | Used across header, forms, modals, and scanner controls. |
| **clsx** / **tailwind-merge** / **cva** | `^2.1.1` / `^2.3.0` / `^0.7.0` | Conditional class composition | Utility helpers in `src/lib/utils.ts`. |
| **@zxing/browser** & **@zxing/library** | `^0.2.1` / `^0.23.0` | On-device 1D barcode decoding | Dynamically imported inside [barcodeDecode.ts](src/lib/barcodeDecode.ts) and lazy-loaded via `React.lazy` in [LogInput.tsx](src/components/LogInput.tsx) to keep initial bundle lean. Reads camera streams (`getUserMedia`) and rotated image canvases locally without uploading photos. |
| **@supabase/supabase-js** | `^2.108.0` | Auth & cloud Postgres client | Instantiated in [supabaseClient.ts](src/lib/supabaseClient.ts) with `flowType: 'pkce'`. Used by [AuthModal.tsx](src/components/AuthModal.tsx), [oauth.ts](src/lib/oauth.ts), [googleAuth.ts](src/lib/googleAuth.ts), and [db.ts](src/lib/db.ts). |

### Desktop & Mobile Shell (Tauri v2 / Rust)

| Technology / Crate | Version | Role | How It Connects |
| --- | --- | --- | --- |
| **Tauri** | `2.13` | Native WebView host, IPC & capabilities | Exposes commands `web_fetch` and `web_ocr_image` in [src-tauri/src/lib.rs](src-tauri/src/lib.rs); permissions scoped in `capabilities/default.json` and `capabilities/mobile.json`. |
| **tauri-plugin-sql** | `2` (`sqlite`) | Local SQLite bridge | Accessed from [db.ts](src/lib/db.ts) using `Database.load('sqlite:spoons-and-forks.db')`. |
| **tauri-plugin-m3** | `0.3.2` | Android Material You dynamic colors | Dynamically imported in [App.tsx](src/App.tsx) when `isAndroid() && settings.useSystemTheme` to apply palette colors and status/navigation bar colors. |
| **tauri-plugin-deep-link** | `2.6` | Custom URL scheme handling | Registers `spoonsandforks://` (configured in `tauri.conf.json`). Consumed by [oauth.ts](src/lib/oauth.ts) to capture OAuth callbacks (`spoonsandforks://auth-callback`). |
| **tauri-plugin-opener** | `2.7` | External browser launching | Called in [oauth.ts](src/lib/oauth.ts) to open Supabase Google OAuth URLs in the system browser. |
| **tauri-plugin-updater** | `2` | Desktop auto-updater | Checks `https://api.github.com/repos/Horrid-12/Spoons-and-Forks/releases/latest` verified with the embedded minisign public key (`tauri.conf.json`). Called in [App.tsx](src/App.tsx) and [SettingsModal.tsx](src/components/SettingsModal.tsx). |
| **tauri-plugin-single-instance** | `2` (`deep-link`) | Single desktop instance | Desktop-only (`cfg(any(macos, windows, linux))`); forwards deep links to the running instance. |
| **tauri-plugin-google-auth** | local path | Native Android Google Sign-In | Rust wrapper (`src-tauri/plugins/google-auth/`) -> Kotlin [GoogleAuthPlugin.kt](src-tauri/plugins/google-auth/android/src/main/java/com/spoonsandforks/googleauth/GoogleAuthPlugin.kt) using **Android Credential Manager**. Invoked from [googleAuth.ts](src/lib/googleAuth.ts) as `plugin:google-auth|sign_in`. |
| **reqwest** | `0.13` | Safe HTTP client in Rust | Powers `web_fetch` and `web_ocr_image` to bypass WebView CORS and enforce URL/IP/size/redirect guards. |
| **pdf-extract** | `0.12` | Server-side/host PDF text extraction | Runs on `spawn_blocking` inside `web_fetch` when fetching official restaurant/brand nutrition PDFs. |
| **ocrs** + **rten** + **image** | `0.14` / `0.28` / `0.25` | On-device ONNX OCR pipeline | Registered in `web_ocr_image` command; caches `text-detection.onnx` and `text-recognition.onnx` in the app cache dir. *Currently not invoked by frontend code.* |
| **serde** / **serde_json** | `1` | IPC JSON serialization | Serializes `RemoteDocument` and `OcrDocument` payloads across the Rust ↔ JS bridge. |

### External APIs & Cloud Backend

| Service | Protocol / Endpoint | Purpose |
| --- | --- | --- |
| **Supabase Auth & Postgres** | HTTPS REST + PKCE / ID Token | Authentication (email/password, Google OAuth, native Google ID token) and cloud sync for `entries` and `user_settings`. Also hosts service-role-only USDA proxy state tables. |
| **Supabase Edge Function (`usda-search`)** | `POST /functions/v1/usda-search` | Authenticated shared proxy to USDA FoodData Central (Deno + `npm:@supabase/supabase-js@2`). Holds the server-side `USDA_API_KEY`, caches results atomically (`180d` hit / `24h` empty), enforces per-user rate limits (`60/hr`), and trips a global upstream 429 circuit breaker (`300s` default, capped at `900s`). |
| **USDA FoodData Central** | `api.nal.usda.gov/fdc/v1/foods/search` | Government nutrition database (`government-db`). Client lookups go through the authenticated `usda-search` proxy; no direct client call or personal key. |
| **Open Food Facts** | `world.openfoodfacts.org/api/v2/product/{barcode}.json` & `search.openfoodfacts.org/search` | Packaged food barcode lookup & name search (`nutrition-db`, ODbL). |
| **Bing RSS Search + Brand Sites** | `www.bing.com/search?format=rss&q=...` + official HTML/PDF URLs | Discovers official brand/restaurant pages and extracts nutrition tables via Rust `web_fetch`. |
| **Groq API** | `api.groq.com/openai/v1/chat/completions` | Primary default AI provider (BYO key in Settings) for fallback estimation, AI-assisted extraction from official docs, and legacy meal splitting. |
| **Google Gemini API** | `generativelanguage.googleapis.com/v1/models` | Alternative AI provider (BYO key in Settings) and **web-grounded research provider** (`geminiResearch.ts`). |
| **GitHub Releases** | `api.github.com/repos/Horrid-12/Spoons-and-Forks/releases/latest` | Desktop signed update feed and Android APK download link. |

---

## Repository Layout

```text
Spoons and Forks/
├── src/
│   ├── main.tsx                     # React root mount
│   ├── App.tsx                      # App shell, auth gate, sync orchestration, theming, updater
│   ├── types.ts                     # FoodEntry, Settings, MacroTargets, MealType, AiProvider
│   ├── index.css                    # Global styles & coastal/M3 theme hooks
│   ├── hooks/
│   │   ├── useFoodLog.ts            # SQLite-backed CRUD + logical day filtering
│   │   └── useSettings.ts           # SQLite-backed settings state + Supabase push
│   ├── components/
│   │   ├── Header.tsx               # Navigation (Journal, Statistics, History, Settings) + update badge
│   │   ├── LogInput.tsx             # Free-text input, meal selector, barcode launcher, confirm flow
│   │   ├── MacroDashboard.tsx       # Daily calories & macro progress
│   │   ├── TodaysLog.tsx            # Today's entries with inline calorie/detail edit & delete
│   │   ├── StatsSummary.tsx         # Quick pantry/trend summary card
│   │   ├── StatisticsView.tsx       # Multi-day analytics view + charts.tsx
│   │   ├── HistoryModal.tsx         # Past logical days browser & editor
│   │   ├── SettingsModal.tsx        # Theme presets, palettes, dietary preferences, targets, API keys, sync, updater
│   │   ├── DietaryPreferences.tsx   # Personal diet/restriction profile & per-food definitions editor
│   │   ├── AuthModal.tsx            # Email/password + Google sign-in (native Android & browser PKCE)
│   │   ├── BarcodeScanner.tsx       # Live camera / photo / upload / manual barcode UI
│   │   ├── ProductConfirm.tsx       # Packaged product confirmation & serving basis scaling
│   │   ├── NutritionConfirm.tsx     # Ambiguous/estimated resolution picker, re-search & AI fallback
│   │   ├── PullToRefresh.tsx        # Touch/pull manual sync gesture
│   │   ├── AnimatedModal.tsx        # Modal transition wrapper
│   │   ├── AndroidPreview.tsx       # Dev-only mobile viewport preview
│   │   └── decor.tsx                # Coastal ornaments, icons, section headers
│   └── lib/
│       ├── db.ts                    # SQLite schema/migrations, mutex lock, Supabase sync, caches
│       ├── settingsSync.ts          # Strips legacy usdaApiKey & merges remote settings
│       ├── supabaseClient.ts        # Supabase PKCE client (exports url/anonKey for proxy)
│       ├── oauth.ts                 # Browser OAuth + spoonsandforks:// deep-link listener
│       ├── googleAuth.ts            # Native Android Google Credential Manager wrapper
│       ├── ai.ts                    # Groq/Gemini client, model normalization, retry/failover
│       ├── legacySplit.ts           # One-time migration splitting comma-separated legacy entries
│       ├── barcode.ts               # GTIN/UPC-E validation & serving size parsing
│       ├── barcodeDecode.ts         # ZXing live & image barcode decoder abstraction
│       ├── openfoodfacts.ts         # OFF Product v2 & Search-a-licious client + cache-first lookup
│       ├── nutritionCalc.ts         # Scaling & formatting helpers
│       ├── dayLogic.ts              # Logical day boundary calculation (dayStartHour)
│       ├── meal.ts / mealType.ts    # Meal grouping & time-based inference
│       ├── stats.ts                 # Historical aggregations
│       ├── preferences.ts           # Personal food profile, conflict matching, usual-preparation suggestions
│       ├── theme.ts                 # Theme presets, CSS custom properties & dark palette derivation
│       ├── defaults.ts / platform.ts / utils.ts
│       └── nutrition/               # Multi-tier nutrition resolution engine
│           ├── types.ts             # Pipeline types (Evidence, SourceCandidate, etc.)
│           ├── identify.ts          # Quantity/unit/entity/category/variant/component parser
│           ├── resolve.ts           # Orchestrator (cache -> mixed split -> providers -> AI -> rank)
│           ├── rank.ts              # Candidate scoring, dedup & confidence classification
│           ├── normalize.ts         # Unit conversion & portion scaling
│           ├── validate.ts          # Atwater macro cross-check & density/negative checks
│           ├── textMatch.ts         # Tokenization, coverage & exactness grading
│           ├── cache.ts             # v3 cache keys, TTL per source type, memory cache
│           ├── entry.ts             # Builds FoodEntry + stored provenance evidence JSON
│           └── providers/
│               ├── usda.ts          # USDA FoodData Central
│               ├── openfoodfacts.ts # Open Food Facts text search
│               ├── webResearch.ts   # Bing RSS -> Rust web_fetch -> HTML/PDF table/AI extraction
│               ├── geminiResearch.ts# Gemini search-grounded research with citation verification
│               └── aiEstimate.ts    # Last-resort AI estimation (never promoted to verified)
├── src-tauri/
│   ├── src/main.rs                  # Binary entry point
│   ├── src/lib.rs                   # Tauri setup, plugins, web_fetch & web_ocr_image commands
│   ├── capabilities/                # Desktop (default.json) & mobile (mobile.json) permissions
│   ├── plugins/google-auth/         # Custom Tauri plugin (Rust + Android Kotlin)
│   ├── tauri.conf.json              # Bundle config, deep-link scheme, updater endpoint/pubkey
│   └── Cargo.toml                   # Rust deps & release build profile
├── supabase/
│   ├── functions/usda-search/       # Deno Edge Function proxy (index.ts + core.ts)
│   └── migrations/                  # Postgres migrations (entries provenance, usda proxy tables)
└── tests/                           # Unit & live eval suites (barcode, nutrition, preferences, eval, webresearch, usda proxy)
```

---

## Application Flows

### 1. Startup, Auth & Sync Lifecycle

On launch, `App.tsx` loads local settings and food entries from SQLite, checks auth state, aligns the owner-scoped `food_profiles` row to the signed-in account, runs bidirectional Supabase sync serialized through `syncLockRef`, and gates the main journal behind sign-in.

```mermaid
sequenceDiagram
    participant App as App.tsx
    participant SQLite as SQLite (db.ts)
    participant Auth as Supabase Auth
    participant Google as Native Google Auth / Browser
    participant Sync as Supabase Postgres
    participant M3 as tauri-plugin-m3 / Updater

    App->>SQLite: loadSettings() + loadEntries() (auto-migrate schema)
    App->>SQLite: importFromLocalStorage() (legacy one-time migration)
    App->>M3: Check desktop updater (GitHub Releases)
    App->>M3: Apply Android M3 colors (if Android + useSystemTheme)
    App->>Auth: getUser() + onAuthStateChange()
    alt Not signed in
        App-->>App: Show AuthModal (hideClose = true)
        Note over App,Google: Android tries Credential Manager first;<br/>cancels stop, errors fall back to browser PKCE
        Google-->>Auth: signInWithIdToken() or exchangeCodeForSession()
        Auth-->>App: SIGNED_IN session event
    end
    App->>Sync: testSupabaseConnection()
    App->>Sync: pullFromSupabase() -> upsert into SQLite, delete missing
    App->>Sync: pushLocalToSupabase() -> upsert local entries, prune remote
    App->>Sync: pullSettingsFromSupabase() -> mergeSettings() (local keys win)
    App->>SQLite: Reload entries into React state
    opt legacyMealSplitDone flag is false & AI key set
        App->>SQLite: planLegacySplits() -> replace comma-joined rows, preserve totals
    end
```

**Key details:**
- **Logical days:** `useFoodLog` filters `todaysEntries` via `getLogicalDayString(timestamp, dayStartHour)`, so late-night logs before `dayStartHour` count toward the previous day.
- **Settings merge precedence:** `settingsSync.ts` (`toSyncPayload()` / `mergeRemoteSettings()`) ensures device palette colors, `themePreset`, `themeMode`, `profileOwnerId`, legacy `usdaApiKey` (stripped on push/pull; never synced), and non-empty local AI API keys win over remote values; `foodProfile` syncs across devices, is owner-scoped locally in `food_profiles` (account-switch isolation, same-owner merge by recency), and remote settings fill in missing fields.
- **Legacy migration:** `importFromLocalStorage()` migrates old `nutrack-log` and `spoons-and-forks-settings` keys into SQLite once and removes them.

---

### 2. Food Logging & Multi-Tier Nutrition Resolution

Submitted text from [LogInput.tsx](src/components/LogInput.tsx) is split on commas (one meal, multiple entries). Each segment runs independently through `resolveFood()` in [resolve.ts](src/lib/nutrition/resolve.ts):

1. **Parse:** `identifyFood()` extracts quantity, unit, entity/brand, category, variants, country, and component parts.
2. **Personal preferences:** When a food profile is active, `matchPersonalPreference()` resolves matching saved food definitions (source type `personal`, method `personal-preference`) and `findPreferenceConflicts()` adds restriction/allergy warnings that require explicit confirmation. Personalized results bypass the shared cache.
3. **Cache lookup:** Checks SQLite `nutrition_cache` for an unexpired `v12` entry; returns immediately on hit.
4. **Mixed-item recursion:** If multiple components are detected (`depth < 2`), each resolves recursively and is combined via `combineMixed()`.
5. **Parallel evidence providers (15s timeout each):**
   - **USDA FoodData Central** (via the authenticated `usda-search` JWT proxy; signed-out users skip USDA).
   - **Open Food Facts** text search (`nutrition-db`).
   - **Official Web Research** (when an entity is present and non-homemade): Bing RSS / AI site hint -> Rust `web_fetch` -> HTML/PDF parsing or grounded AI extraction.
   - **Gemini Grounded Research** (when `geminiApiKey` is set; verifies citation hosts against grounding metadata).
6. **Rank & fallback:** `rankCandidates()` scores candidates by source weight, exactness, entity/variant/country match, and validation penalties. If empty, or if homemade/entity items lack an exact match, `aiEstimate` (Groq/Gemini) runs and is re-ranked (always tagged `estimated`).
7. **Portion conversion & validation:** Picks the highest-ranked candidate convertible to the requested portion (`normalize.ts`), runs `classifyConfidence()` and `validateNutrition()` (Atwater check, density, negatives), and saves the result to SQLite `nutrition_cache`.
8. **Log or confirm:** High-confidence entries auto-log via `createResolvedEntry()` -> `insertEntry()` (SQLite + Supabase). Ambiguous, estimated, or unresolved results open the `NutritionConfirm` modal (switch source, rescale quantity, re-search, choose/change meal type, run an AI estimate, or save repeated corrections as your usual preparation).

**Source weights & cache TTLs:**

| Source Type | Rank Weight | Cache TTL (`cache.ts`) |
| --- | --- | --- |
| `official` (brand/restaurant site or PDF) | `100` | 30 days |
| `personal` (saved food definition) | `100` | not cached (profile-specific) |
| `label` | `95` | 30 days |
| `government-db` (USDA FDC) | `90` | 180 days |
| `nutrition-db` (Open Food Facts) | `75` | 30 days |
| `third-party` | `55` | 14 days |
| `recipe-estimate` | `35` | 30 days |
| `ai-estimate` | `10` | 7 days (never promoted to `verified`/`strong`) |

**Hard correctness rules:**
- **AI guardrails:** AI-generated estimates are *never* marked `verified` or `strong`, and always require confirmation.
- **Official web grounding:** `webResearch.ts` only accepts documents whose final host matches the identified brand/entity, and checks every AI-extracted numeric value appears verbatim in the source text (`numberAppearsInSource`).
- **Gemini grounding:** `geminiResearch.ts` rejects any source whose domain does not match `groundingMetadata.groundingChunks`.
- **USDA proxy & caching:** In `usda.ts`, signed-in users go through the authenticated `usda-search` Edge Function proxy (which caches hits for 180 days, empty results for 24 hours, rate-limits uncached lookups to 60/hour/user, and runs a global 429 circuit breaker). Signed-out users skip USDA cleanly. There is no personal USDA key or direct client call.
- **Portion conversion fallback:** If the #1 ranked candidate cannot convert to the requested unit (e.g., "2 pieces" vs. per-cup serving), `resolveFood()` falls through to the next ranked candidate that can.

---

### 3. Barcode Scanning & Product Lookup

Triggered from `LogInput.tsx`, [BarcodeScanner.tsx](src/components/BarcodeScanner.tsx) is lazy-loaded so ZXing does not bloat the initial bundle:

1. **Capture & decode:** Users pick **Live Camera**, **Photo**, **Upload**, or **Manual Type**. Image/camera input is decoded locally on-device by ZXing (`barcodeDecode.ts`, rotating 0°/90°/180°/270°); manual entry runs `validateManualBarcode()` (GTIN-8/12/13, UPC-E check digits, Code128/39).
2. **Cache-first lookup:** `lookupProductByBarcode()` checks SQLite `cached_products`. Entries fresher than 30 days are returned immediately.
3. **Network lookup & fallback:** On a miss or stale entry, it queries `GET https://world.openfoodfacts.org/api/v2/product/{code}.json` and saves the result to `cached_products`. Network errors fall back to any stale cached product; 404s offer name search (`search.openfoodfacts.org`) or manual entry.
4. **Confirm & log:** `ProductConfirm` lets the user choose the nutrition basis (`100g` / `100ml` / `serving`) and amount, then saves via `insertEntry()` with barcode provenance to SQLite and Supabase.

---

### 4. AI Provider Failover & Retry Logic

[ai.ts](src/lib/ai.ts) centralizes all LLM calls (`generateAiText` and `parseFoodWithAI`) with automatic model and provider failover:

1. **Provider order:** Configured primary (`groq` or `gemini`) first, then the other provider if its API key is present.
2. **Model order per provider:** Selected model first (with legacy ID normalization, e.g., retired Llama 3.x IDs -> `openai/gpt-oss-*`), then remaining models for that provider:
   - **Groq:** `openai/gpt-oss-120b` (default), `openai/gpt-oss-20b`, `qwen/qwen3.8-27b`
   - **Gemini:** `gemini-4-hydrogen` (default), `gemini-3.8-flash`, `gemini-3.5-flash-lite`
3. **Failure policy:**
   - `401` / `403` -> abandon provider immediately (bad key), move to secondary provider.
   - `400` / `404` / empty 200 response -> skip current model, try next sibling model.
   - `429` / `503` (capacity) -> 1 exponential-backoff retry (respecting `Retry-After` capped at 8s) on the primary model, then abandon provider (skip siblings).
   - `408` / `500` / `502` / `504` / timeout / network error -> retry once on the primary model (Groq timeout: 20s, Gemini timeout: 30s).
4. **JSON recovery:** `parseMacroResponse()` strips markdown fences, extracts the JSON object, and includes a regex salvage path for truncated responses. Non-edible flags (`"edible": false`) are rejected with a user-facing error.

---

### 5. Local-First Persistence & Cloud Sync

Every mutation in [db.ts](src/lib/db.ts) is serialized through an in-process async mutex (`withDbLock`) to prevent concurrent SQLite transactions/locks:

- **Write path (`insertEntry`, `updateEntryById`, `deleteEntryById`, `saveSettings`):**
  1. Acquire `withDbLock` -> execute SQL against `sqlite:spoons-and-forks.db`.
  2. Immediately mirror change to Supabase (`syncToSupabase` / `pushSettingsToSupabase`) outside the lock. Network/auth failures warn and never roll back the local save.
- **Full sync (`pullFromSupabase` + `pushLocalToSupabase`):**
  - Triggered on startup (if signed in), after sign-in, and on manual pull-to-refresh / Settings sync.
  - Remote `entries` are `INSERT OR REPLACE`d locally (preserving local `timestamp` and falling back to local `meal_type` if the remote row lacks one); local rows missing remotely are deleted.
  - Then local entries are upserted remotely and remote rows missing locally are deleted.
- **Schema backward compatibility:** If Supabase rejects an upsert due to missing newer provenance columns (`barcode`, `confidence`, `evidence_json`, etc.), `db.ts` automatically retries with the legacy core column set. (See [20261217000000_entries_provenance.sql](supabase/migrations/20261217000000_entries_provenance.sql) to bring remote Postgres up to date.)

---

### 6. Theming & Platform Adaptation

- **Non-Android & custom theme mode:** [theme.ts](src/lib/theme.ts) resolves `themeMode` (`system` | `light` | `dark`) using `prefers-color-scheme`, applies `Coastal` / `Coffeehouse` / `Cheese Board` theme presets (`themePreset`), derives a dark palette from the light palette when unset (`deriveDarkPalette`), and injects CSS custom properties (`--bg`, `--card`, `--font`, `--accent`, `--primary`, etc.) on the root container and `document.body`.
- **Android Material You:** When `isAndroid() && settings.useSystemTheme`, `App.tsx` skips custom CSS vars and calls `M3.applyColors(mode)` + `M3.setBarColor(mode)` via `tauri-plugin-m3`.
- **One-time migrations:** Untouched legacy Discord-like dark palette migrates to the Coastal palette (`#FFFFFF`, `#FFFDF7`, `#25345B`, `#78952D`), and older `light` defaults migrate once to `system` (`themeModeSystemMigrated`).

---

### 7. Auto-Update & Deep Linking

- **Updates:** On startup, `App.tsx` calls `@tauri-apps/plugin-updater`'s `check()`. If an update exists, `Header.tsx` shows an **Update** badge.
  - **Desktop:** Calls `downloadAndInstall()` against the GitHub Releases API, verified via the minisign `pubkey` in `tauri.conf.json`.
  - **Android:** Opens `https://github.com/Horrid-12/Spoons-and-Forks/releases` for manual APK install.
- **Deep linking:** `spoonsandforks://auth-callback` is registered on desktop and mobile. On desktop, `tauri-plugin-single-instance` forwards incoming links to the active window so `oauth.ts` can complete PKCE code exchange (`exchangeCodeForSession`).

---

## Data Model

```mermaid
erDiagram
    SQLITE_ENTRIES {
        TEXT id PK
        INTEGER timestamp
        TEXT description
        REAL calories
        REAL protein
        REAL carbs
        REAL fat
        TEXT meal_type
        TEXT barcode "nullable"
        TEXT nutrition_source "nullable (openfoodfacts | manual)"
        TEXT nutrition_basis "nullable (100g | 100ml | serving)"
        REAL consumed_amount "nullable"
        TEXT confidence "nullable (verified | strong | estimated | ambiguous)"
        TEXT source_name "nullable"
        TEXT source_url "nullable"
        TEXT resolution_method "nullable"
        TEXT evidence_json "nullable"
    }

    SQLITE_SETTINGS {
        TEXT key PK
        TEXT value "JSON-encoded value"
    }

    SQLITE_FOOD_PROFILES {
        TEXT owner_id PK "Supabase user id or local"
        TEXT profile_json "PersonalFoodProfile including definitions"
        INTEGER updated_at
    }

    SQLITE_CACHED_PRODUCTS {
        TEXT barcode PK
        TEXT product_name
        TEXT brand "nullable"
        TEXT image_url "nullable"
        TEXT serving_size "nullable"
        TEXT nutrition_json
        TEXT ingredients "nullable"
        TEXT source
        INTEGER source_updated_at "nullable"
        INTEGER cached_at
    }

    SQLITE_NUTRITION_CACHE {
        TEXT cache_key PK "v12|entity|food|variants|country|qty|category"
        TEXT payload_json "Serialized NutritionResolution"
        TEXT source_type
        INTEGER fetched_at
        INTEGER expires_at
    }

    SUPABASE_ENTRIES {
        TEXT id PK
        UUID user_id
        INTEGER timestamp
        TEXT description
        REAL calories
        REAL protein
        REAL carbs
        REAL fat
        TEXT meal_type "optional/migrated"
        TEXT barcode "nullable"
        TEXT nutrition_source "nullable"
        TEXT nutrition_basis "nullable"
        DOUBLE consumed_amount "nullable"
        TEXT confidence "nullable"
        TEXT source_name "nullable"
        TEXT source_url "nullable"
        TEXT resolution_method "nullable"
        TEXT evidence_json "nullable"
    }

    SUPABASE_USER_SETTINGS {
        UUID user_id PK
        JSONB settings "excludes light palette colors & usdaApiKey"
        TIMESTAMPTZ updated_at
    }

    SUPABASE_USDA_SEARCH_CACHE {
        TEXT cache_key PK
        TEXT normalized_query
        TEXT_ARRAY data_types
        TEXT state "pending | ready"
        JSONB payload_json
        BOOLEAN is_empty
        TIMESTAMPTZ expires_at
    }

    SUPABASE_USDA_RATE_LIMITS {
        UUID user_id PK
        TIMESTAMPTZ window_start PK
        INTEGER count
    }

    SUPABASE_USDA_UPSTREAM_STATE {
        TEXT id PK "global"
        TIMESTAMPTZ open_until
        TEXT reason
    }

    SQLITE_ENTRIES ||--o| SUPABASE_ENTRIES : "bidirectional sync by id"
    SQLITE_SETTINGS ||--o| SUPABASE_USER_SETTINGS : "push/pull (local keys win)"
    SUPABASE_USDA_SEARCH_CACHE ||--o{ SUPABASE_USDA_RATE_LIMITS : "service-role proxy only"
    SUPABASE_USDA_UPSTREAM_STATE ||--o{ SUPABASE_USDA_SEARCH_CACHE : "global 429 circuit breaker"
```

---

## Tauri IPC & Plugin Bridge

| JS Caller | IPC / Plugin Call | Rust Handler / Plugin | Platforms | Capability Permission |
| --- | --- | --- | --- | --- |
| [db.ts](src/lib/db.ts) | `@tauri-apps/plugin-sql` | `tauri_plugin_sql` (`sqlite`) | Desktop + Mobile | `sql:default`, `allow-load`, `allow-execute`, `allow-select`, `allow-close` |
| [webResearch.ts](src/lib/nutrition/providers/webResearch.ts) | `invoke('web_fetch', { url })` | `lib.rs::web_fetch` | Desktop + Mobile | `core:default` |
| *(Registered, not currently called by UI)* | `invoke('web_ocr_image', { url })` | `lib.rs::web_ocr_image` (`ocrs` + `rten`) | Desktop + Mobile | `core:default` |
| [googleAuth.ts](src/lib/googleAuth.ts) | `invoke('plugin:google-auth\|sign_in', { serverClientId })` | `tauri_plugin_google_auth` -> `GoogleAuthPlugin.kt` | Android (stubbed on desktop) | `google-auth:default` |
| [oauth.ts](src/lib/oauth.ts) | `@tauri-apps/plugin-opener` | `tauri_plugin_opener` | Desktop + Mobile | `opener:default` |
| [oauth.ts](src/lib/oauth.ts) | `@tauri-apps/plugin-deep-link` | `tauri_plugin_deep_link` | Desktop + Mobile | `deep-link:default` |
| [App.tsx](src/App.tsx) | `tauri-plugin-m3` | `tauri_plugin_m3` | Android | `m3:default` (in `default.json`) |
| [App.tsx](src/App.tsx), [SettingsModal.tsx](src/components/SettingsModal.tsx) | `@tauri-apps/plugin-updater` | `tauri_plugin_updater` | Desktop | `updater:default`, `allow-check`, `allow-download-and-install` |
| *(Host only)* | — | `tauri_plugin_single_instance` (`deep-link`) | Desktop only | N/A |

---

## Environment Variables & External Endpoints

Defined in [.env.example](.env.example):

| Variable | Scope | Purpose |
| --- | --- | --- |
| `VITE_SUPABASE_URL` | Frontend build (Vite) | Supabase project URL (required; throws on startup if missing). |
| `VITE_SUPABASE_KEY` | Frontend build (Vite) | Supabase anon/public key (required). |
| `VITE_GOOGLE_WEB_CLIENT_ID` | Frontend build (Vite) | Google **Web** OAuth client ID (no client secret) passed as `serverClientId` to Android Credential Manager. |
| `USDA_API_KEY` | Edge Function secret | Shared key held server-side by `usda-search` (never shipped to clients or read by the local app/eval script). |

User-supplied runtime keys stored locally in SQLite `settings`: `groqApiKey`, `geminiApiKey`.

---

## Security & Trust Boundaries

- **Server-side secret isolation & abuse controls (`usda-search`):** The shared `USDA_API_KEY` lives only in the Supabase Edge Function environment. The `usda_search_cache`, `usda_rate_limits`, and `usda_upstream_state` tables enable RLS and revoke all access from `anon`/`authenticated`; only `service_role` can call the atomic claim/store/release/rate-limit RPCs. Legacy `usdaApiKey` values are stripped on both push and pull via `settingsSync.ts`, deleted locally on startup, and cleaned from `public.user_settings` by migration [20261220000000_usda_shared_proxy.sql](supabase/migrations/20261220000000_usda_shared_proxy.sql).
- **Remote fetch / SSRF protection (`src-tauri/src/lib.rs`):** `validate_remote_url()` allows only `http`/`https`, rejects `localhost`, `.local`, `.internal`, and private/loopback/link-local/unspecified/broadcast IPv4 & IPv6 literals, validates the final URL after up to 5 redirects, and caps payloads (`web_fetch`: 8 MB / 250k chars / 15s timeout; `web_ocr_image`: 6 MB / 12k×12k px / 20s timeout).
- **On-device barcode decoding:** Camera frames and selected photos are decoded locally via ZXing in the WebView; images are never uploaded.
- **Auth & token hygiene:** Supabase uses PKCE flow (`flowType: 'pkce'`). On Android, no Google client secret is shipped; [googleAuth.ts](src/lib/googleAuth.ts) checks the ID token's `aud` claim locally before handing it to Supabase for server-side verification. OAuth deep-link logs redact `code=...`.
- **Prompt injection defense:** `geminiResearch.ts` instructs the model to treat food input as data only; `webResearch.ts` verifies every AI-extracted numeric value appears in the fetched official document text before accepting a candidate.
- **Signed desktop updates:** Updater payloads are verified with the minisign public key configured in `src-tauri/tauri.conf.json`.
- **Known configuration note:** `src-tauri/tauri.conf.json` currently sets `"csp": null` to allow direct WebView requests to user-configured AI endpoints, Supabase, and Open Food Facts. (See [SECURITY-AUDIT.md](SECURITY-AUDIT.md) for historical security notes.)

---

## Build & Testing

| Command | Tooling | Purpose |
| --- | --- | --- |
| `npm run dev` | Vite | Starts frontend dev server on port `5173`. |
| `npm run build` | `tsc && vite build` | Type-checks and outputs production bundle to `dist/`. |
| `npx tauri dev` | Tauri CLI | Launches desktop app wired to Vite dev server. |
| `npx tauri build` | Tauri CLI + Cargo | Builds desktop installer (`opt-level = 2`, `incremental = true`, `strip = true`). |
| `npm run android:build` | Tauri CLI + Gradle/NDK | Builds `aarch64` Android APK (`android:build:aab` for Play bundle, `android:build:all` for all ABIs). |
| `npm run test:barcode` | `esbuild` + Node | Runs [tests/barcode.test.ts](tests/barcode.test.ts). |
| `npm run test:nutrition` | `esbuild` + Node | Runs [tests/nutrition.test.ts](tests/nutrition.test.ts) (offline pipeline unit tests). |
| `npm run test:eval` | `esbuild` + Node | Runs [tests/nutrition-eval.test.ts](tests/nutrition-eval.test.ts) against [fixtures/nutrition-cases.ts](tests/fixtures/nutrition-cases.ts). |
| `npm run test:webresearch` | `esbuild` + Node | Runs [tests/webresearch.test.ts](tests/webresearch.test.ts). |
| `npm run test:preferences` | `esbuild` + Node | Runs [tests/preferences.test.ts](tests/preferences.test.ts) (dietary profile matching, conflicts, usual-preparation suggestions, owner isolation). |
| `npm run test:usda` | `esbuild` + Node | Runs [tests/usda-proxy.test.ts](tests/usda-proxy.test.ts) (shared proxy handler, client flow, settings-sync stripping). |
| `npm run eval:nutrition:live` | `esbuild` + Node (`--env-file-if-exists=.env`) | Runs live nutrition resolution evaluation against real APIs. |
