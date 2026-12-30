import Database from '@tauri-apps/plugin-sql';
import type { FoodEntry, Settings, MacroTargets, ConfirmationMode } from '../types';
import { supabase } from './supabaseClient';
import {
  normalizeAiSettings,
  normalizeGeminiModel,
  normalizeGroqModel,
} from './ai';
import { DEFAULT_SETTINGS } from './defaults';
import { toSyncPayload } from './settingsSync';
import { deriveDarkPalette, migrateThemeMode, normalizeThemeMode, normalizeThemePreset } from './theme';
import { normalizeFoodProfile, selectOwnedFoodProfile } from './preferences';
import { inferMealType, normalizeMealType } from './mealType';
import {
  DEFAULT_PINNED_MICRONUTRIENTS,
  normalizeMicronutrientKeyList,
  normalizeMicronutrientTargets,
  normalizeMicronutrients,
} from './micronutrients';
import type { BarcodeProduct } from './barcode';
import type { CacheRecord, ResolutionCache } from './nutrition/types';

const DB_URL = 'sqlite:spoons-and-forks.db';

let _db: Database | null = null;
let _dbLock: Promise<void> = Promise.resolve();

function withDbLock<T>(fn: () => T | Promise<T>): Promise<T> {
  const run = _dbLock.then(fn, fn);
  _dbLock = run.then(() => {}, () => {});
  return run;
}

export async function getDb(): Promise<Database> {
  if (_db) return _db;
  _db = await Database.load(DB_URL);
  await migrate(_db);
  return _db;
}

async function migrate(db: Database): Promise<void> {
  await db.execute(`
    CREATE TABLE IF NOT EXISTS entries (
      id          TEXT PRIMARY KEY,
      timestamp   INTEGER NOT NULL,
      description TEXT NOT NULL,
      calories    REAL NOT NULL,
      protein     REAL NOT NULL,
      carbs       REAL NOT NULL,
      fat         REAL NOT NULL
    )
  `);
  await db.execute(`CREATE INDEX IF NOT EXISTS idx_entries_ts ON entries(timestamp)`);

  // Older databases have no meal type. Add it and infer a starting value so
  // every existing entry keeps a sensible one.
  try {
    await db.execute(`ALTER TABLE entries ADD COLUMN meal_type TEXT NOT NULL DEFAULT 'snack'`);
    const rows = await db.select<{ id: string; timestamp: number }[]>(
      `SELECT id, timestamp FROM entries`
    );
    for (const row of rows) {
      await db.execute(
        `UPDATE entries SET meal_type = $1 WHERE id = $2`,
        [inferMealType(Number(row.timestamp)), row.id]
      );
    }
  } catch {
    // Column already present: nothing to backfill.
  }

  await db.execute(`
    CREATE TABLE IF NOT EXISTS settings (
      key   TEXT PRIMARY KEY,
      value TEXT NOT NULL
    )
  `);

  // Remove legacy personal USDA keys; lookups now always use the shared proxy.
  await db.execute(`DELETE FROM settings WHERE key = 'usdaApiKey'`);

  // Barcode provenance columns (nullable; old rows stay NULL). Each ALTER is
  // attempted independently — a duplicate-column error means it exists.
  for (const [column, type] of [
    ['barcode', 'TEXT'],
    ['nutrition_source', 'TEXT'],
    ['nutrition_basis', 'TEXT'],
    ['consumed_amount', 'REAL'],
    ['confidence', 'TEXT'],
    ['source_name', 'TEXT'],
    ['source_url', 'TEXT'],
    ['resolution_method', 'TEXT'],
    ['evidence_json', 'TEXT'],
    ['micronutrients_json', 'TEXT'],
  ] as const) {
    try {
      await db.execute(`ALTER TABLE entries ADD COLUMN ${column} ${type}`);
    } catch { /* column already present */ }
  }

  await db.execute(`
    CREATE TABLE IF NOT EXISTS cached_products (
      barcode          TEXT PRIMARY KEY,
      product_name     TEXT NOT NULL,
      brand            TEXT,
      image_url        TEXT,
      serving_size     TEXT,
      nutrition_json   TEXT NOT NULL,
      ingredients      TEXT,
      source           TEXT NOT NULL,
      source_updated_at INTEGER,
      cached_at        INTEGER NOT NULL
    )
  `);

  await db.execute(`
    CREATE TABLE IF NOT EXISTS nutrition_cache (
      cache_key    TEXT PRIMARY KEY,
      payload_json TEXT NOT NULL,
      source_type  TEXT NOT NULL,
      fetched_at   INTEGER NOT NULL,
      expires_at   INTEGER NOT NULL
    )
  `);

  // Personal dietary profiles, isolated per local owner/account id.
  await db.execute(`
    CREATE TABLE IF NOT EXISTS food_profiles (
      owner_id     TEXT PRIMARY KEY,
      profile_json TEXT NOT NULL,
      updated_at   INTEGER NOT NULL
    )
  `);
}

async function activeOwnerId(): Promise<string> {
  try {
    // getSession reads the cached session and works offline; getUser needs network.
    const { data } = await supabase.auth.getSession();
    return data.session?.user?.id || 'local';
  } catch {
    return 'local';
  }
}

const SETTINGS_DEFAULTS: Settings = DEFAULT_SETTINGS;

function normalizeConfirmationMode(value: unknown): ConfirmationMode {
  return value === 'always' || value === 'auto_estimates' ? value : 'smart';
}

const LEGACY_PALETTE = {
  accentColor: '#5865F2',
  bgColor: '#202225',
  cardColor: '#2f3136',
  fontColor: '#dcddde',
};

const COASTAL_PALETTE = {
  accentColor: '#78952D',
  bgColor: '#FFFFFF',
  cardColor: '#FFFDF7',
  fontColor: '#25345B',
};

export async function loadSettings(ownerOverride?: string): Promise<Settings> {
  return withDbLock(async () => {
    const db = await getDb();
    const ownerId = ownerOverride ?? await activeOwnerId();
    const rows = await db.select<{ key: string; value: string }[]>(
      `SELECT key, value FROM settings`
    );
    if (rows.length === 0) {
      const initial = { ...SETTINGS_DEFAULTS, profileOwnerId: ownerId };
      await saveSettingsRaw(db, initial);
      return initial;
    }
    const obj: Record<string, unknown> = {};
    for (const { key, value } of rows) {
      try { obj[key] = JSON.parse(value); } catch {}
    }
    const legacyPaletteIsUntouched = Object.entries(LEGACY_PALETTE).every(
      ([key, value]) => obj[key] === value
    );
    // The previous release shipped `light` as the default. Move those installs
    // to System once; the marker keeps a later explicit Light choice intact.
    const themeMigrated = obj.themeModeSystemMigrated === true;
    const theme = migrateThemeMode(obj.themeMode, themeMigrated);
    const profileRows = await db.select<{ profile_json: string }[]>(
      `SELECT profile_json FROM food_profiles WHERE owner_id = $1`, [ownerId]
    );
    let storedProfile: unknown;
    if (profileRows[0]) {
      try { storedProfile = JSON.parse(profileRows[0].profile_json); } catch {}
    }
    const owned = selectOwnedFoodProfile(ownerId, storedProfile, obj.profileOwnerId, obj.foodProfile);
    const resolved = {
      ...SETTINGS_DEFAULTS,
      ...obj,
      foodProfile: owned.foodProfile,
      profileOwnerId: owned.profileOwnerId,
      themePreset: normalizeThemePreset(obj.themePreset),
      themeMode: theme.mode,
      ...(legacyPaletteIsUntouched ? COASTAL_PALETTE : {}),
      // Earlier coastal builds used parchment; the paper is now white.
      ...(obj.bgColor === '#F5F0E5' ? { bgColor: '#FFFFFF' } : {}),
      targets: { ...SETTINGS_DEFAULTS.targets, ...(obj.targets as Partial<MacroTargets> | undefined) },
      confirmationMode: normalizeConfirmationMode(obj.confirmationMode),
      micronutrientTargets: normalizeMicronutrientTargets(obj.micronutrientTargets),
      micronutrientPinned: obj.micronutrientPinned === undefined
        ? [...DEFAULT_PINNED_MICRONUTRIENTS]
        : normalizeMicronutrientKeyList(obj.micronutrientPinned),
      micronutrientDisabled: normalizeMicronutrientKeyList(obj.micronutrientDisabled),
      ...normalizeAiSettings(obj as Partial<Settings>),
    } as Settings;

    // Older installs have no dark palette stored; seed one from their light colours.
    const seed = deriveDarkPalette(resolved);
    const complete: Settings = {
      ...resolved,
      darkAccentColor: typeof obj.darkAccentColor === 'string' ? obj.darkAccentColor : seed.darkAccentColor,
      darkBgColor: typeof obj.darkBgColor === 'string' ? obj.darkBgColor : seed.darkBgColor,
      darkCardColor: typeof obj.darkCardColor === 'string' ? obj.darkCardColor : seed.darkCardColor,
      darkFontColor: typeof obj.darkFontColor === 'string' ? obj.darkFontColor : seed.darkFontColor,
    };

    // Move users on the untouched original palette to the new look, but retain custom palettes.
    if (legacyPaletteIsUntouched || theme.needsSave) await saveSettingsRaw(db, complete);
    if (!themeMigrated) {
      await db.execute(
        `INSERT INTO settings(key,value) VALUES($1,$2)
         ON CONFLICT(key) DO UPDATE SET value=excluded.value`,
        ['themeModeSystemMigrated', JSON.stringify(true)]
      );
    }
    return complete;
  });
}

async function saveSettingsRaw(db: Database, s: Settings): Promise<void> {
  const pairs: [string, unknown][] = [
    ['themePreset', normalizeThemePreset(s.themePreset)],
    ['accentColor', s.accentColor],
    ['bgColor', s.bgColor],
    ['cardColor', s.cardColor],
    ['fontColor', s.fontColor],
    ['dayStartHour', s.dayStartHour],
    ['aiProvider', s.aiProvider === 'gemini' ? 'gemini' : 'groq'],
    ['groqApiKey', s.groqApiKey],
    ['groqModel', normalizeGroqModel(s.groqModel)],
    ['geminiApiKey', s.geminiApiKey],
    ['geminiModel', normalizeGeminiModel(s.geminiModel)],
    ['targets', s.targets],
    ['confirmationMode', normalizeConfirmationMode(s.confirmationMode)],
    ['micronutrientTargets', normalizeMicronutrientTargets(s.micronutrientTargets)],
    ['micronutrientPinned', s.micronutrientPinned === undefined
      ? [...DEFAULT_PINNED_MICRONUTRIENTS]
      : normalizeMicronutrientKeyList(s.micronutrientPinned)],
    ['micronutrientDisabled', normalizeMicronutrientKeyList(s.micronutrientDisabled)],
    ['useSystemTheme', s.useSystemTheme],
    ['themeMode', normalizeThemeMode(s.themeMode)],
    ['darkAccentColor', s.darkAccentColor],
    ['darkBgColor', s.darkBgColor],
    ['darkCardColor', s.darkCardColor],
    ['darkFontColor', s.darkFontColor],
    ['foodProfile', s.foodProfile],
    ['profileOwnerId', s.profileOwnerId || ''],
  ];
  for (const [k, v] of pairs) {
    await db.execute(
      `INSERT INTO settings(key,value) VALUES($1,$2)
       ON CONFLICT(key) DO UPDATE SET value=excluded.value`,
      [k, JSON.stringify(v)]
    );
  }
  const ownerId = s.profileOwnerId || await activeOwnerId();
  await db.execute(
    `INSERT INTO food_profiles(owner_id, profile_json, updated_at) VALUES($1,$2,$3)
     ON CONFLICT(owner_id) DO UPDATE SET profile_json=excluded.profile_json, updated_at=excluded.updated_at`,
    [ownerId, JSON.stringify(normalizeFoodProfile(s.foodProfile)), Date.now()]
  );
}

export async function getMigrationFlag(key: string): Promise<boolean> {
  return withDbLock(async () => {
    const db = await getDb();
    const rows = await db.select<{ value: string }[]>(
      `SELECT value FROM settings WHERE key = $1`, [key]
    );
    if (rows.length === 0) return false;
    try { return JSON.parse(rows[0].value) === true; } catch { return false; }
  });
}

export async function setMigrationFlag(key: string): Promise<void> {
  await withDbLock(async () => {
    const db = await getDb();
    await db.execute(
      `INSERT INTO settings(key,value) VALUES($1,$2)
       ON CONFLICT(key) DO UPDATE SET value=excluded.value`,
      [key, JSON.stringify(true)]
    );
  });
}

export async function saveSettings(s: Settings): Promise<void> {
  await withDbLock(async () => {
    const db = await getDb();
    await saveSettingsRaw(db, s);
  });
  await pushSettingsToSupabase(s);
}

interface EntryRow {
  id: string;
  timestamp: number;
  description: string;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  meal_type?: string;
  barcode?: string | null;
  nutrition_source?: string | null;
  nutrition_basis?: string | null;
  consumed_amount?: number | null;
  confidence?: string | null;
  source_name?: string | null;
  source_url?: string | null;
  resolution_method?: string | null;
  evidence_json?: string | null;
  micronutrients_json?: string | null;
}

const CONFIDENCE_VALUES = new Set(['verified', 'strong', 'estimated', 'ambiguous']);

function strOrUndef(v: string | null | undefined): string | undefined {
  return typeof v === 'string' && v ? v : undefined;
}

function rowToEntry(r: EntryRow): FoodEntry {
  const entry: FoodEntry = {
    id: r.id,
    timestamp: Number(r.timestamp),
    description: r.description,
    calories: Number(r.calories),
    protein: Number(r.protein),
    carbs: Number(r.carbs),
    fat: Number(r.fat),
    mealType: normalizeMealType(r.meal_type, Number(r.timestamp)),
  };
  if (r.barcode) entry.barcode = r.barcode;
  if (r.nutrition_source === 'openfoodfacts' || r.nutrition_source === 'manual') {
    entry.nutritionSource = r.nutrition_source;
  }
  if (r.nutrition_basis === '100g' || r.nutrition_basis === '100ml' || r.nutrition_basis === 'serving') {
    entry.nutritionBasis = r.nutrition_basis;
  }
  if (r.consumed_amount !== null && r.consumed_amount !== undefined) {
    entry.consumedAmount = Number(r.consumed_amount);
  }
  if (r.confidence && CONFIDENCE_VALUES.has(r.confidence)) entry.confidence = r.confidence as FoodEntry['confidence'];
  const sourceName = strOrUndef(r.source_name);
  if (sourceName) entry.sourceName = sourceName;
  const sourceUrl = strOrUndef(r.source_url);
  if (sourceUrl) entry.sourceUrl = sourceUrl;
  const method = strOrUndef(r.resolution_method);
  if (method) entry.resolutionMethod = method;
  const evidence = strOrUndef(r.evidence_json);
  if (evidence) entry.evidenceJson = evidence;
  const microJson = strOrUndef(r.micronutrients_json);
  if (microJson) {
    try {
      const parsed = normalizeMicronutrients(JSON.parse(microJson));
      if (parsed) entry.micronutrients = parsed;
    } catch { /* ignore malformed micronutrient data */ }
  }
  return entry;
}

export async function loadEntries(): Promise<FoodEntry[]> {
  return withDbLock(async () => {
    const db = await getDb();
    const rows = await db.select<EntryRow[]>(
      `SELECT id, timestamp, description, calories, protein, carbs, fat, meal_type,
              barcode, nutrition_source, nutrition_basis, consumed_amount,
              confidence, source_name, source_url, resolution_method, evidence_json, micronutrients_json
       FROM entries ORDER BY timestamp DESC`
    );
    return rows.map(rowToEntry);
  });
}

export async function testSupabaseConnection(): Promise<string> {
  try {
    const { data: { user }, error: authErr } = await supabase.auth.getUser();
    if (authErr) return `AUTH ERROR: ${authErr.message}`;
    if (!user) return 'NOT SIGNED IN';

    const { data, error } = await supabase.from('entries').select('id').limit(1);
    if (error) return `TABLE ERROR: ${error.message} (code: ${error.code})`;
    return `OK — user: ${user.email}, rows: ${data?.length ?? 0}`;
  } catch (e) {
    return `NETWORK ERROR: ${e instanceof Error ? e.message : String(e)}`;
  }
}

type SyncRow = Record<string, unknown>;

const missingRemoteColumns = new Set<string>();

function missingColumnFromError(message: string): string | null {
  const patterns = [
    /Could not find the '([^']+)' column of 'entries'/i,
    /column (?:"?([a-z0-9_]+)"? of relation "entries"|entries\.([a-z0-9_]+)) does not exist/i,
    /column "([a-z0-9_]+)" does not exist/i,
  ];
  for (const pattern of patterns) {
    const match = pattern.exec(message);
    if (match) return match[1] ?? match[2] ?? null;
  }
  return null;
}

function withoutColumns(row: SyncRow, columns: Set<string>): SyncRow {
  if (columns.size === 0) return row;
  const copy = { ...row };
  for (const column of columns) delete copy[column];
  return copy;
}

/**
 * Older remote schemas may be missing individual optional columns. Drop only
 * the missing columns so meal_type and other supported fields still sync.
 */
async function upsertWithSchemaFallback(rows: SyncRow[]): Promise<{ error: { message: string; code?: string } | null; rows: SyncRow[] }> {
  let payload = rows.map(row => withoutColumns(row, missingRemoteColumns));
  let { error } = await supabase.from('entries').upsert(payload as never[], { onConflict: 'id' });
  while (error) {
    const column = missingColumnFromError(error.message);
    if (!column || missingRemoteColumns.has(column)) break;
    missingRemoteColumns.add(column);
    payload = payload.map(row => withoutColumns(row, missingRemoteColumns));
    ({ error } = await supabase.from('entries').upsert(payload as never[], { onConflict: 'id' }));
  }
  return { error, rows: payload };
}

export async function pushLocalToSupabase(): Promise<{ pushed: number; errors: string[] }> {
  try {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return { pushed: 0, errors: [] };

    const local = await loadEntries();
    const localIds = new Set(local.map(e => e.id));

    const rows: SyncRow[] = local.map(e => ({
      id: e.id,
      user_id: user.id,
      timestamp: e.timestamp,
      description: e.description,
      calories: Number(e.calories),
      protein: Number(e.protein),
      carbs: Number(e.carbs),
      fat: Number(e.fat),
      meal_type: e.mealType,
      barcode: e.barcode ?? null,
      nutrition_source: e.nutritionSource ?? null,
      nutrition_basis: e.nutritionBasis ?? null,
      consumed_amount: e.consumedAmount ?? null,
      confidence: e.confidence ?? null,
      source_name: e.sourceName ?? null,
      source_url: e.sourceUrl ?? null,
      resolution_method: e.resolutionMethod ?? null,
      evidence_json: e.evidenceJson ?? null,
      micronutrients_json: e.micronutrients ? JSON.stringify(e.micronutrients) : null,
    }));

    if (rows.length > 0) {
      const result = await upsertWithSchemaFallback(rows);
      if (result.error) {
        console.warn('[sync] pushLocalToSupabase batch failed:', result.error.message);
        const errors: string[] = [];
        let pushed = 0;
        for (const row of rows) {
          const single = await upsertWithSchemaFallback([row]);
          if (single.error) {
            errors.push(`${row.description}: ${single.error.message}`);
          } else {
            pushed++;
          }
        }
        return { pushed, errors };
      }
    }

    const { data: remote, error: fetchErr } = await supabase
      .from('entries').select('id').eq('user_id', user.id);
    if (!fetchErr && remote) {
      for (const r of remote) {
        if (!localIds.has(r.id)) {
          await supabase.from('entries').delete().eq('id', r.id);
        }
      }
    }

    return { pushed: rows.length, errors: [] };
  } catch (e) {
    console.warn('[sync] pushLocalToSupabase failed:', e);
    return { pushed: 0, errors: [e instanceof Error ? e.message : String(e)] };
  }
}

export async function syncToSupabase(entry: FoodEntry, action: 'insert' | 'update' | 'delete') {
  try {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) {
      console.warn('[sync] Not signed in, skipping sync');
      return;
    }

    if (action === 'delete') {
      const { data, error } = await supabase.from('entries').delete()
        .eq('id', entry.id)
        .select();
      if (error) {
        console.warn('[sync] Supabase delete failed:', error.message, error.code);
      } else {
        console.log(`[sync] Supabase delete OK: ${data?.length ?? 0} row(s) removed for id=${entry.id}`);
      }
    } else {
      const row: SyncRow = {
        id: entry.id,
        user_id: user.id,
        timestamp: entry.timestamp,
        description: entry.description,
        calories: Number(entry.calories),
        protein: Number(entry.protein),
        carbs: Number(entry.carbs),
        fat: Number(entry.fat),
        meal_type: entry.mealType,
        barcode: entry.barcode ?? null,
        nutrition_source: entry.nutritionSource ?? null,
        nutrition_basis: entry.nutritionBasis ?? null,
        consumed_amount: entry.consumedAmount ?? null,
        confidence: entry.confidence ?? null,
        source_name: entry.sourceName ?? null,
        source_url: entry.sourceUrl ?? null,
        resolution_method: entry.resolutionMethod ?? null,
        evidence_json: entry.evidenceJson ?? null,
        micronutrients_json: entry.micronutrients ? JSON.stringify(entry.micronutrients) : null,
      };
      const { error } = await upsertWithSchemaFallback([row]);
      if (error) console.warn('[sync] Supabase upsert failed:', error.message, error.code);
    }
  } catch (e) {
    console.warn('[sync] Supabase sync failed (local save unaffected):', e);
  }
}

export async function insertEntry(e: FoodEntry): Promise<void> {
  await withDbLock(async () => {
    const db = await getDb();
    await db.execute(
      `INSERT INTO entries(id,timestamp,description,calories,protein,carbs,fat,meal_type,barcode,nutrition_source,nutrition_basis,consumed_amount,confidence,source_name,source_url,resolution_method,evidence_json,micronutrients_json)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)`,
      [e.id, e.timestamp, e.description, e.calories, e.protein, e.carbs, e.fat, e.mealType,
       e.barcode ?? null, e.nutritionSource ?? null, e.nutritionBasis ?? null, e.consumedAmount ?? null,
       e.confidence ?? null, e.sourceName ?? null, e.sourceUrl ?? null, e.resolutionMethod ?? null, e.evidenceJson ?? null,
       e.micronutrients ? JSON.stringify(e.micronutrients) : null]
    );
  });
  await syncToSupabase(e, 'insert');
}

export async function deleteEntryById(id: string): Promise<void> {
  let entry: EntryRow[] = [];
  await withDbLock(async () => {
    const db = await getDb();
    entry = await db.select<EntryRow[]>(`SELECT * FROM entries WHERE id = $1`, [id]);
    await db.execute(`DELETE FROM entries WHERE id = $1`, [id]);
  });
  if (entry.length > 0) await syncToSupabase(rowToEntry(entry[0]), 'delete');
}

export async function updateEntryById(id: string, patch: Partial<FoodEntry>): Promise<void> {
  let entry: EntryRow[] = [];
  await withDbLock(async () => {
    const db = await getDb();
    const fields: string[] = [];
    const values: unknown[] = [];
    let i = 1;
    const columns = [
      ['description', 'description'],
      ['calories', 'calories'],
      ['protein', 'protein'],
      ['carbs', 'carbs'],
      ['fat', 'fat'],
      ['mealType', 'meal_type'],
      ['barcode', 'barcode'],
      ['nutritionSource', 'nutrition_source'],
      ['nutritionBasis', 'nutrition_basis'],
      ['consumedAmount', 'consumed_amount'],
      ['confidence', 'confidence'],
      ['sourceName', 'source_name'],
      ['sourceUrl', 'source_url'],
      ['resolutionMethod', 'resolution_method'],
      ['evidenceJson', 'evidence_json'],
      ['micronutrients', 'micronutrients_json'],
    ] as const;
    for (const [key, column] of columns) {
      if (patch[key] !== undefined) {
        fields.push(`${column} = $${i++}`);
        values.push(key === 'micronutrients' ? JSON.stringify(patch[key]) : patch[key]);
      }
    }
    if (fields.length === 0) return;
    values.push(id);
    await db.execute(
      `UPDATE entries SET ${fields.join(', ')} WHERE id = $${i}`,
      values
    );
    entry = await db.select<EntryRow[]>(`SELECT * FROM entries WHERE id = $1`, [id]);
  });
  if (entry.length > 0) await syncToSupabase(rowToEntry(entry[0]), 'update');
}

export async function pullFromSupabase(): Promise<{ pulled: number; deleted: number }> {
  try {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return { pulled: 0, deleted: 0 };

    const { data: remote, error } = await supabase
      .from('entries')
      .select('*')
      .eq('user_id', user.id);

    if (error || !remote) return { pulled: 0, deleted: 0 };

    return await withDbLock(async () => {
      const db = await getDb();
      const localRows = await db.select<EntryRow[]>(
        `SELECT id, timestamp, meal_type, barcode, nutrition_source, nutrition_basis, consumed_amount,
                confidence, source_name, source_url, resolution_method, evidence_json, micronutrients_json FROM entries`
      );
      const localById = new Map(localRows.map(row => [row.id, row]));
      const remoteIds = new Set<string>(remote.map(r => r.id));
      let pulled = 0;
      let deleted = 0;

      for (const r of remote) {
        const local = localById.get(r.id);
        // Without a remote meal_type column, the device's own choice and time
        // win; a remote value (when present) is authoritative across devices.
        const remoteType = (r as Record<string, unknown>).meal_type;
        const mealType = normalizeMealType(
          remoteType ?? local?.meal_type,
          local ? Number(local.timestamp) : Number(r.timestamp)
        );
        const timestamp = local ? Number(local.timestamp) : Number(r.timestamp);
        const remoteMicro = (r as Record<string, unknown>).micronutrients_json;
        const microJson = typeof remoteMicro === 'string'
          ? remoteMicro
          : remoteMicro != null ? JSON.stringify(remoteMicro) : local?.micronutrients_json ?? null;
        const result = await db.execute(
          `INSERT OR REPLACE INTO entries(id,timestamp,description,calories,protein,carbs,fat,meal_type,barcode,nutrition_source,nutrition_basis,consumed_amount,confidence,source_name,source_url,resolution_method,evidence_json,micronutrients_json)
           VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)`,
          [
            r.id, timestamp, r.description, r.calories, r.protein, r.carbs, r.fat,
            mealType,
            (r as Record<string, unknown>).barcode ?? local?.barcode ?? null,
            (r as Record<string, unknown>).nutrition_source ?? local?.nutrition_source ?? null,
            (r as Record<string, unknown>).nutrition_basis ?? local?.nutrition_basis ?? null,
            (r as Record<string, unknown>).consumed_amount ?? local?.consumed_amount ?? null,
            (r as Record<string, unknown>).confidence ?? local?.confidence ?? null,
            (r as Record<string, unknown>).source_name ?? local?.source_name ?? null,
            (r as Record<string, unknown>).source_url ?? local?.source_url ?? null,
            (r as Record<string, unknown>).resolution_method ?? local?.resolution_method ?? null,
            (r as Record<string, unknown>).evidence_json ?? local?.evidence_json ?? null,
            microJson,
          ]
        );
        if (result.rowsAffected > 0) pulled++;
      }

      const local = await db.select<EntryRow[]>('SELECT id FROM entries');
      for (const l of local) {
        if (!remoteIds.has(l.id)) {
          await db.execute('DELETE FROM entries WHERE id = $1', [l.id]);
          deleted++;
        }
      }

      return { pulled, deleted };
    });
  } catch (e) {
    console.warn('[sync] Supabase pull failed:', e);
    return { pulled: 0, deleted: 0 };
  }
}

export async function pushSettingsToSupabase(s: Settings): Promise<void> {
  try {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) {
      console.log('[sync] Not signed in, skipping settings push');
      return;
    }
    const { error } = await supabase.from('user_settings').upsert({
      user_id: user.id,
      settings: toSyncPayload(s),
      updated_at: new Date().toISOString(),
    }, { onConflict: 'user_id' });
    if (error) console.warn('[sync] Settings push failed:', error.message, error.code);
    else console.log('[sync] Settings pushed to Supabase');
  } catch (e) {
    console.warn('[sync] Settings push failed:', e);
  }
}

export async function pullSettingsFromSupabase(): Promise<Settings | null> {
  try {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return null;
    const { data, error } = await supabase
      .from('user_settings')
      .select('settings')
      .eq('user_id', user.id)
      .single();
    if (error) {
      console.warn('[sync] Settings pull failed:', error.message, error.code);
      return null;
    }
    if (!data) return null;
    // Older clients may have synced usdaApiKey; never apply it.
    const { usdaApiKey: _remoteUsdaKey, ...remote } = (data.settings ?? {}) as Record<string, unknown>;
    const remoteSettings = remote as unknown as Settings;
    const seed = deriveDarkPalette({ ...DEFAULT_SETTINGS, ...remoteSettings });
    return {
      ...remoteSettings,
      profileOwnerId: user.id,
      foodProfile: normalizeFoodProfile(remoteSettings.foodProfile),
      themeMode: normalizeThemeMode(remoteSettings.themeMode),
      darkAccentColor: remoteSettings.darkAccentColor || seed.darkAccentColor,
      darkBgColor: remoteSettings.darkBgColor || seed.darkBgColor,
      darkCardColor: remoteSettings.darkCardColor || seed.darkCardColor,
      darkFontColor: remoteSettings.darkFontColor || seed.darkFontColor,
      confirmationMode: normalizeConfirmationMode(remoteSettings.confirmationMode),
      micronutrientTargets: normalizeMicronutrientTargets(remoteSettings.micronutrientTargets),
      micronutrientPinned: remoteSettings.micronutrientPinned === undefined
        ? [...DEFAULT_PINNED_MICRONUTRIENTS]
        : normalizeMicronutrientKeyList(remoteSettings.micronutrientPinned),
      micronutrientDisabled: normalizeMicronutrientKeyList(remoteSettings.micronutrientDisabled),
      ...normalizeAiSettings(remoteSettings),
    };
  } catch (e) {
    console.warn('[sync] Settings pull failed:', e);
    return null;
  }
}

export async function importFromLocalStorage(): Promise<boolean> {
  let imported = false;
  const oldEntries = localStorage.getItem('nutrack-log');
  if (oldEntries) {
    try {
      const parsed = JSON.parse(oldEntries) as FoodEntry[];
      if (Array.isArray(parsed) && parsed.length > 0) {
        await withDbLock(async () => {
          const db = await getDb();
          for (const e of parsed) {
            await db.execute(
              `INSERT OR IGNORE INTO entries(id,timestamp,description,calories,protein,carbs,fat,meal_type)
               VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,
              [
                e.id, e.timestamp, e.description, e.calories, e.protein, e.carbs, e.fat,
                normalizeMealType((e as FoodEntry).mealType, Number(e.timestamp)),
              ]
            );
          }
        });
        imported = true;
      }
    } catch (e) {
      console.error('Failed to import entries from localStorage', e);
    }
    localStorage.removeItem('nutrack-log');
  }

  const oldSettings = localStorage.getItem('spoons-and-forks-settings');
  if (oldSettings) {
    try {
      const parsed = JSON.parse(oldSettings) as Partial<Settings>;
      const current = await loadSettings();
      await saveSettings({ ...current, ...parsed, targets: { ...current.targets, ...(parsed.targets ?? {}) } });
      imported = true;
    } catch (e) {
      console.error('Failed to import settings from localStorage', e);
    }
    localStorage.removeItem('spoons-and-forks-settings');
  }
  return imported;
}

// --- Barcode product cache (Open Food Facts) ---

interface CachedProductRow {
  nutrition_json: string;
  cached_at: number;
}

export async function getCachedProduct(barcode: string): Promise<BarcodeProduct | null> {
  return withDbLock(async () => {
    const db = await getDb();
    const rows = await db.select<CachedProductRow[]>(
      `SELECT nutrition_json, cached_at FROM cached_products WHERE barcode = $1`, [barcode]
    );
    if (rows.length === 0) return null;
    try { return JSON.parse(rows[0].nutrition_json) as BarcodeProduct; } catch { return null; }
  });
}

export async function getCachedProductAt(barcode: string): Promise<number | null> {
  return withDbLock(async () => {
    const db = await getDb();
    const rows = await db.select<{ cached_at: number }[]>(
      `SELECT cached_at FROM cached_products WHERE barcode = $1`, [barcode]
    );
    return rows.length ? Number(rows[0].cached_at) : null;
  });
}

interface CachedNutritionRow {
  payload_json: string;
  source_type: string;
  fetched_at: number;
  expires_at: number;
}

/** SQLite-backed resolution cache for all food categories (text and barcode). */
export const resolutionCache: ResolutionCache = {
  async get(key: string): Promise<CacheRecord | null> {
    return withDbLock(async () => {
      const db = await getDb();
      const rows = await db.select<CachedNutritionRow[]>(
        `SELECT payload_json, source_type, fetched_at, expires_at FROM nutrition_cache WHERE cache_key = $1`,
        [key]
      );
      if (rows.length === 0) return null;
      try {
        const resolution = JSON.parse(rows[0].payload_json);
        return {
          key,
          resolution,
          sourceType: rows[0].source_type as CacheRecord['sourceType'],
          fetchedAt: Number(rows[0].fetched_at),
          expiresAt: Number(rows[0].expires_at),
        };
      } catch {
        return null;
      }
    });
  },
  async put(record: CacheRecord): Promise<void> {
    await withDbLock(async () => {
      const db = await getDb();
      await db.execute(
        `INSERT INTO nutrition_cache(cache_key, payload_json, source_type, fetched_at, expires_at)
         VALUES($1,$2,$3,$4,$5)
         ON CONFLICT(cache_key) DO UPDATE SET
           payload_json=excluded.payload_json, source_type=excluded.source_type,
           fetched_at=excluded.fetched_at, expires_at=excluded.expires_at`,
        [record.key, JSON.stringify(record.resolution), record.sourceType, record.fetchedAt, record.expiresAt]
      );
    });
  },
};

export async function putCachedProduct(p: BarcodeProduct): Promise<void> {
  await withDbLock(async () => {
    const db = await getDb();
    await db.execute(
      `INSERT INTO cached_products(barcode,product_name,brand,image_url,serving_size,nutrition_json,ingredients,source,source_updated_at,cached_at)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       ON CONFLICT(barcode) DO UPDATE SET
         product_name=excluded.product_name, brand=excluded.brand, image_url=excluded.image_url,
         serving_size=excluded.serving_size, nutrition_json=excluded.nutrition_json,
         ingredients=excluded.ingredients, source=excluded.source,
         source_updated_at=excluded.source_updated_at, cached_at=excluded.cached_at`,
      [p.barcode, p.name, p.brand ?? null, p.imageUrl ?? null, p.servingSize ?? null,
       JSON.stringify(p), p.ingredients ?? null, p.source, null, Date.now()]
    );
  });
}

export interface LocalCacheStats {
  barcodeCount: number;
  resolutionCount: number;
  expiredResolutionCount: number;
}

export async function getLocalCacheStats(): Promise<LocalCacheStats> {
  return withDbLock(async () => {
    const db = await getDb();
    const now = Date.now();
    const barcodeRows = await db.select<{ count: number }[]>(
      `SELECT COUNT(*) AS count FROM cached_products`
    );
    const resolutionRows = await db.select<{ total: number; expired: number | null }[]>(
      `SELECT COUNT(*) AS total,
              SUM(CASE WHEN expires_at <= $1 THEN 1 ELSE 0 END) AS expired
       FROM nutrition_cache`,
      [now]
    );
    return {
      barcodeCount: Number(barcodeRows[0]?.count ?? 0),
      resolutionCount: Number(resolutionRows[0]?.total ?? 0),
      expiredResolutionCount: Number(resolutionRows[0]?.expired ?? 0),
    };
  });
}

export async function clearExpiredNutritionCache(): Promise<number> {
  return withDbLock(async () => {
    const db = await getDb();
    const res = await db.execute(
      `DELETE FROM nutrition_cache WHERE expires_at <= $1`,
      [Date.now()]
    );
    return res.rowsAffected ?? 0;
  });
}

export async function clearAllLocalCache(): Promise<void> {
  await withDbLock(async () => {
    const db = await getDb();
    await db.execute(`DELETE FROM cached_products`);
    await db.execute(`DELETE FROM nutrition_cache`);
  });
}
