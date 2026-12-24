import { AsyncLocalStorage } from 'node:async_hooks';

/* ------------------------------------------------------------------ */
/* Contexto de organización (tenant) por petición asíncrona             */
/* ------------------------------------------------------------------ */

const storage = new AsyncLocalStorage<string>();
const FALLBACK_TENANT = 'tnt_default';

export function runWithTenant<T>(tenantId: string, fn: () => T): T {
  const value = tenantId?.trim() || FALLBACK_TENANT;
  return storage.run(value, fn);
}

export function currentTenantId(): string {
  return storage.getStore() || FALLBACK_TENANT;
}
