import * as tenants from './tenants.js';
import * as erp from './erp.js';
import * as auth from './auth.js';
import * as notifications from './notifications.js';
import * as webhooks from './webhooks.js';
import * as crm from './crm.js';
import * as field from './field.js';
import { runWithTenant } from './tenantContext.js';

/* ------------------------------------------------------------------ */
/* Tareas programadas: sincronización automática de conectores ERP     */
/* ------------------------------------------------------------------ */

let running = false;
let timer: NodeJS.Timeout | null = null;

function autoSyncMinutes(): number {
  const value = Number(process.env.ERP_AUTO_SYNC_MINUTES || '0');
  return Number.isFinite(value) && value > 0 ? Math.min(1440, Math.max(1, Math.round(value))) : 0;
}

function notifyErpFailure(tenantId: string, connectorId: string, connectorName: string, message: string): void {
  const recipients = auth
    .listUsers(tenantId)
    .filter((user) => user.active && (user.permissions.includes('admin.integrations.view') || user.permissions.includes('admin.integrations.manage')))
    .map((user) => ({ tenantId: user.tenantId, userId: user.id }));
  notifications.createNotifications(recipients, {
    title: `Error de sincronización automática: ${connectorName}`,
    message: message.slice(0, 240),
    kind: 'error',
    link: '/admin?tab=integrations',
  });
  void webhooks.dispatchEvent(tenantId, 'erp.sync.error', {
    connector: connectorId,
    connectorName,
    error: message.slice(0, 400),
    automatic: true,
  });
}

export async function syncDueErp(intervalMinutes = autoSyncMinutes()): Promise<Array<{ tenantId: string; connector: string; ok: boolean; message: string }>> {
  if (intervalMinutes <= 0) return [];
  const results: Array<{ tenantId: string; connector: string; ok: boolean; message: string }> = [];
  const threshold = Date.now() - intervalMinutes * 60_000;
  for (const tenant of tenants.listTenants()) {
    if (!tenant.active) continue;
    const connections = erp.listConnections(tenant.id);
    for (const [connectorId, connection] of Object.entries(connections)) {
      if (!connection?.configured) continue;
      const last = connection.lastSyncAt ? Date.parse(connection.lastSyncAt) : 0;
      if (Number.isFinite(last) && last > threshold) continue;
      const connectorName = connectorConnectionName(connectorId);
      try {
        const result = await erp.syncConnection(tenant.id, connectorId);
        results.push({ tenantId: tenant.id, connector: connectorId, ok: true, message: result.version });
        void webhooks.dispatchEvent(tenant.id, 'erp.sync.ok', {
          connector: connectorId,
          connectorName,
          version: result.version,
          counts: result.counts,
          automatic: true,
        });
        console.log(`[scheduler] ERP ${connectorName} sincronizado para ${tenant.name} (${result.version})`);
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Error de sincronización ERP';
        results.push({ tenantId: tenant.id, connector: connectorId, ok: false, message });
        notifyErpFailure(tenant.id, connectorId, connectorName, message);
        console.warn(`[scheduler] ERP ${connectorName} falló para ${tenant.name}: ${message}`);
      }
    }
  }
  return results;
}

function connectorConnectionName(connectorId: string): string {
  const names: Record<string, string> = {
    odoo: 'Odoo',
    woocommerce: 'WooCommerce',
    magento: 'Magento',
    erpnext: 'ERPNext',
    dolibarr: 'Dolibarr',
    sapb1: 'SAP Business One',
    sap_s4: 'SAP S/4HANA',
  };
  return names[connectorId] ?? connectorId;
}

function dayKeyInCaracas(iso: string): string {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return '';
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Caracas',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

async function notifySalesReminders(): Promise<void> {
  const today = field.caracasToday();
  const sinceIso = new Date(`${today}T00:00:00-04:00`).toISOString();
  for (const tenant of tenants.listTenants()) {
    if (!tenant.active) continue;
    const users = auth
      .listUsers(tenant.id)
      .filter(
        (user) =>
          user.active &&
          (user.permissions.includes('crm.view') ||
            user.permissions.includes('crm.manage') ||
            user.permissions.includes('field.view') ||
            user.permissions.includes('field.manage')),
      );
    for (const user of users) {
      try {
        const summary = runWithTenant(tenant.id, () =>
          crm.getCrmData({ id: user.id, name: user.name, canViewAll: false }, []),
        );
        const pending = summary.activities.filter((activity) => activity.status === 'pendiente');
        const overdue = pending.filter((activity) => dayKeyInCaracas(activity.dueAt) < today);
        const todayPending = pending.filter((activity) => dayKeyInCaracas(activity.dueAt) === today);
        if (overdue.length && !notifications.hasNotificationSince(tenant.id, user.id, 'Actividades atrasadas', sinceIso)) {
          notifications.createNotification({
            tenantId: tenant.id,
            userId: user.id,
            title: 'Actividades atrasadas',
            message: `Tienes ${overdue.length} actividad(es) atrasada(s). Prioriza la más antigua: ${overdue[0].title}.`,
            kind: 'warning',
            link: '/mi-dia',
          });
        }
        if (todayPending.length && !notifications.hasNotificationSince(tenant.id, user.id, 'Agenda de hoy', sinceIso)) {
          notifications.createNotification({
            tenantId: tenant.id,
            userId: user.id,
            title: 'Agenda de hoy',
            message: `Tienes ${todayPending.length} actividad(es) programada(s) para hoy. Próxima: ${todayPending[0].title}.`,
            kind: 'info',
            link: '/mi-dia',
          });
        }
      } catch (error) {
        console.warn(`[scheduler] recordatorios de ${user.email}:`, (error as Error).message);
      }
    }
  }
}

async function tick(): Promise<void> {
  if (running) return;
  running = true;
  try {
    await syncDueErp(autoSyncMinutes());
    await notifySalesReminders();
  } catch (error) {
    console.warn('[scheduler] error en tick:', (error as Error).message);
  } finally {
    running = false;
  }
}

export function startScheduler(): void {
  if (process.env.SCHEDULER_ENABLED === 'false') {
    console.log('  Programador desactivado (SCHEDULER_ENABLED=false)');
    return;
  }
  const minutes = autoSyncMinutes();
  const tickMs = Math.max(10_000, Number(process.env.SCHEDULER_TICK_MS || 60_000));
  timer = setInterval(() => void tick(), tickMs);
  timer.unref?.();
  console.log(
    minutes > 0
      ? `  Programador activo: ERP auto-sync cada ${minutes} min (revisión cada ${Math.round(tickMs / 1000)} s)`
      : '  Programador activo: ERP auto-sync desactivado (ERP_AUTO_SYNC_MINUTES=0)',
  );
}

export function stopScheduler(): void {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
}
