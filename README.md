<p align="center">
  <img src="Icon.png" width="120" height="120" alt="Spoons and Forks Logo">
</p>

<h1 align="center">Spoons and Forks</h1>

<p align="center">Local-first calorie and macro tracking powered by Tauri 2, Groq, and Google Gemini</p>

<p align="center">
  <a href="https://github.com/Horrid-12/Spoons-and-Forks/releases/latest"><img alt="Latest Release" src="https://img.shields.io/github/v/release/Horrid-12/Spoons-and-Forks?style=flat-square&amp;logo=github&amp;logoColor=white"></a>
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/License-MIT-blue.svg?style=flat-square&amp;logo=opensourceinitiative&amp;logoColor=white"></a>
  <a href="https://tauri.app/"><img alt="Platforms: Windows, macOS, Linux, Android" src="https://img.shields.io/badge/Platforms-Windows%20%7C%20macOS%20%7C%20Linux%20%7C%20Android-4C1D95?style=flat-square&amp;logo=tauri&amp;logoColor=white"></a>
  <a href="https://v2.tauri.app/"><img alt="Tauri v2" src="https://img.shields.io/badge/Tauri-2.13-FFC131?style=flat-square&amp;logo=tauri&amp;logoColor=black"></a>
  <a href="https://supabase.com/"><img alt="Supabase" src="https://img.shields.io/badge/Supabase-Auth%20%2B%20DB-3FCF8E?style=flat-square&amp;logo=supabase&amp;logoColor=black"></a>
  <a href="https://react.dev/"><img alt="React" src="https://img.shields.io/badge/React-18.3-61DAFB?style=flat-square&amp;logo=react&amp;logoColor=black"></a>
  <a href="https://www.typescriptlang.org/"><img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-5.9-3178C6?style=flat-square&amp;logo=typescript&amp;logoColor=white"></a>
</p>

## Navigation

<a href="#features">Features</a> ·
<a href="#architecture">Architecture</a> ·
<a href="#preview">Preview</a> ·
<a href="#get-started">Get Started</a> ·
<a href="#installation">Installation</a> ·
<a href="#contributing">Contributing</a> ·
<a href="#security">Security</a> ·
<a href="#license">License</a>

[![Architecture diagram of Spoons and Forks](https://gitdiagram.com/horrid-12/spoons-and-forks/diagram.png)](https://gitdiagram.com/horrid-12/spoons-and-forks?utm_source=readme&utm_medium=picture)

## <img src="./docs/assets/icons/sparkles.svg" width="18" alt=""> Features

### <img src="./docs/assets/icons/brain.svg" width="16" alt=""> AI Logging

- Parse natural language meal descriptions into structured calories and macros (protein, carbs, fat), treating named dishes and drinks as typical finished servings
- Split comma-separated prompts (e.g., `"Coffee, toast"`) into separate editable entries within a single meal
- Group entries logged within 30 minutes of the same meal type into meals with per-meal calorie and macro totals
- Validate edibility before logging entries
- Select Groq (recommended default) or Gemini as your primary AI provider in Settings, with automatic failover to the secondary provider when both keys are configured
- Choose from configurable Groq and Gemini models in Settings

### <img src="./docs/assets/icons/utensils.svg" width="16" alt=""> Journal, Meal Types & History

- Organize Today's table across four meal sections (`Breakfast`, `Lunch`, `Dinner`, `Snack`) with automatic time-of-day meal-type inference and per-row meal-type switching
- Edit entry calorie values inline directly in Today's table
- Save personal dietary preferences (diet type, allergies, avoided ingredients, spice/sweetness, portion size) and per-food definitions with aliases, preparation, ingredients, and serving defaults; restriction conflicts require explicit confirmation and repeated corrections can be saved as your usual preparation
- Pick or change the meal type while confirming a resolved food
- Browse a collapsible day-by-day Food History archive grouped by logical day and meal
- Customize daily calorie and macro targets as well as the daily cycle start hour (`0–23`, default `05:00`)

### <img src="./docs/assets/icons/eye.svg" width="16" alt=""> Barcode Scanning (Android)

- Scan packaged-food barcodes live with the camera, photograph a barcode, upload a gallery image, or type the number — decoding (EAN-13/8, UPC-A/E, Code 128/39) happens locally on-device; photos are never uploaded
- Look up products in Open Food Facts with per-100g / per-100ml / per-serving nutrition kept strictly separate, cached in SQLite for offline logging
- Set how much you ate (grams, ml, or servings) and the log scales deterministically; unknown barcodes fall back to name search or a clearly-marked manual entry

### <img src="./docs/assets/icons/history.svg" width="16" alt=""> Statistics & Insights

- Dedicated analytics view with 7-day, 30-day, 90-day, and all-time filters
- Daily calorie chart with a target line, average intake, highest/lowest day, and target-hit rate
- Protein, carbohydrate, and fat trends, macro target completion, and macro distribution (4/4/9 kcal per gram)
- Activity heatmap (last 26 weeks shown in all-time view), current/longest logging streaks, active days, and entries per day
- Most-logged descriptions, time-of-day distribution, and weekday versus weekend averages
- Averages count complete, logged days only. Unlogged days and today's in-progress day are missing data, never zero-calorie days.

### <img src="./docs/assets/icons/palette.svg" width="16" alt=""> Custom Theming

- Switch between `System` (default), `Light`, and `Dark` theme modes
- Choose from built-in `Coastal`, `Coffeehouse`, and `Cheese Board` theme presets, or customize independent Light and Dark color palettes (accent, background/paper, card, and ink/font colors) directly in Settings
- Existing installations with `useSystemTheme` enabled continue to support Android 12+ Material You dynamic colors via `tauri-plugin-m3`, while new installs use the built-in customizable Light and Dark palettes

### <img src="./docs/assets/icons/database.svg" width="16" alt=""> Local-First Storage

- SQLite backend (`spoons-and-forks.db`) via Tauri SQL plugin for offline access
- Entries stored locally in SQLite; an account is required to use the app
- Meal descriptions are sent only to your active AI provider when logging (or to the configured fallback provider if the primary fails, plus a one-time startup migration for legacy comma-separated entries when an AI key is configured)

### <img src="./docs/assets/icons/cloud.svg" width="16" alt=""> Sync, Cloud Backup & Updates

- Required sign-in (email/password or Google); signed-out users see only the login screen. Pull-then-push sync via Supabase after sign-in, plus pull-to-refresh
- In-app update checks via Tauri Updater on desktop (verified against GitHub Releases) and release links on Android

### <img src="./docs/assets/icons/devices.svg" width="16" alt=""> Cross-Platform

- Native desktop on Windows, macOS, and Linux via Tauri 2
- Android mobile app sharing the same codebase

## <img src="./docs/assets/icons/compass.svg" width="18" alt=""> Architecture

Spoons and Forks uses a modern Tauri 2 architecture with a React + TypeScript frontend and a Rust backend. Review the source in `src/` and `src-tauri/` for implementation details.

| Layer | Stack |
|---|---|
| Frontend | <img alt="React" src="https://img.shields.io/badge/React-18.3.1-61DAFB?style=flat-square&amp;logo=react&amp;logoColor=black"> <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-5.9.3-3178C6?style=flat-square&amp;logo=typescript&amp;logoColor=white"> <img alt="Vite" src="https://img.shields.io/badge/Vite-5.4.21-646CFF?style=flat-square&amp;logo=vite&amp;logoColor=white"> <img alt="TailwindCSS" src="https://img.shields.io/badge/TailwindCSS-3.4.19-06B6D4?style=flat-square&amp;logo=tailwindcss&amp;logoColor=white"> |
| Runtime | <img alt="Tauri" src="https://img.shields.io/badge/Tauri-2.13-FFC131?style=flat-square&amp;logo=tauri&amp;logoColor=black"> <img alt="Rust" src="https://img.shields.io/badge/Rust-1.77.2%2B-000000?style=flat-square&amp;logo=rust&amp;logoColor=white"> |
| Database | <img alt="SQLite" src="https://img.shields.io/badge/SQLite-Tauri%20SQL%20Plugin%202.4.0-003B57?style=flat-square&amp;logo=sqlite&amp;logoColor=white"> |
| Backend Services | <img alt="Supabase" src="https://img.shields.io/badge/Supabase-2.108.0-3FCF8E?style=flat-square&amp;logo=supabase&amp;logoColor=black"> |
| AI | Groq API + Google Gemini (selectable primary + automatic failover) |

## <img src="./docs/assets/icons/image.svg" width="18" alt=""> Preview

<p align="center">
  <img src="./docs/assets/screenshots/desktop-dashboard.jpg" width="820" alt="Spoons and Forks desktop dashboard: AI meal logging, daily macro balance and weekly ledger">
  <br>
  <sub>Desktop — dashboard, meal logging and weekly ledger</sub>
</p>

<table>
  <tr>
    <td align="center"><img src="./docs/assets/screenshots/android-dashboard.jpg" width="250" alt="Spoons and Forks on Android: today's nourishment and weekly stats"><br><sub>Android — today's nourishment</sub></td>
    <td align="center"><img src="./docs/assets/screenshots/android-barcode-decoded.jpg" width="250" alt="Barcode detected from an uploaded image on Android"><br><sub>Android — barcode decoded on-device</sub></td>
    <td align="center"><img src="./docs/assets/screenshots/android-barcode-confirm.jpg" width="250" alt="Open Food Facts product confirmation with grams eaten and scaled nutrition"><br><sub>Android — product confirmation (Open Food Facts)</sub></td>
  </tr>
</table>

## <img src="./docs/assets/icons/play.svg" width="18" alt=""> Get Started

### Prerequisites

- Node.js (v18+)
- Rust & Cargo (v1.77.2+)
- Android SDK, NDK, and JDK 17+ (for Android compilation)

### Clone and Install

```bash
git clone https://github.com/Horrid-12/Spoons-and-Forks.git
cd Spoons-and-Forks
npm install
```

### Environment Configuration

Create `.env` from `.env.example` with the following variables (required when building or running from source, as the Supabase client initializes on startup even if you do not sign in):

| Variable | Required | Description |
|---|---|---|
| `VITE_SUPABASE_URL` | Yes | Supabase project URL |
| `VITE_SUPABASE_KEY` | Yes | Supabase anon/public key |
| `VITE_GOOGLE_WEB_CLIENT_ID` | Android only | Google **Web** OAuth client ID (never the client secret). Used as `serverClientId` for native Google Sign-In |
| `USDA_API_KEY` | Server only | Supabase Edge Function secret used by `usda-search`; not bundled into or read by the local app |

### Google Sign-In Setup

Desktop uses the browser + `spoonsandforks://auth-callback` deep-link flow. Android uses Credential Manager and returns a Google ID token, which the app exchanges with `supabase.auth.signInWithIdToken` — no client secret is shipped. If native sign-in fails (for example an account outside the OAuth consent screen's test users), Android automatically falls back to the same browser + deep-link flow.

1. **Google Cloud Console** (same project as the Supabase Google provider):
   - Use the existing **Web** OAuth client as `VITE_GOOGLE_WEB_CLIENT_ID` and as the Supabase provider client ID. Its authorized redirect URI must be `https://<project-ref>.supabase.co/auth/v1/callback`.
   - Add an **Android** OAuth client with package name `com.spoonsandforks.app` and the SHA-1 of your signing key. Credential Manager refuses ID-token requests for unregistered package + certificate pairs. Register both the debug key (`%USERPROFILE%\.android\debug.keystore`) and the release key (`src-tauri/release-key.jks`).
2. **Supabase** → Authentication → Providers → Google: client ID/secret configured (the Web client's).
3. **Supabase** → Authentication → URL Configuration → Redirect URLs: `spoonsandforks://auth-callback` and the local dev origin.
4. Never merge accounts client-side. Google accounts whose email differs from an existing account stay separate users; use `linkIdentity` explicitly if linking is ever needed.

### AI Provider Setup

Meal parsing is configured inside the app under **Settings**:

- **Groq (recommended default)** — create a free key at [console.groq.com/keys](https://console.groq.com/keys). Models: `GPT-OSS 120B` (default · balanced), `GPT-OSS 20B` (fastest), and `Qwen3.8 27B` (detailed).
- **Gemini** — create an `AIza...` key from [Google AI Studio](https://aistudio.google.com/apikey). Models: `Gemini 4 Hydrogen` (default), `Gemini 3.8 Flash`, and `Gemini 3.5 Flash-Lite`.
- You can choose either **Groq** or **Gemini** as your primary provider in Settings; when both keys are stored, the other provider acts as an automatic fallback. A provider's key is sent only to that provider.
- If you sign in to Supabase, both API keys are included in the synced `user_settings` payload (light/dark palettes and theme mode remain local on merge).

### Run Commands

- Run Desktop App (React + Tauri Window):
  ```bash
  npm run tauri dev
  ```
- Run Android Dev (Emulator/Device):
  ```bash
  npx tauri android dev
  ```
- Check TypeScript Errors:
  ```bash
  npx tsc --noEmit
  ```
- Build Desktop Installers:
  ```bash
  npm run build && npm run tauri build
  ```
- Build Android APK (arm64 only, fast path):
  ```bash
  npm run android:build     # APK, aarch64 only
  npm run android:build:aab # AAB (Play Store), aarch64 only
  npm run android:build:all # all ABIs + APK and AAB (slow, legacy)
  ```
  Plain `npx tauri android build` compiles all 4 ABIs and produces both
  formats, which multiplies build time several-fold. For an emulator
  build, pass `--target x86_64` instead. Release flow: `release.ps1
  -Android` (see `-AndroidTarget`, `-Aab`, `-NoMinify` for faster local
  builds without R8).

### Android Layout Preview (Desktop)

While the desktop app runs in dev mode, a small **Android view** pill sits in the bottom-right corner:

- Renders the app in an iframe at a real phone viewport, so `md:`/`lg:` breakpoints, the mobile logging bar, and the statistics view respond exactly as they do on Android
- Offers Pixel 7, Pixel 5, 360 dp, and Tablet presets, plus landscape, reload, and open-in-window controls
- Is dev-only and stripped from production builds
- Runs a second app instance, so the local database, sync session, and settings are shared with the desktop window

<details>
<summary>Windows PowerShell</summary>

```powershell
# Clone & install
git clone https://github.com/Horrid-12/Spoons-and-Forks.git
cd Spoons-and-Forks
npm install
Copy-Item .env.example .env

# Run desktop
npm run tauri dev

# Build
npm run build; npm run tauri build
```
</details>

## <img src="./docs/assets/icons/download.svg" width="18" alt=""> Installation

| Platform | Status | Notes |
|---|---|---|
| Windows | Available | Download installer from [Releases](https://github.com/Horrid-12/Spoons-and-Forks/releases) |
| Android | Available | Download APK from [Releases](https://github.com/Horrid-12/Spoons-and-Forks/releases) |
| macOS | Build from source | Prebuilt binaries are not published; run `npm run build && npm run tauri build` |
| Linux | Build from source | Prebuilt binaries are not published; run `npm run build && npm run tauri build` |

## <img src="./docs/assets/icons/users.svg" width="18" alt=""> Contributing

Contributions, issues, and feature requests are welcome. Please check the [issues page](https://github.com/Horrid-12/Spoons-and-Forks/issues).

## <img src="./docs/assets/icons/shield.svg" width="18" alt=""> Security

For security information and vulnerability reporting guidelines, see [SECURITY.md](SECURITY.md).

## <img src="./docs/assets/icons/file-text.svg" width="18" alt=""> License

This project is licensed under the MIT License — see the [LICENSE](LICENSE) file for details.

---

<p align="center">Made by Howwid</p>
