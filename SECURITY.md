# Security Policy

## Supported Versions

| Version | Supported |
|---|---|
| 2.0.x | Yes |
| < 2.0.0 | No |

## Reporting a Vulnerability

Please **do not** report security vulnerabilities through public GitHub issues.

Instead, report them privately using GitHub Security Advisories:

- Open a private report at [GitHub Security Advisories](https://github.com/Horrid-12/Spoons-and-Forks/security/advisories/new)

When reporting, please include as much of the following as possible:

- Affected version and platform (Windows, macOS, Linux, or Android)
- Steps to reproduce the issue or a minimal proof of concept
- Potential impact and any suggested remediation

We will acknowledge reports and work on a fix or mitigation before public disclosure.

## Security & Data Handling Overview

- **Local-first database:** Food entries (`entries`) and app settings (`settings`, including configured AI API keys) are stored locally in SQLite (`spoons-and-forks.db`) via `@tauri-apps/plugin-sql`, using Tauri identifier `com.spoonsandforks.app`. Local secrets rely on OS/app-sandbox filesystem permissions rather than an OS keyring.
- **AI requests:** Meal descriptions are sent over HTTPS only to your configured AI provider (`api.groq.com` or `generativelanguage.googleapis.com`), with automatic failover to your secondary provider if both keys are configured and the primary provider fails. When API keys are configured and sync initialization finishes, a one-time startup migration may also send legacy comma-separated descriptions to split them into separate meal entries.
- **Supabase account & cloud sync:** An account is required to use the app. After sign-in, food entries and syncable settings (`user_settings` - including `groqApiKey` and `geminiApiKey`) are synchronized with your Supabase project. Legacy personal `usdaApiKey` values are deleted locally and stripped from sync payloads/remote merges; client builds never call USDA directly. Client builds embed `VITE_SUPABASE_URL` and `VITE_SUPABASE_KEY` (the Supabase public/anon key), so server-side data protection relies on Supabase Row Level Security (RLS) policies.
- **Shared USDA proxy:** Signed-in USDA lookups can use the `usda-search` Supabase Edge Function. The shared USDA key exists only as the server-side `USDA_API_KEY` secret; the function requires a user JWT, validates allowlisted inputs, calls a fixed USDA endpoint, and uses service-role-only cache/rate-limit tables. See `docs/usda-shared-access.md`.
- **Updates:** Desktop builds check GitHub Releases and verify signed update bundles via `@tauri-apps/plugin-updater`. Android update notifications link directly to GitHub Releases.
