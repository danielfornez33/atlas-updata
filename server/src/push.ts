import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import * as webpush from 'web-push';
import { DATA_DIR } from './catalog.js';
import { HttpError } from './workspace.js';
import { registerStore, saveRegistered } from './persistence.js';

/* ------------------------------------------------------------------ */
/* Notificaciones Push Web (VAPID) por usuario y organización           */
/* ------------------------------------------------------------------ */

export interface PushSubscriptionRecord {
  id: string;
  tenantId: string;
  userId: string;
  endpoint: string;
  keys: { p256dh: string; auth: string };
  createdAt: string;
  userAgent: string;
}

interface PushStore {
  subscriptions: PushSubscriptionRecord[];
}

const VAPID_FILE = path.join(DATA_DIR, 'vapid.json');
const SUBS_FILE = path.join(DATA_DIR, 'push_subscriptions.json');

function loadOrCreateVapid(): { publicKey: string; privateKey: string } {
  const envPub = (process.env.VAPID_PUBLIC_KEY || '').trim();
  const envPriv = (process.env.VAPID_PRIVATE_KEY || '').trim();
  if (envPub && envPriv) return { publicKey: envPub, privateKey: envPriv };
  try {
    if (fs.existsSync(VAPID_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(VAPID_FILE, 'utf8')) as { publicKey?: string; privateKey?: string };
      if (parsed.publicKey && parsed.privateKey) return { publicKey: parsed.publicKey, privateKey: parsed.privateKey };
    }
  } catch {
    // se regenera
  }
  const generated = webpush.generateVAPIDKeys();
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(VAPID_FILE, JSON.stringify(generated, null, 2), { mode: 0o600 });
  } catch (error) {
    console.warn('[push] no se pudo guardar vapid.json:', (error as Error).message);
  }
  return generated;
}

const vapid = loadOrCreateVapid();
const vapidSubject = (process.env.VAPID_SUBJECT || 'mailto:admin@updata.local').trim();

function loadSubs(): PushStore {
  try {
    if (fs.existsSync(SUBS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(SUBS_FILE, 'utf8')) as Partial<PushStore>;
      return { subscriptions: Array.isArray(parsed.subscriptions) ? parsed.subscriptions : [] };
    }
  } catch (error) {
    console.warn('[push] no se pudo leer push_subscriptions.json:', (error as Error).message);
  }
  return { subscriptions: [] };
}

let store: PushStore = loadSubs();

registerStore('push_subscriptions', {
  get: () => store,
  set: (data) => {
    const parsed = data && typeof data === 'object' ? (data as Partial<PushStore>) : {};
    store = { subscriptions: Array.isArray(parsed.subscriptions) ? parsed.subscriptions : [] };
  },
});

function persist(): void {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmp = `${SUBS_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(store, null, 2));
    fs.renameSync(tmp, SUBS_FILE);
    saveRegistered('push_subscriptions');
  } catch (error) {
    console.warn('[push] no se pudo guardar push_subscriptions.json:', (error as Error).message);
  }
}

export function getPushPublicConfig(): { enabled: boolean; publicKey: string } {
  return { enabled: Boolean(vapid.publicKey && vapid.privateKey), publicKey: vapid.publicKey };
}

export function subscribePush(
  tenantId: string,
  userId: string,
  raw: Record<string, unknown>,
  userAgent = '',
): PushSubscriptionRecord {
  const subscription = raw.subscription && typeof raw.subscription === 'object' ? (raw.subscription as Record<string, unknown>) : raw;
  const endpoint = String(subscription.endpoint ?? '').trim();
  if (!endpoint || endpoint.length > 1000) throw new HttpError(422, 'Suscripción push inválida: falta endpoint.');
  try {
    const parsed = new URL(endpoint);
    if (!['https:', 'http:'].includes(parsed.protocol)) throw new Error('protocol');
  } catch {
    throw new HttpError(422, 'Endpoint push inválido.');
  }
  const keysRaw = subscription.keys && typeof subscription.keys === 'object' ? (subscription.keys as Record<string, unknown>) : {};
  const p256dh = String(keysRaw.p256dh ?? '').trim();
  const auth = String(keysRaw.auth ?? '').trim();
  if (!p256dh || !auth) throw new HttpError(422, 'Suscripción push inválida: faltan claves p256dh/auth.');
  const existing = store.subscriptions.find(
    (item) => item.tenantId === tenantId && item.userId === userId && item.endpoint === endpoint,
  );
  if (existing) {
    existing.keys = { p256dh, auth };
    existing.userAgent = userAgent.slice(0, 240);
    persist();
    return existing;
  }
  const record: PushSubscriptionRecord = {
    id: `psh_${crypto.randomBytes(6).toString('hex')}`,
    tenantId,
    userId,
    endpoint,
    keys: { p256dh, auth },
    createdAt: new Date().toISOString(),
    userAgent: userAgent.slice(0, 240),
  };
  store.subscriptions.push(record);
  persist();
  return record;
}

export function unsubscribePush(tenantId: string, userId: string, endpoint: string): boolean {
  const before = store.subscriptions.length;
  store.subscriptions = store.subscriptions.filter(
    (item) => !(item.tenantId === tenantId && item.userId === userId && item.endpoint === endpoint.trim()),
  );
  const changed = store.subscriptions.length !== before;
  if (changed) persist();
  return changed;
}

export function listPushSubscriptions(tenantId: string, userId: string): PushSubscriptionRecord[] {
  return store.subscriptions.filter((item) => item.tenantId === tenantId && item.userId === userId);
}

export async function sendPushToUsers(
  recipients: Array<{ tenantId: string; userId: string }>,
  payload: { title: string; body: string; link?: string | null; tag?: string },
): Promise<{ sent: number; failed: number; removed: number }> {
  if (!vapid.publicKey || !vapid.privateKey) return { sent: 0, failed: 0, removed: 0 };
  const targets: PushSubscriptionRecord[] = [];
  const seen = new Set<string>();
  for (const recipient of recipients) {
    for (const sub of store.subscriptions) {
      if (sub.tenantId !== recipient.tenantId || sub.userId !== recipient.userId) continue;
      if (seen.has(sub.id)) continue;
      seen.add(sub.id);
      targets.push(sub);
    }
  }
  if (!targets.length) return { sent: 0, failed: 0, removed: 0 };
  webpush.setVapidDetails(vapidSubject, vapid.publicKey, vapid.privateKey);
  let sent = 0;
  let failed = 0;
  const expired = new Set<string>();
  await Promise.all(
    targets.map(async (target) => {
      try {
        await webpush.sendNotification(
          { endpoint: target.endpoint, keys: target.keys },
          JSON.stringify({ title: payload.title, body: payload.body, url: payload.link || '/', tag: payload.tag || 'updata' }),
          { TTL: 86_400, urgency: 'normal' },
        );
        sent += 1;
      } catch (error) {
        failed += 1;
        const status = (error as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) expired.add(target.id);
      }
    }),
  );
  if (expired.size) {
    store.subscriptions = store.subscriptions.filter((item) => !expired.has(item.id));
    persist();
  }
  return { sent, failed, removed: expired.size };
}

export async function sendPushToUser(
  tenantId: string,
  userId: string,
  payload: { title: string; body: string; link?: string | null; tag?: string },
): Promise<{ sent: number; failed: number; removed: number }> {
  return sendPushToUsers([{ tenantId, userId }], payload);
}
