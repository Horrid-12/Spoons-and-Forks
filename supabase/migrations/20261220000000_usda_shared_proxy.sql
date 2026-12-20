-- Shared USDA FoodData Central proxy: server-side cache, atomic per-user rate
-- limiting, and a global upstream 429 circuit breaker.
-- Only the service role (used by the usda-search Edge Function) can access these
-- tables/functions; clients never see the shared USDA key or these tables.

create table if not exists public.usda_search_cache (
  cache_key         text primary key,
  normalized_query  text not null,
  data_types        text[] not null,
  state             text not null check (state in ('pending', 'ready')),
  payload_json      jsonb,
  is_empty          boolean not null default false,
  fetched_at        timestamptz,
  expires_at        timestamptz,
  pending_until     timestamptz,
  updated_at        timestamptz not null default now()
);

create index if not exists usda_search_cache_expires_idx
  on public.usda_search_cache (expires_at);

create table if not exists public.usda_rate_limits (
  user_id       uuid not null references auth.users(id) on delete cascade,
  window_start  timestamptz not null,
  count         integer not null default 0,
  primary key (user_id, window_start)
);

create table if not exists public.usda_upstream_state (
  id          text primary key check (id = 'global'),
  open_until  timestamptz,
  reason      text,
  updated_at  timestamptz not null default now()
);

insert into public.usda_upstream_state (id, open_until)
values ('global', null)
on conflict (id) do nothing;

alter table public.usda_search_cache enable row level security;
alter table public.usda_rate_limits enable row level security;
alter table public.usda_upstream_state enable row level security;

revoke all on table public.usda_search_cache from anon, authenticated;
revoke all on table public.usda_rate_limits from anon, authenticated;
revoke all on table public.usda_upstream_state from anon, authenticated;
grant all on table public.usda_search_cache to service_role;
grant all on table public.usda_rate_limits to service_role;
grant all on table public.usda_upstream_state to service_role;

-- Atomically claim a cache entry. One caller gets 'claimed' and performs the
-- upstream request; concurrent callers get 'pending' (and poll) or 'hit'.
create or replace function public.usda_cache_claim(
  p_cache_key text,
  p_query text,
  p_data_types text[],
  p_pending_seconds integer default 20
)
returns table (status text, payload_json jsonb, is_empty boolean)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.usda_search_cache%rowtype;
  v_inserted boolean := false;
begin
  select * into v_row
  from public.usda_search_cache
  where cache_key = p_cache_key
  for update;

  if found then
    if v_row.state = 'ready' and v_row.expires_at is not null and v_row.expires_at > now() then
      return query select 'hit'::text, v_row.payload_json, v_row.is_empty;
      return;
    end if;
    if v_row.state = 'pending' and v_row.pending_until is not null and v_row.pending_until > now() then
      return query select 'pending'::text, null::jsonb, false;
      return;
    end if;
    update public.usda_search_cache
      set state = 'pending',
          pending_until = now() + make_interval(secs => greatest(p_pending_seconds, 1)::double precision),
          payload_json = null,
          is_empty = false,
          updated_at = now()
      where cache_key = p_cache_key;
    return query select 'claimed'::text, null::jsonb, false;
    return;
  end if;

  begin
    insert into public.usda_search_cache
      (cache_key, normalized_query, data_types, state, pending_until, updated_at)
    values
      (p_cache_key, p_query, p_data_types, 'pending',
       now() + make_interval(secs => greatest(p_pending_seconds, 1)::double precision), now());
    v_inserted := true;
  exception when unique_violation then
    v_inserted := false;
  end;

  if v_inserted then
    return query select 'claimed'::text, null::jsonb, false;
    return;
  end if;

  select * into v_row
  from public.usda_search_cache
  where cache_key = p_cache_key;

  if found and v_row.state = 'ready' and v_row.expires_at is not null and v_row.expires_at > now() then
    return query select 'hit'::text, v_row.payload_json, v_row.is_empty;
  else
    return query select 'pending'::text, null::jsonb, false;
  end if;
end;
$$;

create or replace function public.usda_cache_store(
  p_cache_key text,
  p_query text,
  p_data_types text[],
  p_payload jsonb,
  p_is_empty boolean,
  p_ttl_seconds bigint
)
returns void
language sql
security definer
set search_path = public
as $$
  insert into public.usda_search_cache
    (cache_key, normalized_query, data_types, state, payload_json, is_empty,
     fetched_at, expires_at, pending_until, updated_at)
  values
    (p_cache_key, p_query, p_data_types, 'ready', p_payload, p_is_empty,
     now(), now() + make_interval(secs => p_ttl_seconds::double precision), null, now())
  on conflict (cache_key) do update set
    normalized_query = excluded.normalized_query,
    data_types = excluded.data_types,
    state = 'ready',
    payload_json = excluded.payload_json,
    is_empty = excluded.is_empty,
    fetched_at = excluded.fetched_at,
    expires_at = excluded.expires_at,
    pending_until = null,
    updated_at = now();
$$;

create or replace function public.usda_cache_release(p_cache_key text)
returns void
language sql
security definer
set search_path = public
as $$
  delete from public.usda_search_cache
  where cache_key = p_cache_key and state = 'pending';
$$;

-- Atomic fixed-window per-user limit (default 60 uncached upstream lookups/hour).
create or replace function public.usda_consume_lookup(
  p_user_id uuid,
  p_limit integer default 60,
  p_window_seconds integer default 3600
)
returns table (allowed boolean, remaining integer, retry_after_seconds integer)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_now timestamptz := now();
  v_window_epoch bigint := floor(extract(epoch from v_now) / p_window_seconds)::bigint;
  v_window_start timestamptz := to_timestamp((v_window_epoch * p_window_seconds)::double precision);
  v_next_window timestamptz := to_timestamp(((v_window_epoch + 1) * p_window_seconds)::double precision);
  v_count integer;
begin
  insert into public.usda_rate_limits (user_id, window_start, count)
  values (p_user_id, v_window_start, 1)
  on conflict (user_id, window_start) do update
    set count = public.usda_rate_limits.count + 1
    where public.usda_rate_limits.count < p_limit
  returning public.usda_rate_limits.count into v_count;

  if found then
    return query select true, greatest(p_limit - v_count, 0), 0;
  else
    return query select false, 0,
      greatest(1, ceil(extract(epoch from (v_next_window - v_now)))::integer);
  end if;
end;
$$;

revoke all on function public.usda_cache_claim(text, text, text[], integer) from public, anon, authenticated;
revoke all on function public.usda_cache_store(text, text, text[], jsonb, boolean, bigint) from public, anon, authenticated;
revoke all on function public.usda_cache_release(text) from public, anon, authenticated;
revoke all on function public.usda_consume_lookup(uuid, integer, integer) from public, anon, authenticated;
grant execute on function public.usda_cache_claim(text, text, text[], integer) to service_role;
grant execute on function public.usda_cache_store(text, text, text[], jsonb, boolean, bigint) to service_role;
grant execute on function public.usda_cache_release(text) to service_role;
grant execute on function public.usda_consume_lookup(uuid, integer, integer) to service_role;

-- Remove previously synced personal USDA keys. Personal keys are local-only.
do $$
begin
  if to_regclass('public.user_settings') is not null then
    execute 'update public.user_settings
             set settings = settings - ''usdaApiKey''
             where settings ? ''usdaApiKey''';
  end if;
end $$;
