import { Pool } from 'pg';

/* ------------------------------------------------------------------ */
/* Persistencia en PostgreSQL (documentos JSONB por colección)          */
/* ------------------------------------------------------------------ */

interface RegisteredStore {
  get: () => unknown;
  set: (data: unknown) => void;
}

const registry = new Map<string, RegisteredStore>();
let pool: Pool | null = null;
let connected = false;
let initPromise: Promise<void> | null = null;
let saveQueue: Promise<void> = Promise.resolve();
const pendingTimers = new Map<string, NodeJS.Timeout>();

const stats = {
  loaded: 0,
  saves: 0,
  errors: 0,
  lastSaveAt: null as string | null,
  lastSaveMs: null as number | null,
  lastError: null as string | null,
};

export function registerStore(name: string, store: RegisteredStore): void {
  registry.set(name, store);
}

export function saveRegistered(name: string): void {
  if (!connected || !pool) return;
  const existingTimer = pendingTimers.get(name);
  if (existingTimer) clearTimeout(existingTimer);
  const debounce = Math.max(0, Number(process.env.DB_SAVE_DEBOUNCE_MS ?? 30));
  if (debounce === 0) {
    enqueueSave(name);
    return;
  }
  const timer = setTimeout(() => {
    pendingTimers.delete(name);
    enqueueSave(name);
  }, debounce);
  timer.unref?.();
  pendingTimers.set(name, timer);
}

function enqueueSave(name: string): void {
  if (!pool || !connected) return;
  saveQueue = saveQueue
    .then(async () => {
      if (!pool) return;
      const def = registry.get(name);
      if (!def) return;
      const payload = JSON.stringify(def.get());
      const started = Date.now();
      await pool.query(
        `INSERT INTO updata_documents(name, data, updated_at)
         VALUES ($1, $2::jsonb, now())
         ON CONFLICT (name) DO UPDATE SET data = EXCLUDED.data, updated_at = now()`,
        [name, payload],
      );
      stats.saves += 1;
      stats.lastSaveAt = new Date().toISOString();
      stats.lastSaveMs = Date.now() - started;
    })
    .catch((error: unknown) => {
      stats.errors += 1;
      stats.lastError = error instanceof Error ? error.message : String(error);
      console.warn(`[db] error guardando colección ${name}:`, stats.lastError);
    });
}

async function saveNow(name: string): Promise<void> {
  if (!pool) return;
  const def = registry.get(name);
  if (!def) return;
  const payload = JSON.stringify(def.get());
  await pool.query(
    `INSERT INTO updata_documents(name, data, updated_at)
     VALUES ($1, $2::jsonb, now())
     ON CONFLICT (name) DO UPDATE SET data = EXCLUDED.data, updated_at = now()`,
    [name, payload],
  );
  stats.saves += 1;
  stats.lastSaveAt = new Date().toISOString();
}

export async function initPersistence(): Promise<void> {
  if (initPromise) return initPromise;
  initPromise = (async () => {
    const url = (process.env.DATABASE_URL || '').trim();
    if (!url) {
      console.log('  Base de datos: PostgreSQL no configurado (usando archivos JSON locales)');
      return;
    }
    const candidate = new Pool({
      connectionString: url,
      max: Math.min(20, Math.max(2, Number(process.env.DB_POOL_MAX || 8))),
      connectionTimeoutMillis: 5000,
      idleTimeoutMillis: 30_000,
    });
    try {
      await candidate.query('SELECT 1');
      await candidate.query(`
        CREATE TABLE IF NOT EXISTS updata_documents (
          name TEXT PRIMARY KEY,
          data JSONB NOT NULL,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )
      `);
      pool = candidate;
      connected = true;
      console.log('  Base de datos: PostgreSQL conectada');
    } catch (error) {
      console.warn('[db] no se pudo conectar a PostgreSQL; se usan archivos JSON locales:', error instanceof Error ? error.message : error);
      await candidate.end().catch(() => undefined);
      return;
    }

    for (const [name, def] of registry) {
      try {
        const result = await pool.query<{ data: unknown }>('SELECT data FROM updata_documents WHERE name = $1', [name]);
        if (result.rows.length > 0) {
          def.set(result.rows[0].data);
          stats.loaded += 1;
        } else {
          await saveNow(name);
        }
      } catch (error) {
        stats.errors += 1;
        stats.lastError = error instanceof Error ? error.message : String(error);
        console.warn(`[db] no se pudo inicializar la colección ${name}:`, stats.lastError);
      }
    }
    console.log(`  Base de datos: ${registry.size} colecciones cargadas desde PostgreSQL (${stats.loaded} con datos)`);
  })();
  return initPromise;
}

export async function flushPersistence(): Promise<void> {
  for (const [name, timer] of pendingTimers) {
    clearTimeout(timer);
    pendingTimers.delete(name);
    enqueueSave(name);
  }
  await saveQueue;
}

export async function closePersistence(): Promise<void> {
  await flushPersistence();
  if (pool) {
    await pool.end().catch(() => undefined);
    pool = null;
  }
  connected = false;
}

export function persistenceStatus() {
  return {
    configured: Boolean((process.env.DATABASE_URL || '').trim()),
    connected,
    stores: [...registry.keys()].sort(),
    ...stats,
  };
}

export async function queryDb<T extends Record<string, unknown> = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
  if (!pool) throw new Error('PostgreSQL no está conectado');
  const result = await pool.query<T>(sql, params);
  return result.rows;
}
