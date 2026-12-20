# Shared USDA FoodData Central access

Signed-in users get USDA FoodData Central lookups through a Supabase Edge Function proxy. The shared USDA key stays in Supabase secrets; the client only ever sees the function's normalized `UsdaFood[]` results.

## Files

| File | Purpose |
|---|---|
| `supabase/migrations/20261220000000_usda_shared_proxy.sql` | `usda_search_cache`, `usda_rate_limits`, `usda_upstream_state` tables; atomic claim/store/release and rate-limit RPCs; RLS/grants; removes legacy `usdaApiKey` from synced settings. |
| `supabase/functions/usda-search/core.ts` | Runtime-agnostic validation, fixed-endpoint upstream fetch, response normalization, cache/rate-limit/breaker flow. |
| `supabase/functions/usda-search/index.ts` | Deno entry point: Supabase JWT auth, service-role RPC/table access, `USDA_API_KEY` secret. |
| `src/lib/nutrition/providers/usda.ts` | Authenticated proxy lookup -> existing OFF/AI/official fallback providers. No client-side USDA key or direct USDA call. |
| `src/lib/settingsSync.ts` | Strips legacy `usdaApiKey` from sync payloads and remote merges. |

## Behavior

- **Authentication:** The function requires a Supabase user JWT. Missing/invalid tokens return `401`. Deploy with the default JWT verification; do not use `--no-verify-jwt`.
- **Input validation:** Only `query`, `dataTypes`, and `pageSize` are accepted; unknown keys return `400`. Query is normalized, capped at 200 characters; `pageSize` is an integer 1-8; `dataTypes` must be from `Branded`, `Survey (FNDDS)`, `Foundation`, `SR Legacy`.
- **Fixed upstream:** Only `https://api.nal.usda.gov/fdc/v1/foods/search` is called, via `POST` JSON body (`query`, `pageSize`, `dataType`) with the key in the query string. No client-supplied URL or arbitrary forwarding.
- **Response:** `{ "foods": UsdaFood[] }` with the fields the client provider consumes; unknown upstream fields are dropped. Errors return generic codes and never include the shared key.
- **Cache:** Key is normalized query + sorted `dataTypes`. Successful results use a 180-day TTL; empty results use a 24-hour negative TTL. Cache hits return `X-Usda-Cache: hit` and do not consume rate limit or upstream quota.
- **Concurrency:** `usda_cache_claim` atomically marks one request as owner; concurrent misses see `pending` and poll for the stored result instead of issuing duplicate upstream calls.
- **Rate limit:** Atomic per-user fixed hourly window via `usda_consume_lookup`, 60 uncached upstream searches per user per hour. Exceeded requests return `429` with `Retry-After`.
- **Circuit breaker:** An upstream USDA `429` opens the global breaker for `Retry-After` seconds (default 300 s, max 900 s). While open, requests fail fast with `429` `usda_rate_limited` without consuming user quota or calling upstream.
- **Client flow:** Signed-in users go through the authenticated Supabase proxy; signed-out users skip USDA and use the existing Open Food Facts / official-site / AI fallback providers. There is no personal USDA key, no `DEMO_KEY`, and no direct client call to USDA. Legacy local `usdaApiKey` rows are deleted on database migration and ignored if present in synced settings.
- **Settings security:** Legacy `usdaApiKey` is stripped from all `user_settings` upsert payloads, ignored when remote settings are pulled/merged, and removed from existing synced rows by the migration. The Edge Function secret is never sent to the client or logged.

## Deployment status

Deployed to the linked Supabase project on 2026-12-20:
- Migrations `20261217000000_entries_provenance.sql` and `20261220000000_usda_shared_proxy.sql` applied; remote `db push --dry-run` reports up to date.
- `USDA_API_KEY` stored as an Edge Function secret.
- `usda-search` version 1 deployed with `verify_jwt: true` using `--use-api` (no local Docker).
- Live checks: missing Authorization returned `401`; anon key as Bearer returned `401`.
- Later local change: upstream requests switched from `GET` query params to `POST` JSON to avoid USDA gateway `400`s with `dataType` filters. Not yet redeployed; authenticated end-to-end lookup is still unverified because USDA FoodData Central itself returned `400`/`429` to direct probes during the 2026-12-20 outage.

## Deployment steps (for reference)

These commands require explicit authorization for the target Supabase project.

1. Link the project (if not already linked):
   ```powershell
   npx supabase link --project-ref <project-ref>
   ```
2. Apply the migration:
   ```powershell
   npx supabase db push
   ```
   Or run `supabase/migrations/20261220000000_usda_shared_proxy.sql` in the SQL editor.
3. Set the shared USDA key as an Edge Function secret (never commit it):
   ```powershell
   npx supabase secrets set USDA_API_KEY="<your-fooddata-central-key>"
   ```
   `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are provided by the Supabase Edge Function runtime. Do not expose the service-role key or `USDA_API_KEY` to client builds.
4. Deploy the function with JWT verification enabled:
   ```powershell
   npx supabase functions deploy usda-search
   ```
5. Verify after deployment:
   - Unauthenticated `POST /functions/v1/usda-search` returns `401`.
   - Invalid body/extra parameters return `400`.
   - Authenticated request returns `200` with `{ "foods": [...] }`; a repeated request returns `X-Usda-Cache: hit`.
   - Response body and function logs never contain the shared key.

## Rollback

- **Function rollback:** Redeploy the previous function revision, or remove it:
  ```powershell
  npx supabase functions delete usda-search
  ```
  Client requests then fall through to existing fallback providers. No client release is required.
- **Secret rotation:** `npx supabase secrets set USDA_API_KEY="<new-key>"`; rotate without a client release.
- **Migration rollback:** Keep the cache/rate tables (they are inert without the function) or drop them with:
  ```sql
  drop function if exists public.usda_consume_lookup(uuid, integer, integer);
  drop function if exists public.usda_cache_release(text);
  drop function if exists public.usda_cache_store(text, text, text[], jsonb, boolean, bigint);
  drop function if exists public.usda_cache_claim(text, text, text[], integer);
  drop table if exists public.usda_upstream_state;
  drop table if exists public.usda_rate_limits;
  drop table if exists public.usda_search_cache;
  ```
  The migration's removal of legacy `usdaApiKey` values from `user_settings` is intentional and not restored; older clients should not re-sync that key.

## Testing

- `npm run test:usda` exercises the shared handler with in-memory cache/rate-limit/breaker fakes: auth, validation, cache hits/misses, negative cache, concurrent deduplication, 60/hour limit, global 429 breaker, upstream failures, response normalization, fixed endpoint, no credential leakage, client precedence, fallback behavior, and settings-sync stripping.
- `npm run test:nutrition`, `npm run test:webresearch`, `npm run test:eval`, `npm run test:barcode`, `npx tsc --noEmit`, and `npm run build` cover the existing pipeline and client build.
- Not run in this environment: Deno runtime / Docker-based Supabase function serving, and live execution of the migration/RPCs against Postgres. Those require deployment authorization and a local Supabase runtime or project database connection.
