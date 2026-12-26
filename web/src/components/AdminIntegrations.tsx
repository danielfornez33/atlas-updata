import { useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Boxes,
  Building2,
  CheckCircle2,
  CloudDownload,
  Coins,
  Copy,
  Database,
  Eye,
  EyeOff,
  Factory,
  KeyRound,
  Layers,
  Loader2,
  Network,
  Plug,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Server,
  ShieldCheck,
  ShoppingCart,
  Store,
  Trash2,
  Unplug,
  Users,
  XCircle,
  type LucideIcon,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useAsync } from '../lib/hooks';
import { cn, errorMessage, fmtDate, fmtInt, timeAgo } from '../lib/format';
import type {
  ConnectorDef,
  ConnectorId,
  ConnectorSyncResponse,
  ConnectorTestResponse,
  ErpConnectionPublic,
  ErpIntegrationStatus,
  Tenant,
} from '../lib/types';
import { EntitySearchInput } from './EntitySearchInput';
import { ErrorBlock, LoadingBlock, Panel, StatCard } from './ui';

const SNAPSHOT_EXAMPLE = `{
  "version": "2026-12-24T10:00:00Z",
  "cuentas": [
    {
      "codigo": "CLI-001",
      "nombre": "FARMACIA EJEMPLO, C.A.",
      "cod_entidad": "28147",
      "rif": "J-30123456-7",
      "estado": "Monagas",
      "ciudad": "Maturín",
      "vendedor": "Diego Pérez",
      "credito_limite_usd": 1800,
      "telefono": "0414-5550101",
      "email": "compras@farmaciaejemplo.com"
    }
  ],
  "productos": [
    {
      "sku": "MED-001",
      "nombre": "Diclofenac potásico 50 mg x 10 tab",
      "categoria": "Analgésicos",
      "laboratorio": "Drotafarma",
      "precio_usd": 2.8,
      "costo_usd": 1.85,
      "stock_minimo": 60
    }
  ],
  "pedidos": [
    {
      "id": "PED-00001",
      "codigo_cliente": "CLI-001",
      "fecha": "2026-12-20",
      "estado": "facturado",
      "lineas": [
        { "sku": "MED-001", "cantidad": 24, "precio_unitario_usd": 2.8 }
      ]
    }
  ],
  "cuentas_por_cobrar": [
    {
      "id": "FAC-00001",
      "codigo_cliente": "CLI-001",
      "numero_factura": "FAC-00001",
      "fecha_emision": "2026-12-20",
      "fecha_vencimiento": "2027-01-04",
      "monto_usd": 67.2,
      "abonado_usd": 0,
      "saldo_usd": 67.2
    }
  ],
  "cobros": [
    {
      "id": "PAG-00001",
      "codigo_cliente": "CLI-001",
      "fecha": "2026-12-22",
      "monto_usd": 30,
      "metodo": "Pago Móvil",
      "referencia": "PM-123456"
    }
  ],
  "inventario": [
    {
      "sku": "MED-001",
      "lote": "L-01A",
      "cantidad": 84,
      "reservado": 6,
      "fecha_vencimiento": "2027-09-30",
      "almacen": "Almacén principal"
    }
  ]
}`;

const CONNECTOR_ICONS: Record<ConnectorId, LucideIcon> = {
  odoo: Layers,
  woocommerce: ShoppingCart,
  magento: Store,
  erpnext: Boxes,
  dolibarr: Database,
  sapb1: Factory,
  sap_s4: Network,
};

function tenantBody(tenantId: string): Record<string, unknown> {
  return tenantId ? { tenantId } : {};
}

function tenantQuery(tenantId: string): string {
  return tenantId ? `?tenantId=${encodeURIComponent(tenantId)}` : '';
}

/* ------------------------------------------------------------------ */
/* Tarjeta de conector ERP                                             */
/* ------------------------------------------------------------------ */

function ConnectorCard({
  connector,
  connection,
  tenantId,
  canManage,
  toast,
  onStatus,
  onReload,
}: {
  connector: ConnectorDef;
  connection: ErpConnectionPublic | undefined;
  tenantId: string;
  canManage: boolean;
  toast: (message: string, kind?: 'success' | 'error' | 'info' | 'warning') => void;
  onStatus: (status: ErpIntegrationStatus) => void;
  onReload: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [publicValues, setPublicValues] = useState<Record<string, string | boolean>>(() => {
    const initial: Record<string, string | boolean> = {};
    for (const field of connector.fields) {
      if (field.secret) continue;
      const saved = connection?.publicConfig?.[field.key];
      if (saved !== undefined) initial[field.key] = saved;
      else if (field.type === 'boolean') initial[field.key] = Boolean(field.defaultValue ?? false);
      else initial[field.key] = String(field.defaultValue ?? (field.type === 'select' ? field.options?.[0]?.value ?? '' : ''));
    }
    return initial;
  });
  const [secretValues, setSecretValues] = useState<Record<string, string>>({});
  const [showSecrets, setShowSecrets] = useState<Record<string, boolean>>({});
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const Icon = CONNECTOR_ICONS[connector.id] ?? Plug;
  const visibleFields = connector.fields.filter(
    (field) => !field.when || String(publicValues[field.when.key] ?? '') === field.when.value,
  );
  const configured = Boolean(connection?.configured);
  const savedAnything = Boolean(connection);
  const missingLabels = connector.fields
    .filter((field) => connection?.missingFields?.includes(field.key))
    .map((field) => field.label);

  const resetForm = () => {
    const initial: Record<string, string | boolean> = {};
    for (const field of connector.fields) {
      if (field.secret) continue;
      if (field.type === 'boolean') initial[field.key] = Boolean(field.defaultValue ?? false);
      else initial[field.key] = String(field.defaultValue ?? (field.type === 'select' ? field.options?.[0]?.value ?? '' : ''));
    }
    setPublicValues(initial);
    setSecretValues({});
    setShowSecrets({});
  };

  const save = async () => {
    setSaving(true);
    try {
      const res = await api.put<{ ok: boolean; connection: ErpConnectionPublic; status: ErpIntegrationStatus }>(
        `/admin/integrations/erp/connections/${connector.id}`,
        { ...tenantBody(tenantId), publicConfig: publicValues, secrets: secretValues },
      );
      onStatus(res.status);
      setSecretValues({});
      toast(
        `Configuración de ${connector.name} guardada${res.connection.configured ? '' : ' (faltan campos por completar)'}.`,
        res.connection.configured ? 'success' : 'info',
      );
    } catch (error) {
      toast(errorMessage(error), 'error');
    } finally {
      setSaving(false);
    }
  };

  const test = async () => {
    setTesting(true);
    try {
      const res = await api.post<ConnectorTestResponse>(`/admin/integrations/erp/connections/${connector.id}/test`, tenantBody(tenantId));
      onStatus(res.status);
      toast(`${connector.name}: ${res.message}`, res.ok ? 'success' : 'error');
    } catch (error) {
      toast(errorMessage(error), 'error');
    } finally {
      setTesting(false);
    }
  };

  const sync = async () => {
    setSyncing(true);
    try {
      const res = await api.post<ConnectorSyncResponse>(`/admin/integrations/erp/connections/${connector.id}/sync`, tenantBody(tenantId));
      onStatus(res.status);
      toast(
        `${connector.name} sincronizado: ${res.counts.cuentas} cuentas, ${res.counts.productos} productos, ${res.counts.pedidos} pedidos.`,
        'success',
      );
    } catch (error) {
      toast(errorMessage(error), 'error');
      onReload();
    } finally {
      setSyncing(false);
    }
  };

  const remove = async () => {
    if (!window.confirm(`Se eliminarán la configuración y las credenciales guardadas de ${connector.name}. El snapshot actual no se modifica. ¿Continuar?`)) {
      return;
    }
    setDeleting(true);
    try {
      const res = await api.delete<{ ok: boolean; status: ErpIntegrationStatus }>(
        `/admin/integrations/erp/connections/${connector.id}${tenantQuery(tenantId)}`,
      );
      onStatus(res.status);
      resetForm();
      toast(`Conector ${connector.name} eliminado.`, 'success');
    } catch (error) {
      toast(errorMessage(error), 'error');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className={cn('rounded-xl border bg-abyss-900/40 transition-colors', open ? 'border-signal/35' : 'border-line hover:border-line-strong')}>
      <div className="flex flex-wrap items-start justify-between gap-3 px-4 py-3.5">
        <div className="flex min-w-0 items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-line bg-abyss-850 text-signal">
            <Icon className="h-[18px] w-[18px]" strokeWidth={1.8} />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-[13.5px] font-semibold tracking-[-0.01em] text-mist-50">{connector.name}</h3>
              {configured ? (
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/30 bg-emerald-400/[0.08] px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                  <CheckCircle2 className="h-3 w-3" /> Configurado
                </span>
              ) : savedAnything ? (
                <span className="inline-flex items-center gap-1 rounded-full border border-amber/30 bg-amber/[0.08] px-2 py-0.5 text-[10px] font-semibold text-amber-300">
                  <AlertTriangle className="h-3 w-3" /> Incompleto
                </span>
              ) : (
                <span className="rounded-full border border-line bg-abyss-850 px-2 py-0.5 text-[10px] font-medium text-mist-500">Sin configurar</span>
              )}
              {connection?.lastTestStatus && (
                <span
                  className={cn(
                    'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold',
                    connection.lastTestStatus === 'ok'
                      ? 'border border-emerald-400/25 bg-emerald-400/[0.06] text-emerald-300'
                      : 'border border-rose-400/25 bg-rose-400/[0.06] text-rose-300',
                  )}
                >
                  {connection.lastTestStatus === 'ok' ? <CheckCircle2 className="h-3 w-3" /> : <XCircle className="h-3 w-3" />}
                  {connection.lastTestStatus === 'ok' ? 'Conexión OK' : 'Prueba con error'}
                </span>
              )}
            </div>
            <p className="mt-1 text-[11.5px] leading-snug text-mist-400">{connector.tagline}</p>
            {connection?.lastSyncAt && (
              <p className="mt-1 text-[10.5px] text-mist-500">
                Última sincronización {timeAgo(connection.lastSyncAt)}
                {connection.lastSyncCounts
                  ? ` · ${fmtInt(connection.lastSyncCounts.cuentas ?? 0)} cuentas · ${fmtInt(connection.lastSyncCounts.pedidos ?? 0)} pedidos`
                  : ''}
                {connection.lastSyncStatus === 'error' ? ' · con error' : ''}
              </p>
            )}
          </div>
        </div>
        <button type="button" className="btn btn-sm btn-ghost shrink-0" onClick={() => setOpen((value) => !value)}>
          <Plug className="h-3.5 w-3.5" /> {open ? 'Ocultar' : configured ? 'Administrar' : 'Configurar'}
        </button>
      </div>

      {open && (
        <div className="space-y-4 border-t border-line px-4 py-4">
          <p className="text-[11.5px] leading-relaxed text-mist-400">{connector.description}</p>

          <div className="grid gap-3 md:grid-cols-2">
            {visibleFields.map((field) => {
              const fieldId = `conn-${connector.id}-${field.key}`;
              const isSecret = Boolean(field.secret);
              const savedSecret = Boolean(connection?.secretFieldsConfigured?.includes(field.key));
              if (field.type === 'boolean') {
                return (
                  <label key={field.key} htmlFor={fieldId} className="flex items-start gap-2.5 rounded-lg border border-line bg-abyss-925/50 px-3 py-2.5 md:col-span-2">
                    <input
                      id={fieldId}
                      type="checkbox"
                      className="mt-0.5 h-4 w-4 accent-[var(--accent)]"
                      checked={Boolean(publicValues[field.key])}
                      onChange={(event) => setPublicValues((prev) => ({ ...prev, [field.key]: event.target.checked }))}
                      disabled={!canManage}
                    />
                    <span className="min-w-0">
                      <span className="block text-[11.5px] font-medium text-mist-200">{field.label}</span>
                      {field.help && <span className="mt-0.5 block text-[10.5px] leading-snug text-mist-500">{field.help}</span>}
                    </span>
                  </label>
                );
              }
              return (
                <div key={field.key} className={cn(field.type === 'url' && 'md:col-span-2')}>
                  <label htmlFor={fieldId} className="label mb-1.5 block">
                    {field.label}
                    {field.required && <span className="ml-0.5 text-rose-300">*</span>}
                  </label>
                  {field.type === 'select' ? (
                    <select
                      id={fieldId}
                      className="input"
                      value={String(publicValues[field.key] ?? '')}
                      onChange={(event) => setPublicValues((prev) => ({ ...prev, [field.key]: event.target.value }))}
                      disabled={!canManage}
                    >
                      {(field.options ?? []).map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                  ) : isSecret ? (
                    <div className="relative">
                      <input
                        id={fieldId}
                        type={showSecrets[field.key] ? 'text' : 'password'}
                        className="input !pr-10"
                        value={secretValues[field.key] ?? ''}
                        placeholder={savedSecret ? '•••••••••••• (guardado — deja vacío para conservar)' : field.placeholder}
                        autoComplete="new-password"
                        spellCheck={false}
                        onChange={(event) => setSecretValues((prev) => ({ ...prev, [field.key]: event.target.value }))}
                        disabled={!canManage}
                      />
                      <button
                        type="button"
                        className="absolute right-2 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded text-mist-500 transition-colors hover:bg-abyss-800 hover:text-mist-200"
                        onClick={() => setShowSecrets((prev) => ({ ...prev, [field.key]: !prev[field.key] }))}
                        aria-label={showSecrets[field.key] ? `Ocultar ${field.label}` : `Mostrar ${field.label}`}
                        tabIndex={-1}
                      >
                        {showSecrets[field.key] ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                      </button>
                    </div>
                  ) : (
                    <input
                      id={fieldId}
                      type={field.type === 'url' ? 'url' : 'text'}
                      className="input"
                      value={String(publicValues[field.key] ?? '')}
                      placeholder={field.placeholder}
                      autoComplete="off"
                      spellCheck={false}
                      onChange={(event) => setPublicValues((prev) => ({ ...prev, [field.key]: event.target.value }))}
                      disabled={!canManage}
                    />
                  )}
                  {field.help && <p className="mt-1 text-[10.5px] leading-snug text-mist-500">{field.help}</p>}
                  {isSecret && savedSecret && (
                    <p className="mt-1 inline-flex items-center gap-1 text-[10.5px] text-emerald-300/90">
                      <ShieldCheck className="h-3 w-3" /> Credencial cifrada guardada para esta organización.
                    </p>
                  )}
                </div>
              );
            })}
          </div>

          {savedAnything && !configured && missingLabels.length > 0 && (
            <div className="flex items-start gap-2 rounded-lg border border-amber/30 bg-amber/[0.06] px-3 py-2 text-[11px] leading-snug text-amber-200">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>Faltan campos obligatorios: {missingLabels.join(', ')}.</span>
            </div>
          )}

          {connection && (connection.lastTestAt || connection.lastSyncAt) && (
            <div className="grid gap-3 rounded-lg border border-line bg-abyss-925/50 p-3 md:grid-cols-2">
              <div>
                <div className="label mb-1">Última prueba de conexión</div>
                {connection.lastTestAt ? (
                  <>
                    <div className={cn('text-[11.5px] font-medium', connection.lastTestStatus === 'ok' ? 'text-emerald-300' : 'text-rose-300')}>
                      {connection.lastTestStatus === 'ok' ? 'Conexión verificada' : 'Error de conexión'} · {timeAgo(connection.lastTestAt)}
                    </div>
                    <p className="mt-0.5 text-[10.5px] leading-snug text-mist-500">{connection.lastTestMessage || '—'}</p>
                  </>
                ) : (
                  <p className="text-[11px] text-mist-500">Aún no has probado este conector.</p>
                )}
              </div>
              <div>
                <div className="label mb-1">Última sincronización</div>
                {connection.lastSyncAt ? (
                  <>
                    <div className={cn('text-[11.5px] font-medium', connection.lastSyncStatus === 'ok' ? 'text-emerald-300' : 'text-rose-300')}>
                      {connection.lastSyncStatus === 'ok' ? 'Snapshot actualizado' : 'Sincronización con error'} · {timeAgo(connection.lastSyncAt)}
                    </div>
                    <p className="mt-0.5 text-[10.5px] leading-snug text-mist-500">{connection.lastSyncMessage || '—'}</p>
                    {connection.lastSyncWarnings.length > 0 && (
                      <ul className="mt-1.5 space-y-1 text-[10.5px] leading-snug text-amber-200/90">
                        {connection.lastSyncWarnings.slice(0, 4).map((warning, index) => (
                          <li key={index}>• {warning}</li>
                        ))}
                      </ul>
                    )}
                  </>
                ) : (
                  <p className="text-[11px] text-mist-500">Guarda la configuración y sincroniza para cargar el snapshot.</p>
                )}
              </div>
            </div>
          )}

          <ul className="space-y-1 text-[10.5px] leading-snug text-mist-500">
            {connector.notes.map((note, index) => (
              <li key={index}>• {note}</li>
            ))}
          </ul>

          {canManage && (
            <div className="flex flex-wrap items-center gap-2 border-t border-line pt-3">
              <button type="button" className="btn btn-sm btn-primary" onClick={() => void save()} disabled={saving}>
                {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />} Guardar configuración
              </button>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => void test()}
                disabled={!savedAnything || testing || saving}
                title={savedAnything ? 'Probar la conexión con las credenciales guardadas' : 'Guarda primero la configuración'}
              >
                {testing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Server className="h-3.5 w-3.5" />} Probar conexión
              </button>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => void sync()}
                disabled={!configured || syncing || saving}
                title={configured ? 'Traer clientes, productos, pedidos, cartera e inventario' : 'Completa la configuración para sincronizar'}
              >
                {syncing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CloudDownload className="h-3.5 w-3.5" />} Sincronizar ahora
              </button>
              {savedAnything && (
                <button type="button" className="btn btn-sm btn-ghost ml-auto text-rose-300 hover:text-rose-200" onClick={() => void remove()} disabled={deleting}>
                  {deleting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />} Eliminar conector
                </button>
              )}
            </div>
          )}
          {!savedAnything && canManage && (
            <p className="text-[10.5px] text-mist-500">Guarda la configuración para habilitar «Probar conexión» y «Sincronizar ahora».</p>
          )}
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Administración de integraciones ERP                                 */
/* ------------------------------------------------------------------ */

export function AdminIntegrations({
  canManage,
  toast,
}: {
  canManage: boolean;
  toast: (message: string, kind?: 'success' | 'error' | 'info' | 'warning') => void;
}) {
  const { user } = useAuth();
  const [selectedTenantId, setSelectedTenantId] = useState('');
  const state = useAsync<ErpIntegrationStatus>(
    () => api.get<ErpIntegrationStatus>('/admin/integrations/erp', selectedTenantId ? { tenantId: selectedTenantId } : undefined),
    [selectedTenantId],
  );
  const data = state.data;
  const [originPick, setOriginPick] = useState<{ cod: string; name: string } | null>(null);
  const [savingOrigin, setSavingOrigin] = useState(false);
  const [generatingKey, setGeneratingKey] = useState(false);
  const [createdKey, setCreatedKey] = useState<{ key: string; preview: string; createdAt: string } | null>(null);
  const [busyDemo, setBusyDemo] = useState(false);
  const [pulling, setPulling] = useState(false);
  const [showTenantForm, setShowTenantForm] = useState(false);
  const [tenantName, setTenantName] = useState('');
  const [tenantSlug, setTenantSlug] = useState('');
  const [tenantMaxUsers, setTenantMaxUsers] = useState('5');
  const [tenantDailyCredits, setTenantDailyCredits] = useState('50');
  const [creatingTenant, setCreatingTenant] = useState(false);

  const currentTenantId = data?.tenantId || selectedTenantId || '';
  const isSuperadmin = user?.roleId === 'superadmin';
  const tenantList = data?.tenants ?? [];
  const effectiveSelectorValue = selectedTenantId || data?.tenantId || user?.tenantId || '';
  const suggestedLicense = data?.suggestedLicense ?? { maxUsers: 5, dailyCreditsPerUser: 50 };

  const copy = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast(`${label} copiado al portapapeles`, 'success');
    } catch {
      toast('No se pudo copiar automáticamente. Selecciona el texto manualmente.', 'error');
    }
  };

  const switchTenant = (tenantId: string) => {
    setSelectedTenantId(tenantId);
    setCreatedKey(null);
    setOriginPick(null);
    setShowTenantForm(false);
  };

  const createTenant = async () => {
    if (tenantName.trim().length < 2) {
      toast('Indica el nombre de la organización (mínimo 2 caracteres).', 'error');
      return;
    }
    const maxUsers = Number(tenantMaxUsers);
    if (!Number.isInteger(maxUsers) || maxUsers < 1 || maxUsers > 500) {
      toast('La cantidad de usuarios de la licencia debe ser un entero entre 1 y 500.', 'error');
      return;
    }
    const dailyCreditsPerUser = Number(tenantDailyCredits);
    if (!Number.isInteger(dailyCreditsPerUser) || dailyCreditsPerUser < 1 || dailyCreditsPerUser > 10000) {
      toast('El máximo de créditos diarios por usuario debe ser un entero entre 1 y 10.000.', 'error');
      return;
    }
    setCreatingTenant(true);
    try {
      const res = await api.post<{ tenant: Tenant }>('/admin/tenants', {
        name: tenantName.trim(),
        slug: tenantSlug.trim() || undefined,
        maxUsers,
        dailyCreditsPerUser,
      });
      toast(
        `Organización «${res.tenant.name}» creada con licencia para ${res.tenant.maxUsers} usuario(s) y ${res.tenant.dailyCreditsPerUser} crédito(s) diarios por usuario.`,
        'success',
      );
      setTenantName('');
      setTenantSlug('');
      setShowTenantForm(false);
      setSelectedTenantId(res.tenant.id);
      setCreatedKey(null);
      setOriginPick(null);
    } catch (error) {
      toast(errorMessage(error), 'error');
    } finally {
      setCreatingTenant(false);
    }
  };

  const saveOrigin = async () => {
    if (!originPick) return;
    setSavingOrigin(true);
    try {
      const next = await api.patch<ErpIntegrationStatus>('/admin/integrations/erp', {
        ...tenantBody(currentTenantId),
        originCode: originPick.cod,
      });
      state.setData(next);
      setOriginPick(null);
      toast(`Droguería configurada: ${next.settings.originName}`, 'success');
    } catch (error) {
      toast(errorMessage(error), 'error');
    } finally {
      setSavingOrigin(false);
    }
  };

  const generateKey = async () => {
    if (
      data?.hasIntegrationKey &&
      !window.confirm('Ya existe una clave activa para esta organización. Al generar una nueva, la anterior deja de funcionar. ¿Continuar?')
    ) {
      return;
    }
    setGeneratingKey(true);
    try {
      const result = await api.post<{ key: string; preview: string; createdAt: string; status: ErpIntegrationStatus }>(
        '/admin/integrations/erp/key',
        tenantBody(currentTenantId),
      );
      setCreatedKey({ key: result.key, preview: result.preview, createdAt: result.createdAt });
      state.setData(result.status);
      toast('Clave de integración generada. Cópiala ahora: no se volverá a mostrar completa.', 'success');
    } catch (error) {
      toast(errorMessage(error), 'error');
    } finally {
      setGeneratingKey(false);
    }
  };

  const restoreDemo = async () => {
    if (!window.confirm('Se reemplazará el snapshot actual de esta organización por los datos de demostración. ¿Continuar?')) return;
    setBusyDemo(true);
    try {
      const next = await api.post<ErpIntegrationStatus>('/admin/integrations/erp/demo', tenantBody(currentTenantId));
      state.setData(next);
      toast('Snapshot de demostración restaurado.', 'success');
    } catch (error) {
      toast(errorMessage(error), 'error');
    } finally {
      setBusyDemo(false);
    }
  };

  const pull = async () => {
    setPulling(true);
    try {
      const result = await api.post<{ ok: boolean; version: string; counts: Record<string, number>; status: ErpIntegrationStatus }>(
        '/admin/integrations/erp/pull',
        tenantBody(currentTenantId),
      );
      state.setData(result.status);
      toast(`ERP sincronizado (${result.version})`, 'success');
    } catch (error) {
      toast(errorMessage(error), 'error');
      state.reload();
    } finally {
      setPulling(false);
    }
  };

  if (state.loading && !data) return <LoadingBlock label="Cargando integraciones ERP" />;
  if (state.error && !data) return <ErrorBlock message={state.error} onRetry={state.reload} />;
  if (!data) return null;

  const endpointUrl = `${window.location.origin}${data.endpoint}`;
  const isDemo = data.settings.source === 'demo';
  const connectors = data.connectors ?? [];
  const connections = data.connections ?? {};

  return (
    <div className="space-y-4">
      {/* Organización (tenant) activa */}
      <Panel
        title="Organización activa"
        eyebrow="Cada droguería tiene su propio ERP, credenciales, snapshot, clave y créditos"
        icon={Building2}
        actions={
          <button type="button" className="btn btn-xs btn-ghost" onClick={() => state.reload()} disabled={state.loading}>
            <RefreshCw className={cn('h-3 w-3', state.loading && 'animate-spin')} /> Actualizar
          </button>
        }
        bodyClassName="space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[13px] font-semibold text-mist-50">
              {data.tenant?.name ?? 'Organización actual'}
              {data.tenant?.slug && <span className="ml-2 font-mono text-[10.5px] font-normal text-mist-500">{data.tenant.slug}</span>}
            </div>
            <div className="mt-0.5 text-[11px] leading-snug text-mist-500">
              ID <span className="font-mono text-mist-300">{data.tenantId ?? currentTenantId}</span> · los datos, conexiones y credenciales de esta organización quedan aislados del resto.
            </div>
            {data.tenant && (
              <div className="mt-1 text-[11px] text-mist-500">
                Licencia manual: <strong className="text-mist-200">{fmtInt(data.tenant.maxUsers)} usuario(s)</strong> ·{' '}
                <strong className="text-mist-200">{fmtInt(data.tenant.dailyCreditsPerUser)} crédito(s) diarios</strong> por usuario
              </div>
            )}
          </div>
          {isSuperadmin && tenantList.length > 0 ? (
            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor="erp-tenant-select" className="text-[10.5px] font-medium text-mist-500">
                Cambiar organización
              </label>
              <select
                id="erp-tenant-select"
                className="input !w-auto !py-1.5 text-[11.5px]"
                value={effectiveSelectorValue}
                onChange={(event) => switchTenant(event.target.value)}
              >
                {tenantList.map((tenant) => (
                  <option key={tenant.id} value={tenant.id} disabled={!tenant.active && tenant.id !== data.tenantId}>
                    {tenant.name}
                    {tenant.active ? '' : ' (inactiva)'}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() =>
                  setShowTenantForm((value) => {
                    const next = !value;
                    if (next) {
                      setTenantMaxUsers(String(suggestedLicense.maxUsers));
                      setTenantDailyCredits(String(suggestedLicense.dailyCreditsPerUser));
                    }
                    return next;
                  })
                }
              >
                <Plus className="h-3.5 w-3.5" /> Nueva organización
              </button>
            </div>
          ) : (
            <span className="chip">
              <ShieldCheck className="h-3 w-3 text-signal" /> Multi-tenant aislado
            </span>
          )}
        </div>

        {isSuperadmin && showTenantForm && (
          <div className="space-y-3 rounded-lg border border-line bg-abyss-925/50 p-3.5">
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
              <div>
                <label htmlFor="tenant-name" className="label mb-1.5 block">
                  Nombre de la droguería / organización <span className="text-rose-300">*</span>
                </label>
                <input
                  id="tenant-name"
                  className="input"
                  value={tenantName}
                  onChange={(event) => setTenantName(event.target.value)}
                  placeholder="Droguería Los Andes, C.A."
                  maxLength={80}
                />
              </div>
              <div>
                <label htmlFor="tenant-slug" className="label mb-1.5 block">
                  Identificador (slug) opcional
                </label>
                <input
                  id="tenant-slug"
                  className="input"
                  value={tenantSlug}
                  onChange={(event) => setTenantSlug(event.target.value)}
                  placeholder="drogueria-los-andes"
                  maxLength={40}
                />
              </div>
              <div>
                <label htmlFor="tenant-max-users" className="label mb-1.5 block">
                  <Users className="mr-1 inline h-3 w-3" /> Cantidad de usuarios (licencia) <span className="text-rose-300">*</span>
                </label>
                <input
                  id="tenant-max-users"
                  type="number"
                  min={1}
                  max={500}
                  step={1}
                  className="input"
                  value={tenantMaxUsers}
                  onChange={(event) => setTenantMaxUsers(event.target.value)}
                />
              </div>
              <div>
                <label htmlFor="tenant-daily-credits" className="label mb-1.5 block">
                  <Coins className="mr-1 inline h-3 w-3" /> Créditos diarios máx. por usuario <span className="text-rose-300">*</span>
                </label>
                <input
                  id="tenant-daily-credits"
                  type="number"
                  min={1}
                  max={10000}
                  step={1}
                  className="input"
                  value={tenantDailyCredits}
                  onChange={(event) => setTenantDailyCredits(event.target.value)}
                />
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-line bg-abyss-900/50 px-3 py-2">
              <div className="text-[11px] leading-relaxed text-mist-500">
                <strong className="text-signal">Sugerido por Updata:</strong> {fmtInt(suggestedLicense.maxUsers)} usuario(s) y{' '}
                {fmtInt(suggestedLicense.dailyCreditsPerUser)} crédito(s) diarios por usuario. Capacidad diaria total:{' '}
                <strong className="text-mist-200">
                  {fmtInt(Math.max(0, Number(tenantMaxUsers) || 0) * Math.max(0, Number(tenantDailyCredits) || 0))} crédito(s)
                </strong>
                .
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  className="btn btn-xs btn-ghost"
                  onClick={() => {
                    setTenantMaxUsers(String(suggestedLicense.maxUsers));
                    setTenantDailyCredits(String(suggestedLicense.dailyCreditsPerUser));
                  }}
                >
                  Usar sugerido
                </button>
                <button type="button" className="btn btn-sm btn-primary" onClick={() => void createTenant()} disabled={creatingTenant}>
                  {creatingTenant ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />} Crear organización
                </button>
              </div>
            </div>
          </div>
        )}
      </Panel>

      {/* Resumen de estado */}
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard
          label="Estado del snapshot"
          value={isDemo ? 'Demostración' : 'ERP conectado'}
          sub={data.settings.lastSyncAt ? `Última sincronización ${timeAgo(data.settings.lastSyncAt)}` : 'Aún sin sincronizaciones reales'}
          icon={Database}
          tone={isDemo ? 'amber' : 'signal'}
        />
        <StatCard
          label="Snapshot activo"
          value={data.settings.snapshotVersion}
          sub={`Generado ${fmtDate(data.datasetGeneratedAt, true)}`}
          icon={RefreshCw}
          tone="default"
        />
        <StatCard
          label="Pedidos en el snapshot"
          value={fmtInt(data.counts.pedidos)}
          sub={`${fmtInt(data.counts.cuentas)} cuentas · ${fmtInt(data.counts.productos)} productos`}
          icon={Building2}
          tone="default"
        />
        <StatCard
          label="Cartera e inventario"
          value={`${fmtInt(data.counts.cuentas_por_cobrar)} CxC`}
          sub={`${fmtInt(data.counts.cobros)} cobros · ${fmtInt(data.counts.inventario)} lotes`}
          icon={CloudDownload}
          tone="default"
        />
      </div>

      {isDemo && (
        <div className="flex items-start gap-2 rounded-lg border border-amber/30 bg-amber/[0.06] px-3.5 py-2.5 text-[11.5px] leading-relaxed text-amber-soft">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            El tablero gerencial y la inteligencia de farmacias de esta organización están usando un <strong>snapshot de demostración</strong>. Cuando un
            conector o tu ERP envíen el primer snapshot real, los indicadores se reemplazarán automáticamente. Mientras tanto puedes explorar los módulos en{' '}
            <Link to="/gerencia" className="font-semibold underline underline-offset-2">Tablero gerencial</Link> y{' '}
            <Link to="/drogueria" className="font-semibold underline underline-offset-2">Inteligencia de farmacias</Link>.
          </span>
        </div>
      )}

      {/* Conectores nativos */}
      <Panel
        title="Conectores ERP"
        eyebrow="Odoo · WooCommerce · Magento · ERPNext · Dolibarr · SAP Business One · SAP S/4HANA"
        icon={Plug}
        bodyClassName="space-y-3"
      >
        <p className="text-[11.5px] leading-relaxed text-mist-400">
          Configura directamente el ERP de esta organización sin escribir código. Las credenciales se cifran en el servidor (AES-256-GCM) y nunca se devuelven
          al navegador. Usa <strong className="text-mist-200">Probar conexión</strong> para validar el acceso y <strong className="text-mist-200">Sincronizar ahora</strong> para
          reemplazar el snapshot de la organización con datos reales de clientes, productos, pedidos, cartera e inventario.
        </p>
        {connectors.length === 0 ? (
          <div className="rounded-lg border border-line bg-abyss-925/50 px-3.5 py-3 text-[11.5px] text-mist-500">
            No hay conectores disponibles en este servidor.
          </div>
        ) : (
          <div className="space-y-2.5">
            {connectors.map((connector) => (
              <ConnectorCard
                key={`${currentTenantId}-${connector.id}`}
                connector={connector}
                connection={connections[connector.id as ConnectorId]}
                tenantId={currentTenantId}
                canManage={canManage}
                toast={toast}
                onStatus={(status) => state.setData(status)}
                onReload={() => state.reload()}
              />
            ))}
          </div>
        )}
      </Panel>

      {/* Droguería origen */}
      <Panel
        title="Droguería y origen de mercado"
        eyebrow="Entidad del catálogo usada para la inteligencia de farmacias"
        icon={Building2}
        actions={
          canManage ? (
            <Link to="/drogueria" className="btn btn-xs btn-ghost">
              Ver inteligencia <ArrowUpRight className="h-3 w-3" />
            </Link>
          ) : null
        }
        bodyClassName="space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-abyss-900/50 px-3.5 py-3">
          <div className="min-w-0">
            <div className="text-[13px] font-semibold text-mist-50">{data.settings.originName}</div>
            <div className="mt-0.5 text-[11px] text-mist-500">
              Código de entidad <span className="font-mono text-mist-300">#{data.settings.originCode}</span> · usado como origen para oportunidades, share of wallet y cross-sell.
            </div>
          </div>
          <span className="chip">
            <ShieldCheck className="h-3 w-3 text-signal" /> Origen activo
          </span>
        </div>
        {canManage && (
          <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end">
            <div>
              <div className="label mb-2">Cambiar droguería del catálogo</div>
              <EntitySearchInput
                placeholder="Buscar droguería por nombre, RIF o código…"
                onSelect={(selected) => setOriginPick({ cod: selected.cod_entidad, name: selected.razon_social })}
                clearOnSelect
              />
              {originPick && (
                <p className="mt-1.5 text-[11px] text-mist-500">
                  Seleccionada: <span className="font-medium text-mist-200">{originPick.name}</span> · #{originPick.cod}
                </p>
              )}
            </div>
            <button type="button" className="btn btn-sm btn-primary" onClick={() => void saveOrigin()} disabled={!originPick || savingOrigin}>
              <Save className="h-3.5 w-3.5" /> Guardar droguería
            </button>
          </div>
        )}
      </Panel>

      {/* Conexión del ERP: ingesta por push */}
      <Panel
        title="Recepción por snapshot (push)"
        eyebrow="Alternativa universal para ERP propios o middleware"
        icon={Server}
        actions={
          <button type="button" className="btn btn-xs btn-ghost" onClick={() => state.reload()} disabled={state.loading}>
            <RefreshCw className={cn('h-3 w-3', state.loading && 'animate-spin')} /> Actualizar estado
          </button>
        }
        bodyClassName="space-y-4"
      >
        <div className="grid gap-3 lg:grid-cols-2">
          <div className="rounded-lg border border-line bg-abyss-900/50 p-3">
            <div className="label mb-1.5">Endpoint de recepción (push)</div>
            <div className="flex items-center gap-2">
              <code className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap rounded border border-line bg-abyss-925 px-2.5 py-2 font-mono text-[10.5px] text-mist-200">
                POST {endpointUrl}
              </code>
              <button type="button" className="btn btn-xs btn-ghost shrink-0" onClick={() => void copy(endpointUrl, 'Endpoint')}>
                <Copy className="h-3 w-3" /> Copiar
              </button>
            </div>
            <p className="mt-2 text-[11px] leading-relaxed text-mist-500">
              Encabezado obligatorio: <code className="rounded bg-abyss-925 px-1 py-0.5 font-mono text-[10px] text-mist-300">x-integration-key: &lt;clave&gt;</code>{' '}
              (también se acepta <code className="rounded bg-abyss-925 px-1 py-0.5 font-mono text-[10px] text-mist-300">Authorization: Bearer …</code>). El cuerpo es un snapshot JSON
              normalizado; la clave identifica a esta organización y el snapshot se guarda solo en su tenant.
            </p>
          </div>

          <div className="rounded-lg border border-line bg-abyss-900/50 p-3">
            <div className="flex items-center justify-between gap-2">
              <div className="label">Clave de integración de la organización</div>
              {data.hasIntegrationKey ? (
                <span className="inline-flex items-center gap-1 text-[10.5px] font-medium text-emerald-300">
                  <CheckCircle2 className="h-3 w-3" /> Activa
                </span>
              ) : (
                <span className="text-[10.5px] font-medium text-amber-300">No configurada</span>
              )}
            </div>
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
              <div className="text-[11.5px] text-mist-400">
                {data.settings.integrationKeyPreview ? (
                  <>
                    <span className="font-mono text-mist-200">{data.settings.integrationKeyPreview}</span>
                    {data.settings.integrationKeyCreatedAt && (
                      <span className="ml-2 text-[10.5px] text-mist-500">creada {timeAgo(data.settings.integrationKeyCreatedAt)}</span>
                    )}
                  </>
                ) : (
                  'Genera una clave para que el ERP pueda enviar sincronizaciones.'
                )}
              </div>
              {canManage && (
                <button type="button" className="btn btn-sm" onClick={() => void generateKey()} disabled={generatingKey}>
                  <KeyRound className="h-3.5 w-3.5" /> {data.hasIntegrationKey ? 'Rotar clave' : 'Generar clave'}
                </button>
              )}
            </div>
            {createdKey && (
              <div className="mt-3 rounded-md border border-emerald-400/35 bg-emerald-400/[0.07] p-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="text-[10.5px] font-semibold uppercase tracking-[0.08em] text-emerald-200">Copia esta clave ahora (solo se muestra una vez)</div>
                  <button type="button" className="btn btn-xs btn-ghost" onClick={() => void copy(createdKey.key, 'Clave')}>
                    <Copy className="h-3 w-3" /> Copiar
                  </button>
                </div>
                <code className="mt-1.5 block break-all rounded border border-line bg-abyss-925 px-2 py-1.5 font-mono text-[10.5px] text-mist-100">
                  {createdKey.key}
                </code>
              </div>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-line bg-abyss-925/50 px-3.5 py-3">
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => void pull()}
            disabled={!canManage || pulling || !data.pullConfigured}
            title={data.pullConfigured ? 'Consultar el ERP configurado en ERP_SYNC_URL' : 'Configura ERP_SYNC_URL (y ERP_SYNC_TOKEN) en server/.env para habilitar la sincronización saliente'}
          >
            <CloudDownload className="h-3.5 w-3.5" /> {pulling ? 'Sincronizando…' : 'Sincronizar desde ERP_SYNC_URL'}
          </button>
          <span className="text-[11px] text-mist-500">
            {data.pullConfigured
              ? 'Sincronización saliente genérica configurada por variables de entorno del servidor (se guarda en la organización activa).'
              : 'Modo saliente genérico no configurado: usa los conectores nativos o define ERP_SYNC_URL y ERP_SYNC_TOKEN en server/.env.'}
          </span>
          {canManage && (
            <button type="button" className="btn btn-sm btn-ghost ml-auto" onClick={() => void restoreDemo()} disabled={busyDemo}>
              <RotateCcw className="h-3.5 w-3.5" /> Restaurar datos demo
            </button>
          )}
        </div>
        <div className="rounded-lg border border-line bg-abyss-900/40 px-3.5 py-2.5 text-[11px] leading-relaxed text-mist-500">
          <strong className="text-mist-300">Estado de la última sincronización:</strong> {data.settings.lastSyncMessage}
          {data.settings.lastSyncAt && <span className="ml-1">({fmtDate(data.settings.lastSyncAt, true)})</span>}
          {data.ranges.ordersFrom && (
            <span className="block">
              Pedidos disponibles en el snapshot: {data.ranges.ordersFrom} → {data.ranges.ordersTo}.
            </span>
          )}
        </div>
      </Panel>

      {/* Contrato de integración */}
      <Panel title="Contrato del snapshot ERP" eyebrow="Estructura flexible · campos aceptados en español o inglés" icon={Database} bodyClassName="space-y-3">
        <p className="text-[11.5px] leading-relaxed text-mist-400">
          El ERP (o un middleware) envía un snapshot JSON con <strong className="text-mist-200">cuentas</strong> (farmacias/clientes),{' '}
          <strong className="text-mist-200">productos</strong> y <strong className="text-mist-200">pedidos</strong> como mínimo. Opcionalmente puede incluir{' '}
          <code className="rounded bg-abyss-900 px-1 py-0.5 font-mono text-[10px]">cuentas_por_cobrar</code>,{' '}
          <code className="rounded bg-abyss-900 px-1 py-0.5 font-mono text-[10px]">cobros</code> e{' '}
          <code className="rounded bg-abyss-900 px-1 py-0.5 font-mono text-[10px]">inventario</code>. Los conectores nativos generan exactamente este contrato.
        </p>
        <ul className="grid gap-1.5 text-[11px] leading-snug text-mist-500 sm:grid-cols-2">
          <li>• <strong className="text-mist-300">cuentas</strong>: <code className="font-mono">codigo</code>, <code className="font-mono">nombre</code>, <code className="font-mono">cod_entidad</code> (opcional, enlaza al catálogo), estado/ciudad/zona, vendedor, crédito.</li>
          <li>• <strong className="text-mist-300">productos</strong>: <code className="font-mono">sku</code>, <code className="font-mono">nombre</code>, categoría, laboratorio, <code className="font-mono">precio_usd</code>, costo, stock mínimo.</li>
          <li>• <strong className="text-mist-300">pedidos</strong>: <code className="font-mono">id</code>, <code className="font-mono">codigo_cliente</code>, <code className="font-mono">fecha</code>, estado, líneas con sku/cantidad/precio.</li>
          <li>• <strong className="text-mist-300">cuentas_por_cobrar</strong>: factura, fechas de emisión/vencimiento, monto, abonado y saldo en USD.</li>
          <li>• <strong className="text-mist-300">cobros</strong>: fecha, cliente, monto USD (o monto Bs + tasa), método y referencia.</li>
          <li>• <strong className="text-mist-300">inventario</strong>: sku, lote, cantidad, reservado, vencimiento, almacén y costo.</li>
        </ul>
        <p className="text-[10.5px] leading-relaxed text-mist-500">
          Límites por snapshot: 5.000 cuentas, 3.000 productos, 8.000 pedidos, 15.000 CxC, 15.000 cobros y 10.000 lotes. El cuerpo máximo es 6 MB.
          Cada envío reemplaza el snapshot anterior de la organización de forma atómica.
        </p>
        <details className="rounded-lg border border-line bg-abyss-900/50">
          <summary className="cursor-pointer px-3.5 py-2.5 text-[11.5px] font-semibold text-mist-200">Ver ejemplo de snapshot JSON</summary>
          <div className="border-t border-line p-3">
            <div className="mb-2 flex justify-end">
              <button type="button" className="btn btn-xs btn-ghost" onClick={() => void copy(SNAPSHOT_EXAMPLE, 'Ejemplo JSON')}>
                <Copy className="h-3 w-3" /> Copiar ejemplo
              </button>
            </div>
            <pre className="max-h-80 overflow-auto rounded-md border border-line bg-abyss-950/70 p-3 font-mono text-[10.5px] leading-relaxed text-mist-300">
              {SNAPSHOT_EXAMPLE}
            </pre>
          </div>
        </details>
      </Panel>
    </div>
  );
}
