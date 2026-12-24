import { createClient } from 'redis';

/* ------------------------------------------------------------------ */
/* Caché L2 en Redis para respuestas de la fuente / API                 */
/* ------------------------------------------------------------------ */

// El cliente de node-redis infiere tipos genéricos complejos según la configuración.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let client: any = null;
let connected = false;
let initPromise: Promise<void> | null = null;

const stats = {
  hits: 0,
  misses: 0,
  sets: 0,
  errors: 0,
  lastError: null as string | null,
  lastErrorAt: null as string | null,
};

function noteError(prefix: string, error: unknown): void {
  stats.errors += 1;
  stats.lastError = `${prefix}: ${error instanceof Error ? error.message : String(error)}`;
  stats.lastErrorAt = new Date().toISOString();
}

export async function initRedis(): Promise<void> {
  if (initPromise) return initPromise;
  initPromise = (async () => {
    const url = (process.env.REDIS_URL || '').trim();
    if (!url) {
      console.log('  Caché L2: Redis no configurado (solo caché en memoria)');
      return;
    }
    const candidate = createClient({
      url,
      socket: {
        connectTimeout: 3000,
        reconnectStrategy: (retries: number) => (retries > 3 ? false : Math.min(retries * 250, 1000)),
      },
    });
    candidate.on('error', (error: unknown) => noteError('redis', error));
    candidate.on('end', () => {
      connected = false;
    });
    try {
      await candidate.connect();
      client = candidate;
      connected = true;
      console.log('  Caché L2: Redis conectada');
    } catch (error) {
      noteError('conexión', error);
      console.warn('[cache] no se pudo conectar a Redis; se usa solo caché en memoria:', error instanceof Error ? error.message : error);
      await candidate.disconnect().catch(() => undefined);
      client = null;
      connected = false;
    }
  })();
  return initPromise;
}

export async function redisGet<T = unknown>(key: string): Promise<{ hit: true; value: T } | { hit: false }> {
  if (!connected || !client) return { hit: false };
  try {
    const raw = await client.get(key);
    if (raw === null) {
      stats.misses += 1;
      return { hit: false };
    }
    stats.hits += 1;
    return { hit: true, value: JSON.parse(raw) as T };
  } catch (error) {
    noteError('get', error);
    return { hit: false };
  }
}

export async function redisSet(key: string, value: unknown, ttlMs: number): Promise<void> {
  if (!connected || !client) return;
  try {
    const ttl = Math.max(1000, Math.round(ttlMs));
    await client.set(key, JSON.stringify(value), { PX: ttl });
    stats.sets += 1;
  } catch (error) {
    noteError('set', error);
  }
}

export async function redisDel(key: string): Promise<void> {
  if (!connected || !client) return;
  try {
    await client.del(key);
  } catch (error) {
    noteError('del', error);
  }
}

export async function closeRedis(): Promise<void> {
  if (client) {
    try {
      await client.quit();
    } catch {
      // se cierra de todos modos
    }
    client = null;
  }
  connected = false;
}

export function redisStatus() {
  return {
    configured: Boolean((process.env.REDIS_URL || '').trim()),
    connected,
    ...stats,
  };
}
