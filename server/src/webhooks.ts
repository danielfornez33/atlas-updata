import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DATA_DIR } from './catalog.js';
import { HttpError } from './workspace.js';
import { decryptSecrets, encryptSecrets } from './secrets.js';
import { registerStore, saveRegistered } from './persistence.js';

/* ------------------------------------------------------------------ */
/* Webhooks salientes por organización con firma HMAC y entregas        */
/* ------------------------------------------------------------------ */

export interface WebhookEventDef {
  key: string;
  label: string;
}

export const WEBHOOK_EVENTS: WebhookEventDef[] = [
  { key: 'payment.reported', label: 'Pago reportado por un cliente' },
  { key: 'payment.approved', label: 'Pago aprobado' },
  { key: 'payment.rejected', label: 'Pago rechazado' },
  { key: 'invoice.created', label: 'Factura creada' },
  { key: 'erp.sync.ok', label: 'Sincronización ERP exitosa' },
  { key: 'erp.sync.error', label: 'Error de sincronización ERP' },
  { key: 'user.invited', label: 'Usuario invitado' },
  { key: 'api_key.created', label: 'Clave de API creada' },
  { key: 'api_key.revoked', label: 'Clave de API revocada o eliminada' },
];

const EVENT_KEYS = new Set(WEBHOOK_EVENTS.map((event) => event.key));

export interface WebhookPublic {
  id: string;
  tenantId: string;
  name: string;
  url: string;
  events: string[];
  active: boolean;
  secretPreview: string;
  description: string;
  createdAt: string;
  createdBy: string;
  updatedAt: string;
}

interface WebhookStored extends Omit<WebhookPublic, 'secretPreview'> {
  secretEncrypted: string;
}

export interface WebhookDelivery {
  id: string;
  webhookId: string;
  tenantId: string;
  event: string;
  url: string;
  status: 'success' | 'failed';
  statusCode: number | null;
  error: string | null;
  durationMs: number;
  attempt: number;
  createdAt: string;
}

interface WebhookStore {
  webhooks: WebhookStored[];
  deliveries: WebhookDelivery[];
}

const WEBHOOKS_FILE = path.join(DATA_DIR, 'webhooks.json');

function loadStore(): WebhookStore {
  try {
    if (fs.existsSync(WEBHOOKS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(WEBHOOKS_FILE, 'utf8')) as Partial<WebhookStore>;
      return {
        webhooks: Array.isArray(parsed.webhooks) ? parsed.webhooks : [],
        deliveries: Array.isArray(parsed.deliveries) ? parsed.deliveries : [],
      };
    }
  } catch (error) {
    console.warn('[webhooks] no se pudo leer webhooks.json:', (error as Error).message);
  }
  return { webhooks: [], deliveries: [] };
}

function normalizeStore(input: unknown): WebhookStore {
  const parsed = input && typeof input === 'object' ? (input as Partial<WebhookStore>) : {};
  return {
    webhooks: Array.isArray(parsed.webhooks) ? parsed.webhooks : [],
    deliveries: Array.isArray(parsed.deliveries) ? parsed.deliveries : [],
  };
}

let store: WebhookStore = loadStore();

registerStore('webhooks', {
  get: () => store,
  set: (data) => {
    store = normalizeStore(data);
  },
});

function persist(): void {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    store.deliveries = store.deliveries.slice(0, 500);
    const tmp = `${WEBHOOKS_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(store, null, 2));
    fs.renameSync(tmp, WEBHOOKS_FILE);
    saveRegistered('webhooks');
  } catch (error) {
    console.warn('[webhooks] no se pudo guardar webhooks.json:', (error as Error).message);
  }
}

function newId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
}

function validateUrl(raw: unknown): string {
  const value = String(raw ?? '').trim();
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new HttpError(422, 'La URL del webhook no es válida.');
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) throw new HttpError(422, 'La URL del webhook debe usar http o https.');
  if (value.length > 500) throw new HttpError(422, 'La URL del webhook es demasiado larga.');
  return value;
}

function validateEvents(raw: unknown): string[] {
  if (!Array.isArray(raw)) throw new HttpError(422, 'Selecciona al menos un evento para el webhook.');
  const events = [...new Set(raw.map((value) => String(value ?? '').trim()).filter((value) => value && EVENT_KEYS.has(value)))];
  if (!events.length) throw new HttpError(422, 'Selecciona al menos un evento válido para el webhook.');
  return events;
}

function validateName(raw: unknown): string {
  const value = String(raw ?? '').trim();
  if (value.length < 2 || value.length > 80) throw new HttpError(422, 'El nombre del webhook debe tener entre 2 y 80 caracteres.');
  return value;
}

function generateSecret(): string {
  return `whsec_${crypto.randomBytes(24).toString('hex')}`;
}

function toPublic(record: WebhookStored): WebhookPublic {
  const { secretEncrypted: _secret, ...rest } = record;
  const secret = decryptSecrets(record.secretEncrypted).secret ?? '';
  return { ...rest, events: [...rest.events], secretPreview: secret ? `${secret.slice(0, 12)}…${secret.slice(-4)}` : '—' };
}

export function listWebhooks(tenantId: string): WebhookPublic[] {
  return store.webhooks
    .filter((item) => item.tenantId === tenantId)
    .map(toPublic)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function createWebhook(
  tenantId: string,
  input: Record<string, unknown>,
  actor: { id: string; name: string },
): { webhook: WebhookPublic; secret: string } {
  const secret = generateSecret();
  const now = new Date().toISOString();
  const record: WebhookStored = {
    id: newId('whk'),
    tenantId,
    name: validateName(input.name),
    url: validateUrl(input.url),
    events: validateEvents(input.events),
    active: input.active === undefined ? true : Boolean(input.active),
    description: String(input.description ?? '').trim().slice(0, 240),
    createdAt: now,
    createdBy: actor.name,
    updatedAt: now,
    secretEncrypted: encryptSecrets({ secret }),
  };
  store.webhooks.unshift(record);
  persist();
  return { webhook: toPublic(record), secret };
}

export function updateWebhook(
  tenantId: string,
  id: string,
  patch: Record<string, unknown>,
): WebhookPublic {
  const record = store.webhooks.find((item) => item.id === id && item.tenantId === tenantId);
  if (!record) throw new HttpError(404, 'Webhook no encontrado.');
  if (patch.name !== undefined) record.name = validateName(patch.name);
  if (patch.url !== undefined) record.url = validateUrl(patch.url);
  if (patch.events !== undefined) record.events = validateEvents(patch.events);
  if (patch.active !== undefined) record.active = Boolean(patch.active);
  if (patch.description !== undefined) record.description = String(patch.description ?? '').trim().slice(0, 240);
  record.updatedAt = new Date().toISOString();
  persist();
  return toPublic(record);
}

export function deleteWebhook(tenantId: string, id: string): void {
  const index = store.webhooks.findIndex((item) => item.id === id && item.tenantId === tenantId);
  if (index < 0) throw new HttpError(404, 'Webhook no encontrado.');
  store.webhooks.splice(index, 1);
  persist();
}

export function rotateWebhookSecret(tenantId: string, id: string): { webhook: WebhookPublic; secret: string } {
  const record = store.webhooks.find((item) => item.id === id && item.tenantId === tenantId);
  if (!record) throw new HttpError(404, 'Webhook no encontrado.');
  const secret = generateSecret();
  record.secretEncrypted = encryptSecrets({ secret });
  record.updatedAt = new Date().toISOString();
  persist();
  return { webhook: toPublic(record), secret };
}

export function listDeliveries(tenantId: string, webhookId?: string, limit = 50): WebhookDelivery[] {
  return store.deliveries
    .filter((item) => item.tenantId === tenantId && (!webhookId || item.webhookId === webhookId))
    .slice(0, Math.min(Math.max(1, limit), 200));
}

async function postToWebhook(
  record: WebhookStored,
  event: string,
  data: Record<string, unknown>,
): Promise<WebhookDelivery> {
  const secret = decryptSecrets(record.secretEncrypted).secret ?? '';
  const deliveryId = newId('whd');
  const createdAt = new Date().toISOString();
  const body = JSON.stringify({
    id: deliveryId,
    event,
    createdAt,
    tenantId: record.tenantId,
    data,
  });
  const signature = crypto.createHmac('sha256', secret).update(body).digest('hex');
  let attempt = 0;
  let last: WebhookDelivery | null = null;
  for (attempt = 1; attempt <= 3; attempt += 1) {
    const started = Date.now();
    try {
      const response = await fetch(record.url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': 'Updata-Webhooks/1.0',
          'X-Updata-Event': event,
          'X-Updata-Delivery': deliveryId,
          'X-Updata-Signature': `sha256=${signature}`,
        },
        body,
        signal: AbortSignal.timeout(10_000),
      });
      const durationMs = Date.now() - started;
      if (response.ok) {
        last = {
          id: deliveryId,
          webhookId: record.id,
          tenantId: record.tenantId,
          event,
          url: record.url,
          status: 'success',
          statusCode: response.status,
          error: null,
          durationMs,
          attempt,
          createdAt,
        };
        break;
      }
      last = {
        id: deliveryId,
        webhookId: record.id,
        tenantId: record.tenantId,
        event,
        url: record.url,
        status: 'failed',
        statusCode: response.status,
        error: `HTTP ${response.status}`.slice(0, 200),
        durationMs,
        attempt,
        createdAt,
      };
    } catch (error) {
      last = {
        id: deliveryId,
        webhookId: record.id,
        tenantId: record.tenantId,
        event,
        url: record.url,
        status: 'failed',
        statusCode: null,
        error: (error instanceof Error ? error.message : 'Error de red').slice(0, 200),
        durationMs: Date.now() - started,
        attempt,
        createdAt,
      };
    }
    if (attempt < 3) await new Promise((resolve) => setTimeout(resolve, attempt * 500));
  }
  const finalDelivery = last!;
  store.deliveries.unshift(finalDelivery);
  persist();
  return finalDelivery;
}

export async function dispatchEvent(
  tenantId: string,
  event: string,
  data: Record<string, unknown>,
): Promise<WebhookDelivery[]> {
  const targets = store.webhooks.filter(
    (item) => item.tenantId === tenantId && item.active && item.events.includes(event),
  );
  if (!targets.length) return [];
  const results = await Promise.allSettled(targets.map((target) => postToWebhook(target, event, data)));
  return results
    .filter((result): result is PromiseFulfilledResult<WebhookDelivery> => result.status === 'fulfilled')
    .map((result) => result.value);
}

export async function testWebhook(tenantId: string, id: string): Promise<WebhookDelivery> {
  const record = store.webhooks.find((item) => item.id === id && item.tenantId === tenantId);
  if (!record) throw new HttpError(404, 'Webhook no encontrado.');
  return postToWebhook(record, 'webhook.test', { message: 'Prueba de conexión de Updata', webhook: record.name });
}
