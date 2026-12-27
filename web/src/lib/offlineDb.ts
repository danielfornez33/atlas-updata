/**
 * Almacenamiento local del módulo de campo.
 * - IndexedDB con dos almacenes: `kv` (cartera y metadatos) y `queue` (cola de sync).
 * - Cifrado AES-GCM con WebCrypto cuando el navegador lo permite (HTTPS/localhost).
 * - Si WebCrypto no está disponible se usa codificación base64 marcada como `raw.`
 *   para no bloquear la operación; la UI lo advierte al usuario.
 */

const DB_NAME = 'atlas-field';
const DB_VERSION = 1;
const KV_STORE = 'kv';
const QUEUE_STORE = 'queue';
const CRYPTO_KEY_SLOT = 'meta:crypto-key';

export interface QueueRecord {
  id: string;
  createdAt: number;
  sealed: string;
}

interface StoredQueueRecord extends QueueRecord {
  /* clave fuera de línea */
}

const memKv = new Map<string, string>();
const memQueue = new Map<string, StoredQueueRecord>();
let dbPromise: Promise<IDBDatabase | null> | null = null;
let usingMemory = false;
let cryptoAvailable = true;

function openDb(): Promise<IDBDatabase | null> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    try {
      if (typeof indexedDB === 'undefined') {
        usingMemory = true;
        resolve(null);
        return;
      }
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(KV_STORE)) db.createObjectStore(KV_STORE);
        if (!db.objectStoreNames.contains(QUEUE_STORE)) db.createObjectStore(QUEUE_STORE, { keyPath: 'id' });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => {
        usingMemory = true;
        resolve(null);
      };
      request.onblocked = () => {
        usingMemory = true;
        resolve(null);
      };
    } catch {
      usingMemory = true;
      resolve(null);
    }
  });
  return dbPromise;
}

function idbRequest<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB error'));
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction error'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction abort'));
  });
}

/* --------------------------- Cifrado local -------------------------- */

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64ToBytes(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer as ArrayBuffer;
}

function subtleCrypto(): SubtleCrypto | null {
  try {
    if (typeof crypto !== 'undefined' && crypto.subtle) return crypto.subtle;
  } catch {
    // contexto no seguro
  }
  return null;
}

async function readRawKv(key: string): Promise<string | null> {
  const db = await openDb();
  if (!db) return memKv.get(key) ?? null;
  try {
    const tx = db.transaction(KV_STORE, 'readonly');
    const result = await idbRequest(tx.objectStore(KV_STORE).get(key));
    return typeof result === 'string' ? result : null;
  } catch {
    usingMemory = true;
    return memKv.get(key) ?? null;
  }
}

async function writeRawKv(key: string, value: string): Promise<void> {
  memKv.set(key, value);
  const db = await openDb();
  if (!db) return;
  try {
    const tx = db.transaction(KV_STORE, 'readwrite');
    tx.objectStore(KV_STORE).put(value, key);
    await txDone(tx);
  } catch {
    usingMemory = true;
  }
}

let keyPromise: Promise<CryptoKey | null> | null = null;

async function getCryptoKey(): Promise<CryptoKey | null> {
  if (keyPromise) return keyPromise;
  keyPromise = (async () => {
    const subtle = subtleCrypto();
    if (!subtle) {
      cryptoAvailable = false;
      return null;
    }
    try {
      let raw = await readRawKv(CRYPTO_KEY_SLOT);
      if (!raw) {
        const generated = await subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
        const exported = new Uint8Array(await subtle.exportKey('raw', generated));
        raw = bytesToBase64(exported);
        await writeRawKv(CRYPTO_KEY_SLOT, raw);
      }
      return await subtle.importKey('raw', toArrayBuffer(base64ToBytes(raw)), { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
    } catch {
      cryptoAvailable = false;
      return null;
    }
  })();
  return keyPromise;
}

export async function sealJson(value: unknown): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  const subtle = subtleCrypto();
  if (subtle) {
    const key = await getCryptoKey();
    if (key) {
      try {
        const iv = crypto.getRandomValues(new Uint8Array(12));
        const cipher = new Uint8Array(
          await subtle.encrypt({ name: 'AES-GCM', iv: toArrayBuffer(iv) }, key, toArrayBuffer(bytes)),
        );
        return `aes.${bytesToBase64(iv)}.${bytesToBase64(cipher)}`;
      } catch {
        cryptoAvailable = false;
      }
    }
  }
  return `raw.${bytesToBase64(bytes)}`;
}

export async function openJson<T = unknown>(sealed: string): Promise<T | null> {
  try {
    if (sealed.startsWith('raw.')) {
      const bytes = base64ToBytes(sealed.slice(4));
      return JSON.parse(new TextDecoder().decode(bytes)) as T;
    }
    if (sealed.startsWith('aes.')) {
      const [, ivB64, cipherB64] = sealed.split('.');
      const subtle = subtleCrypto();
      const key = await getCryptoKey();
      if (!subtle || !key) return null;
      const iv = base64ToBytes(ivB64);
      const cipher = base64ToBytes(cipherB64);
      const plain = await subtle.decrypt(
        { name: 'AES-GCM', iv: toArrayBuffer(iv) },
        key,
        toArrayBuffer(cipher),
      );
      return JSON.parse(new TextDecoder().decode(new Uint8Array(plain))) as T;
    }
  } catch {
    return null;
  }
  return null;
}

export function isEncryptionAvailable(): boolean {
  return cryptoAvailable && subtleCrypto() !== null;
}

export function isUsingMemoryFallback(): boolean {
  return usingMemory;
}

/* --------------------------- API de bóveda -------------------------- */

export async function vaultGet<T>(key: string): Promise<T | null> {
  const raw = await readRawKv(key);
  if (!raw) return null;
  return openJson<T>(raw);
}

export async function vaultSet(key: string, value: unknown): Promise<void> {
  const sealed = await sealJson(value);
  await writeRawKv(key, sealed);
}

export async function vaultDelete(key: string): Promise<void> {
  memKv.delete(key);
  const db = await openDb();
  if (!db) return;
  try {
    const tx = db.transaction(KV_STORE, 'readwrite');
    tx.objectStore(KV_STORE).delete(key);
    await txDone(tx);
  } catch {
    usingMemory = true;
  }
}

export async function vaultClearAll(): Promise<void> {
  memKv.clear();
  memQueue.clear();
  const db = await openDb();
  if (!db) return;
  try {
    const tx = db.transaction([KV_STORE, QUEUE_STORE], 'readwrite');
    tx.objectStore(KV_STORE).clear();
    tx.objectStore(QUEUE_STORE).clear();
    await txDone(tx);
  } catch {
    usingMemory = true;
  }
}

/* ------------------------- Cola cifrada de sync ---------------------- */

export async function queueList(): Promise<QueueRecord[]> {
  const db = await openDb();
  if (!db) return [...memQueue.values()].sort((a, b) => a.createdAt - b.createdAt);
  try {
    const tx = db.transaction(QUEUE_STORE, 'readonly');
    const rows = (await idbRequest(tx.objectStore(QUEUE_STORE).getAll())) as StoredQueueRecord[];
    return rows.sort((a, b) => a.createdAt - b.createdAt);
  } catch {
    usingMemory = true;
    return [...memQueue.values()].sort((a, b) => a.createdAt - b.createdAt);
  }
}

export async function queuePut(record: QueueRecord): Promise<void> {
  memQueue.set(record.id, record);
  const db = await openDb();
  if (!db) return;
  try {
    const tx = db.transaction(QUEUE_STORE, 'readwrite');
    tx.objectStore(QUEUE_STORE).put(record);
    await txDone(tx);
  } catch {
    usingMemory = true;
  }
}

export async function queueDelete(id: string): Promise<void> {
  memQueue.delete(id);
  const db = await openDb();
  if (!db) return;
  try {
    const tx = db.transaction(QUEUE_STORE, 'readwrite');
    tx.objectStore(QUEUE_STORE).delete(id);
    await txDone(tx);
  } catch {
    usingMemory = true;
  }
}

export async function queueClear(): Promise<void> {
  memQueue.clear();
  const db = await openDb();
  if (!db) return;
  try {
    const tx = db.transaction(QUEUE_STORE, 'readwrite');
    tx.objectStore(QUEUE_STORE).clear();
    await txDone(tx);
  } catch {
    usingMemory = true;
  }
}

/* ---------------------------- Claves lógicas ------------------------ */

export const VAULT_KEYS = {
  bootstrap: 'field:bootstrap:v1',
  draftVisit: 'field:draft-visit:v1',
  lastSync: 'field:last-sync:v1',
  salesDocs: 'sales:documents:v1',
  sellerToday: 'seller:today:v1',
} as const;
