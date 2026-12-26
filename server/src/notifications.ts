import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DATA_DIR } from './catalog.js';
import * as push from './push.js';
import { registerStore, saveRegistered } from './persistence.js';

/* ------------------------------------------------------------------ */
/* Centro de notificaciones por organización y usuario                  */
/* ------------------------------------------------------------------ */

export type NotificationKind = 'info' | 'success' | 'warning' | 'error';

export interface NotificationRecord {
  id: string;
  tenantId: string;
  userId: string;
  title: string;
  message: string;
  kind: NotificationKind;
  link: string | null;
  readAt: string | null;
  createdAt: string;
}

interface NotificationStore {
  items: NotificationRecord[];
}

const NOTIFICATIONS_FILE = path.join(DATA_DIR, 'notifications.json');

function loadStore(): NotificationStore {
  try {
    if (fs.existsSync(NOTIFICATIONS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(NOTIFICATIONS_FILE, 'utf8')) as Partial<NotificationStore>;
      return { items: Array.isArray(parsed.items) ? parsed.items : [] };
    }
  } catch (error) {
    console.warn('[notifications] no se pudo leer notifications.json:', (error as Error).message);
  }
  return { items: [] };
}

let store: NotificationStore = loadStore();

registerStore('notifications', {
  get: () => store,
  set: (data) => {
    const parsed = data && typeof data === 'object' ? (data as Partial<NotificationStore>) : {};
    store = { items: Array.isArray(parsed.items) ? parsed.items : [] };
  },
});

function persist(): void {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    store.items = store.items.slice(0, 2000);
    const tmp = `${NOTIFICATIONS_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(store, null, 2));
    fs.renameSync(tmp, NOTIFICATIONS_FILE);
    saveRegistered('notifications');
  } catch (error) {
    console.warn('[notifications] no se pudo guardar notifications.json:', (error as Error).message);
  }
}

export function createNotification(input: {
  tenantId: string;
  userId: string;
  title: string;
  message: string;
  kind?: NotificationKind;
  link?: string | null;
}): NotificationRecord {
  const record: NotificationRecord = {
    id: `ntf_${crypto.randomBytes(6).toString('hex')}`,
    tenantId: input.tenantId,
    userId: input.userId,
    title: input.title.slice(0, 160),
    message: input.message.slice(0, 600),
    kind: input.kind ?? 'info',
    link: input.link ? input.link.slice(0, 300) : null,
    readAt: null,
    createdAt: new Date().toISOString(),
  };
  store.items.unshift(record);
  persist();
  void push
    .sendPushToUsers([{ tenantId: record.tenantId, userId: record.userId }], {
      title: record.title,
      body: record.message,
      link: record.link,
      tag: record.id,
    })
    .catch(() => undefined);
  return record;
}

export function createNotifications(
  recipients: Array<{ tenantId: string; userId: string }>,
  content: { title: string; message: string; kind?: NotificationKind; link?: string | null },
): NotificationRecord[] {
  const seen = new Set<string>();
  const created: NotificationRecord[] = [];
  for (const recipient of recipients) {
    const key = `${recipient.tenantId}:${recipient.userId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    created.push(
      createNotification({
        tenantId: recipient.tenantId,
        userId: recipient.userId,
        title: content.title,
        message: content.message,
        kind: content.kind,
        link: content.link,
      }),
    );
  }
  return created;
}

export function listNotifications(tenantId: string, userId: string, limit = 30): NotificationRecord[] {
  return store.items
    .filter((item) => item.tenantId === tenantId && item.userId === userId)
    .slice(0, Math.min(Math.max(1, limit), 100));
}

export function unreadNotificationCount(tenantId: string, userId: string): number {
  return store.items.filter((item) => item.tenantId === tenantId && item.userId === userId && !item.readAt).length;
}

export function hasNotificationSince(tenantId: string, userId: string, title: string, sinceIso: string): boolean {
  return store.items.some(
    (item) =>
      item.tenantId === tenantId &&
      item.userId === userId &&
      item.title === title &&
      item.createdAt >= sinceIso,
  );
}

export function markNotificationRead(tenantId: string, userId: string, id: string): NotificationRecord | null {
  const item = store.items.find((entry) => entry.id === id && entry.tenantId === tenantId && entry.userId === userId);
  if (!item) return null;
  if (!item.readAt) {
    item.readAt = new Date().toISOString();
    persist();
  }
  return item;
}

export function markAllNotificationsRead(tenantId: string, userId: string): number {
  const now = new Date().toISOString();
  let changed = 0;
  for (const item of store.items) {
    if (item.tenantId !== tenantId || item.userId !== userId || item.readAt) continue;
    item.readAt = now;
    changed += 1;
  }
  if (changed) persist();
  return changed;
}

export function clearNotifications(tenantId: string, userId: string): void {
  const before = store.items.length;
  store.items = store.items.filter((item) => !(item.tenantId === tenantId && item.userId === userId));
  if (store.items.length !== before) persist();
}
