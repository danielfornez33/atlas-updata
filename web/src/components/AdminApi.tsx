import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Code2,
  Copy,
  KeyRound,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Trash2,
  Webhook,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useAsync } from '../lib/hooks';
import { cn, errorMessage, fmtDate, timeAgo } from '../lib/format';
import type { ApiKeyRecord, ApiKeysResponse, ApiScope, WebhookDelivery, WebhookRecord, WebhooksResponse } from '../lib/types';
import { ErrorBlock, LoadingBlock, Panel, StatCard } from './ui';

const DEFAULT_SCOPES: ApiScope[] = ['catalog:read', 'erp:read', 'credits:read', 'rates:read'];

interface AiUsageResponse {
  date: string;
  provider: string;
  model: string;
  limits: { dailyRequestsPerUser: number; dailyRequestsPerTenant: number; maxOutputTokens: number };
  tenantUsage: { requests: number; localAnswers: number; promptTokens: number; completionTokens: number; estimatedCostUsd: number };
  users: Array<{ userId: string; name: string; email: string; requests: number; localAnswers: number; promptTokens: number; completionTokens: number; estimatedCostUsd: number }>;
}

function tenantBody(tenantId: string): Record<string, unknown> {
  return tenantId ? { tenantId } : {};
}

function tenantQuery(tenantId: string): string {
  return tenantId ? `?tenantId=${encodeURIComponent(tenantId)}` : '';
}

const ENDPOINTS: Array<{ method: string; path: string; scope: ApiScope | '—'; description: string }> = [
  { method: 'GET', path: '/me', scope: '—', description: 'Información de la clave, organización y permisos.' },
  { method: 'GET', path: '/catalog/facets', scope: 'catalog:read', description: 'Facetas de tipos y estados del catálogo.' },
  { method: 'GET', path: '/catalog/entities', scope: 'catalog:read', description: 'Búsqueda paginada: q, tipo, estado, segmento, page, pageSize, sort.' },
  { method: 'GET', path: '/catalog/entities/:cod', scope: 'catalog:read', description: 'Ficha de una entidad (contactos protegidos).' },
  { method: 'GET', path: '/catalog/entities/:cod/intel', scope: 'catalog:read', description: 'Inteligencia de mercado de la entidad (meses=1..36).' },
  { method: 'GET', path: '/credits', scope: 'credits:read', description: 'Plan, saldo compartido, consumo y movimientos recientes.' },
  { method: 'POST', path: '/credits/reveal', scope: 'contacts:reveal', description: 'Revela un campo de contacto consumiendo créditos: { cod_entidad, field }.' },
  { method: 'GET', path: '/rates/bcv', scope: 'rates:read', description: 'Tasas oficiales BCV de Dólar y Euro.' },
  { method: 'GET', path: '/erp/status', scope: 'erp:read', description: 'Estado del snapshot ERP, origen, conteos y conectores.' },
  { method: 'GET', path: '/erp/snapshot', scope: 'erp:read', description: 'Snapshot normalizado del ERP de la organización.' },
  { method: 'GET', path: '/erp/dashboard', scope: 'erp:read', description: 'Tablero gerencial por rango de fechas (from, to).' },
  { method: 'POST', path: '/erp/snapshot', scope: 'erp:write', description: 'Envía o reemplaza el snapshot normalizado del ERP.' },
];

export function AdminApi({
  canManage,
  toast,
}: {
  canManage: boolean;
  toast: (message: string, kind?: 'success' | 'error' | 'info' | 'warning') => void;
}) {
  const { user } = useAuth();
  const [selectedTenantId, setSelectedTenantId] = useState('');
  const state = useAsync<ApiKeysResponse>(
    () => api.get<ApiKeysResponse>('/admin/api-keys', selectedTenantId ? { tenantId: selectedTenantId } : undefined),
    [selectedTenantId],
  );
  const data = state.data;
  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState('');
  const [scopes, setScopes] = useState<ApiScope[]>(DEFAULT_SCOPES);
  const [expiresAt, setExpiresAt] = useState('');
  const [creating, setCreating] = useState(false);
  const [createdKey, setCreatedKey] = useState<{ key: string; record: ApiKeyRecord } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const aiUsageState = useAsync<AiUsageResponse>(
    () => api.get<AiUsageResponse>('/admin/ai/usage', selectedTenantId ? { tenantId: selectedTenantId } : undefined),
    [selectedTenantId],
  );
  const webhooksState = useAsync<WebhooksResponse>(
    () => api.get<WebhooksResponse>('/admin/webhooks', selectedTenantId ? { tenantId: selectedTenantId } : undefined),
    [selectedTenantId],
  );
  const webhookData = webhooksState.data;
  const [webhookOpen, setWebhookOpen] = useState(false);
  const [whName, setWhName] = useState('');
  const [whUrl, setWhUrl] = useState('');
  const [whDescription, setWhDescription] = useState('');
  const [whEvents, setWhEvents] = useState<string[]>(['payment.approved', 'erp.sync.error']);
  const [whSecret, setWhSecret] = useState<{ secret: string; webhook: WebhookRecord } | null>(null);
  const [whBusy, setWhBusy] = useState<string | null>(null);

  const currentTenantId = data?.tenant?.id || selectedTenantId || user?.tenantId || '';
  const isSuperadmin = user?.roleId === 'superadmin';
  const baseUrl = `${window.location.origin}${data?.baseUrl ?? '/api/v1'}`;
  const activeKeys = useMemo(() => (data?.keys ?? []).filter((key) => key.active).length, [data?.keys]);

  const copy = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast(`${label} copiado al portapapeles`, 'success');
    } catch {
      toast('No se pudo copiar automáticamente. Selecciona el texto manualmente.', 'error');
    }
  };

  const reloadOrPatch = (updater: (prev: ApiKeysResponse) => ApiKeysResponse) => {
    state.setData((prev) => (prev ? updater(prev) : prev));
  };

  const toggleScope = (scope: ApiScope) => {
    setScopes((prev) => (prev.includes(scope) ? prev.filter((item) => item !== scope) : [...prev, scope]));
  };

  const createKey = async () => {
    if (name.trim().length < 2) {
      toast('Indica un nombre para la clave (mínimo 2 caracteres).', 'error');
      return;
    }
    if (scopes.length === 0) {
      toast('Selecciona al menos un permiso.', 'error');
      return;
    }
    setCreating(true);
    try {
      const res = await api.post<{ key: string; record: ApiKeyRecord }>('/admin/api-keys', {
        ...tenantBody(currentTenantId),
        name: name.trim(),
        scopes,
        expiresAt: expiresAt || null,
      });
      setCreatedKey({ key: res.key, record: res.record });
      setName('');
      setExpiresAt('');
      setScopes(DEFAULT_SCOPES);
      setCreateOpen(false);
      reloadOrPatch((prev) => ({ ...prev, keys: [res.record, ...prev.keys] }));
      toast(`Clave «${res.record.name}» creada. Cópiala ahora: no se mostrará de nuevo.`, 'success');
    } catch (error) {
      toast(errorMessage(error), 'error');
    } finally {
      setCreating(false);
    }
  };

  const toggleActive = async (record: ApiKeyRecord) => {
    setBusyId(record.id);
    try {
      const res = await api.patch<{ record: ApiKeyRecord }>(
        `/admin/api-keys/${record.id}${tenantQuery(currentTenantId)}`,
        { ...tenantBody(currentTenantId), active: !record.active },
      );
      reloadOrPatch((prev) => ({
        ...prev,
        keys: prev.keys.map((item) => (item.id === record.id ? res.record : item)),
      }));
      toast(res.record.active ? `Clave «${res.record.name}» reactivada.` : `Clave «${res.record.name}» revocada.`, 'success');
    } catch (error) {
      toast(errorMessage(error), 'error');
    } finally {
      setBusyId(null);
    }
  };

  const rotate = async (record: ApiKeyRecord) => {
    if (!window.confirm(`Se generará una nueva clave para «${record.name}». La clave anterior dejará de funcionar inmediatamente. ¿Continuar?`)) {
      return;
    }
    setBusyId(record.id);
    try {
      const res = await api.post<{ key: string; record: ApiKeyRecord }>(
        `/admin/api-keys/${record.id}/rotate${tenantQuery(currentTenantId)}`,
        tenantBody(currentTenantId),
      );
      setCreatedKey({ key: res.key, record: res.record });
      reloadOrPatch((prev) => ({
        ...prev,
        keys: prev.keys.map((item) => (item.id === res.record.id ? res.record : item)),
      }));
      toast(`Clave «${res.record.name}» rotada. Copia la nueva clave ahora.`, 'success');
    } catch (error) {
      toast(errorMessage(error), 'error');
    } finally {
      setBusyId(null);
    }
  };

  const remove = async (record: ApiKeyRecord) => {
    if (!window.confirm(`Se eliminará permanentemente la clave «${record.name}». Las aplicaciones que la usen dejarán de tener acceso. ¿Continuar?`)) {
      return;
    }
    setBusyId(record.id);
    try {
      await api.delete(`/admin/api-keys/${record.id}${tenantQuery(currentTenantId)}`);
      reloadOrPatch((prev) => ({ ...prev, keys: prev.keys.filter((item) => item.id !== record.id) }));
      if (createdKey?.record.id === record.id) setCreatedKey(null);
      toast(`Clave «${record.name}» eliminada.`, 'success');
    } catch (error) {
      toast(errorMessage(error), 'error');
    } finally {
      setBusyId(null);
    }
  };

  const reloadWebhooks = (
    updater?: (prev: WebhooksResponse) => WebhooksResponse,
  ) => {
    if (updater) webhooksState.setData((prev) => (prev ? updater(prev) : prev));
    else webhooksState.reload();
  };

  const createWebhook = async () => {
    if (whName.trim().length < 2) {
      toast('Indica un nombre para el webhook.', 'error');
      return;
    }
    if (!/^https?:\/\//i.test(whUrl.trim())) {
      toast('La URL debe iniciar con http:// o https://.', 'error');
      return;
    }
    if (!whEvents.length) {
      toast('Selecciona al menos un evento.', 'error');
      return;
    }
    setWhBusy('create');
    try {
      const res = await api.post<{ webhook: WebhookRecord; secret: string }>('/admin/webhooks', {
        ...tenantBody(currentTenantId),
        name: whName.trim(),
        url: whUrl.trim(),
        events: whEvents,
        description: whDescription.trim(),
      });
      setWhSecret({ secret: res.secret, webhook: res.webhook });
      setWhName('');
      setWhUrl('');
      setWhDescription('');
      setWebhookOpen(false);
      reloadWebhooks((prev) => ({ ...prev, webhooks: [res.webhook, ...prev.webhooks] }));
      toast(`Webhook «${res.webhook.name}» creado. Copia el secreto ahora.`, 'success');
    } catch (error) {
      toast(errorMessage(error), 'error');
    } finally {
      setWhBusy(null);
    }
  };

  const toggleWebhook = async (record: WebhookRecord) => {
    setWhBusy(record.id);
    try {
      const res = await api.patch<{ webhook: WebhookRecord }>(
        `/admin/webhooks/${record.id}${tenantQuery(currentTenantId)}`,
        { ...tenantBody(currentTenantId), active: !record.active },
      );
      reloadWebhooks((prev) => ({ ...prev, webhooks: prev.webhooks.map((item) => (item.id === record.id ? res.webhook : item)) }));
      toast(res.webhook.active ? `Webhook «${res.webhook.name}» activado.` : `Webhook «${res.webhook.name}» pausado.`, 'success');
    } catch (error) {
      toast(errorMessage(error), 'error');
    } finally {
      setWhBusy(null);
    }
  };

  const testWebhook = async (record: WebhookRecord) => {
    setWhBusy(record.id);
    try {
      const res = await api.post<{ delivery: WebhookDelivery }>(
        `/admin/webhooks/${record.id}/test${tenantQuery(currentTenantId)}`,
        tenantBody(currentTenantId),
      );
      reloadWebhooks((prev) => ({ ...prev, deliveries: [res.delivery, ...prev.deliveries].slice(0, 50) }));
      toast(
        res.delivery.status === 'success'
          ? `Webhook de prueba entregado (HTTP ${res.delivery.statusCode ?? 200}).`
          : `El webhook falló: ${res.delivery.error ?? res.delivery.statusCode ?? 'sin respuesta'}.`,
        res.delivery.status === 'success' ? 'success' : 'error',
      );
    } catch (error) {
      toast(errorMessage(error), 'error');
    } finally {
      setWhBusy(null);
    }
  };

  const rotateWebhookSecret = async (record: WebhookRecord) => {
    if (!window.confirm(`Se generará un nuevo secreto para «${record.name}». El secreto anterior dejará de validar firmas. ¿Continuar?`)) return;
    setWhBusy(record.id);
    try {
      const res = await api.post<{ webhook: WebhookRecord; secret: string }>(
        `/admin/webhooks/${record.id}/rotate-secret${tenantQuery(currentTenantId)}`,
        tenantBody(currentTenantId),
      );
      setWhSecret({ secret: res.secret, webhook: res.webhook });
      reloadWebhooks((prev) => ({ ...prev, webhooks: prev.webhooks.map((item) => (item.id === record.id ? res.webhook : item)) }));
      toast('Secreto del webhook rotado. Cópialo ahora.', 'success');
    } catch (error) {
      toast(errorMessage(error), 'error');
    } finally {
      setWhBusy(null);
    }
  };

  const deleteWebhook = async (record: WebhookRecord) => {
    if (!window.confirm(`Se eliminará el webhook «${record.name}». ¿Continuar?`)) return;
    setWhBusy(record.id);
    try {
      await api.delete(`/admin/webhooks/${record.id}${tenantQuery(currentTenantId)}`);
      reloadWebhooks((prev) => ({ ...prev, webhooks: prev.webhooks.filter((item) => item.id !== record.id) }));
      if (whSecret?.webhook.id === record.id) setWhSecret(null);
      toast(`Webhook «${record.name}» eliminado.`, 'success');
    } catch (error) {
      toast(errorMessage(error), 'error');
    } finally {
      setWhBusy(null);
    }
  };

  if (state.loading && !data) return <LoadingBlock label="Cargando claves de API" />;
  if (state.error && !data) return <ErrorBlock message={state.error} onRetry={state.reload} />;
  if (!data) return null;

  const curlExample = `curl -H "Authorization: Bearer upd_live_${'•'.repeat(12)}" \\\n  "${baseUrl}/catalog/entities?segmento=comercial&page=1&pageSize=10"`;

  return (
    <div className="space-y-4">
      <Panel
        title="Organización"
        eyebrow="Las claves de API y sus permisos pertenecen a una sola droguería"
        icon={Webhook}
        actions={
          <button type="button" className="btn btn-xs btn-ghost" onClick={() => state.reload()} disabled={state.loading}>
            <RefreshCw className={cn('h-3 w-3', state.loading && 'animate-spin')} /> Actualizar
          </button>
        }
        bodyClassName="space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[13px] font-semibold text-mist-50">{data.tenant?.name ?? 'Organización actual'}</div>
            <div className="mt-0.5 text-[11px] leading-snug text-mist-500">
              Las claves solo pueden consultar los datos de esta organización. Los datos de contacto siguen protegidos por créditos.
            </div>
          </div>
          {isSuperadmin && (data.tenants?.length ?? 0) > 0 ? (
            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor="api-tenant-select" className="text-[10.5px] font-medium text-mist-500">
                Organización
              </label>
              <select
                id="api-tenant-select"
                className="input !w-auto !py-1.5 text-[11.5px]"
                value={selectedTenantId || data.tenant?.id || user?.tenantId || ''}
                onChange={(event) => {
                  setSelectedTenantId(event.target.value);
                  setCreatedKey(null);
                  setCreateOpen(false);
                }}
              >
                {(data.tenants ?? []).map((tenant) => (
                  <option key={tenant.id} value={tenant.id} disabled={!tenant.active}>
                    {tenant.name}
                    {tenant.active ? '' : ' (inactiva)'}
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <span className="chip">
              <ShieldCheck className="h-3 w-3 text-signal" /> Acceso aislado por organización
            </span>
          )}
        </div>
      </Panel>

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard label="Claves activas" value={String(activeKeys)} sub={`${data.keys.length} clave(s) en total`} icon={KeyRound} tone="signal" />
        <StatCard label="Versión de API" value="v1" sub="REST JSON sobre HTTPS" icon={Code2} tone="default" />
        <StatCard label="Autenticación" value="Bearer" sub="Authorization: Bearer upd_live_… o x-api-key" icon={ShieldCheck} tone="default" />
        <StatCard label="Datos de contacto" value="Con créditos" sub="POST /api/v1/credits/reveal" icon={Lock} tone="amber" />
      </div>

      {createdKey && (
        <div className="rounded-xl border border-emerald-400/35 bg-emerald-400/[0.06] p-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-[12px] font-semibold text-emerald-200">
                <CheckCircle2 className="h-4 w-4" /> Clave «{createdKey.record.name}» generada
              </div>
              <p className="mt-1 text-[11px] leading-relaxed text-mist-400">
                Copia esta clave ahora. Por seguridad no se volverá a mostrar completa y solo se guarda su hash.
              </p>
            </div>
            <button type="button" className="btn btn-xs btn-ghost" onClick={() => setCreatedKey(null)} aria-label="Cerrar clave generada">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <code className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap rounded-md border border-line bg-abyss-925 px-3 py-2 font-mono text-[11px] text-mist-100">
              {createdKey.key}
            </code>
            <button type="button" className="btn btn-sm btn-primary" onClick={() => void copy(createdKey.key, 'Clave de API')}>
              <Copy className="h-3.5 w-3.5" /> Copiar clave
            </button>
          </div>
          <div className="mt-2 text-[10.5px] text-mist-500">
            Permisos: {createdKey.record.scopes.join(' · ')}
            {createdKey.record.expiresAt ? ` · expira ${fmtDate(createdKey.record.expiresAt, true)}` : ' · sin expiración'}
          </div>
        </div>
      )}

      <Panel
        title="Claves de API"
        eyebrow="Credenciales para que otras aplicaciones consuman Updata"
        icon={KeyRound}
        actions={
          canManage ? (
            <button type="button" className="btn btn-sm btn-primary" onClick={() => setCreateOpen((value) => !value)}>
              <Plus className="h-3.5 w-3.5" /> Nueva clave
            </button>
          ) : null
        }
        bodyClassName="space-y-4"
      >
        {canManage && createOpen && (
          <div className="space-y-3 rounded-lg border border-line bg-abyss-925/50 p-3.5">
            <div className="grid gap-3 md:grid-cols-2">
              <div>
                <label htmlFor="api-key-name" className="label mb-1.5 block">
                  Nombre de la aplicación o clave <span className="text-rose-300">*</span>
                </label>
                <input
                  id="api-key-name"
                  className="input"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="App móvil de vendedores, Power BI, integrador…"
                  maxLength={80}
                />
              </div>
              <div>
                <label htmlFor="api-key-expiry" className="label mb-1.5 block">
                  Expiración opcional
                </label>
                <input
                  id="api-key-expiry"
                  type="date"
                  className="input"
                  value={expiresAt}
                  onChange={(event) => setExpiresAt(event.target.value)}
                />
                <p className="mt-1 text-[10.5px] text-mist-500">Déjala vacía para una clave sin vencimiento.</p>
              </div>
            </div>
            <div>
              <div className="label mb-2">Permisos de la clave (scopes)</div>
              <div className="grid gap-2 sm:grid-cols-2">
                {data.scopes.map((scope) => {
                  const checked = scopes.includes(scope.key);
                  return (
                    <label
                      key={scope.key}
                      className={cn(
                        'flex cursor-pointer items-start gap-2.5 rounded-lg border p-2.5 transition-colors',
                        checked ? 'border-signal/40 bg-signal/[0.06]' : 'border-line bg-abyss-900/50 hover:border-line-strong',
                      )}
                    >
                      <input
                        type="checkbox"
                        className="mt-0.5 h-4 w-4 accent-[var(--accent)]"
                        checked={checked}
                        onChange={() => toggleScope(scope.key)}
                      />
                      <span className="min-w-0">
                        <span className="block text-[11.5px] font-semibold text-mist-100">{scope.label}</span>
                        <span className="mt-0.5 block text-[10.5px] leading-snug text-mist-500">{scope.description}</span>
                        <code className="mt-1 inline-block rounded bg-abyss-925 px-1 py-0.5 font-mono text-[9.5px] text-mist-400">{scope.key}</code>
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2">
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => setCreateOpen(false)}>
                Cancelar
              </button>
              <button type="button" className="btn btn-sm btn-primary" onClick={() => void createKey()} disabled={creating}>
                {creating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <KeyRound className="h-3.5 w-3.5" />} Generar clave
              </button>
            </div>
          </div>
        )}

        {data.keys.length === 0 ? (
          <div className="rounded-lg border border-dashed border-line bg-abyss-925/40 px-4 py-6 text-center">
            <KeyRound className="mx-auto h-6 w-6 text-mist-500" />
            <div className="mt-2 text-[12.5px] font-semibold text-mist-100">Aún no hay claves de API</div>
            <p className="mx-auto mt-1 max-w-md text-[11px] leading-relaxed text-mist-500">
              Crea una clave para conectar aplicaciones móviles, integradores, hojas de cálculo o herramientas de BI con los datos de esta organización.
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {data.keys.map((record) => {
              const expired = Boolean(record.expiresAt && Date.parse(record.expiresAt) <= Date.now());
              const busy = busyId === record.id;
              return (
                <div key={record.id} className="rounded-lg border border-line bg-abyss-900/40 p-3.5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[12.5px] font-semibold text-mist-50">{record.name}</span>
                        {record.active && !expired ? (
                          <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/30 bg-emerald-400/[0.08] px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                            <CheckCircle2 className="h-3 w-3" /> Activa
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full border border-amber/30 bg-amber/[0.08] px-2 py-0.5 text-[10px] font-semibold text-amber-300">
                            <AlertTriangle className="h-3 w-3" /> {expired ? 'Vencida' : 'Revocada'}
                          </span>
                        )}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10.5px] text-mist-500">
                        <span className="font-mono text-mist-300">{record.preview}</span>
                        <span>Creada {timeAgo(record.createdAt)} por {record.createdByName || '—'}</span>
                        <span>{record.lastUsedAt ? `Último uso ${timeAgo(record.lastUsedAt)}` : 'Sin uso aún'}</span>
                        <span>{record.expiresAt ? `Expira ${fmtDate(record.expiresAt, true)}` : 'Sin expiración'}</span>
                      </div>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {record.scopes.map((scope) => (
                          <span key={scope} className="rounded border border-line bg-abyss-925 px-1.5 py-0.5 font-mono text-[9.5px] text-mist-400">
                            {scope}
                          </span>
                        ))}
                      </div>
                    </div>
                    {canManage && (
                      <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          className="btn btn-xs btn-ghost"
                          onClick={() => void toggleActive(record)}
                          disabled={busy}
                          title={record.active ? 'Revocar acceso sin eliminar la clave' : 'Reactivar clave'}
                        >
                          {record.active ? 'Revocar' : 'Reactivar'}
                        </button>
                        <button
                          type="button"
                          className="btn btn-xs btn-ghost"
                          onClick={() => void rotate(record)}
                          disabled={busy}
                          title="Generar una nueva clave y invalidar la anterior"
                        >
                          {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <RotateCcw className="h-3 w-3" />} Rotar
                        </button>
                        <button
                          type="button"
                          className="btn btn-xs btn-ghost text-rose-300 hover:text-rose-200"
                          onClick={() => void remove(record)}
                          disabled={busy}
                        >
                          <Trash2 className="h-3 w-3" /> Eliminar
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Panel>

      <Panel title="Cómo conectar otra aplicación" eyebrow="API REST v1 · autenticación por clave · respuestas JSON" icon={Code2} bodyClassName="space-y-4">
        <div className="grid gap-3 lg:grid-cols-2">
          <div className="rounded-lg border border-line bg-abyss-900/50 p-3">
            <div className="label mb-1.5">URL base de la API</div>
            <div className="flex items-center gap-2">
              <code className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap rounded border border-line bg-abyss-925 px-2.5 py-2 font-mono text-[10.5px] text-mist-200">
                {baseUrl}
              </code>
              <button type="button" className="btn btn-xs btn-ghost shrink-0" onClick={() => void copy(baseUrl, 'URL base')}>
                <Copy className="h-3 w-3" /> Copiar
              </button>
            </div>
            <p className="mt-2 text-[11px] leading-relaxed text-mist-500">
              Envía la clave en el encabezado <code className="rounded bg-abyss-925 px-1 py-0.5 font-mono text-[10px] text-mist-300">Authorization: Bearer &lt;clave&gt;</code>{' '}
              o <code className="rounded bg-abyss-925 px-1 py-0.5 font-mono text-[10px] text-mist-300">x-api-key: &lt;clave&gt;</code>. Cada clave
              solo accede a los permisos marcados y a los datos de su organización.
            </p>
          </div>
          <div className="rounded-lg border border-line bg-abyss-900/50 p-3">
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <div className="label">Ejemplo con cURL</div>
              <button type="button" className="btn btn-xs btn-ghost" onClick={() => void copy(curlExample, 'Ejemplo cURL')}>
                <Copy className="h-3 w-3" /> Copiar
              </button>
            </div>
            <pre className="overflow-x-auto rounded border border-line bg-abyss-950/70 p-2.5 font-mono text-[10px] leading-relaxed text-mist-300">
              {curlExample}
            </pre>
            <p className="mt-2 text-[10.5px] leading-relaxed text-mist-500">
              Los errores devuelven JSON con <code className="font-mono">error</code> y <code className="font-mono">code</code>; los límites de uso responden
              <code className="ml-1 font-mono">429</code> con <code className="font-mono">Retry-After</code>.
            </p>
          </div>
        </div>

        <div className="overflow-x-auto rounded-lg border border-line">
          <table className="table-shell">
            <thead>
              <tr>
                <th>Método</th>
                <th>Ruta</th>
                <th>Permiso</th>
                <th className="hidden md:table-cell">Descripción</th>
              </tr>
            </thead>
            <tbody>
              {ENDPOINTS.map((endpoint) => (
                <tr key={`${endpoint.method}-${endpoint.path}`}>
                  <td className="whitespace-nowrap font-mono text-[10.5px] font-semibold text-signal">{endpoint.method}</td>
                  <td className="whitespace-nowrap font-mono text-[10.5px] text-mist-200">{endpoint.path}</td>
                  <td className="whitespace-nowrap font-mono text-[10px] text-mist-500">{endpoint.scope}</td>
                  <td className="hidden text-[11px] text-mist-400 md:table-cell">{endpoint.description}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="rounded-lg border border-line bg-abyss-900/40 px-3.5 py-2.5 text-[11px] leading-relaxed text-mist-500">
          <strong className="text-mist-300">Buenas prácticas:</strong> usa una clave por aplicación, revócala o rótala si se filtra, asigna solo los
          permisos necesarios y no la incluyas en código público ni en el frontend. Las claves se guardan como hash SHA-256 y se muestran una única vez.
        </div>
      </Panel>

      <Panel
        title="Webhooks salientes"
        eyebrow="Notifica a otras aplicaciones cuando ocurra un evento"
        icon={Webhook}
        actions={
          <div className="flex items-center gap-1.5">
            <button type="button" className="btn btn-xs btn-ghost" onClick={() => webhooksState.reload()} disabled={webhooksState.loading}>
              <RefreshCw className={cn('h-3 w-3', webhooksState.loading && 'animate-spin')} /> Actualizar
            </button>
            {canManage && (
              <button type="button" className="btn btn-sm btn-primary" onClick={() => setWebhookOpen((value) => !value)}>
                <Plus className="h-3.5 w-3.5" /> Nuevo webhook
              </button>
            )}
          </div>
        }
        bodyClassName="space-y-4"
      >
        {!canManage ? (
          <p className="text-[11.5px] text-mist-500">Necesitas permiso de gestión de integraciones para administrar webhooks.</p>
        ) : webhookOpen ? (
          <div className="space-y-3 rounded-lg border border-line bg-abyss-925/50 p-3.5">
            <div className="grid gap-3 md:grid-cols-2">
              <div>
                <label htmlFor="wh-name" className="label mb-1.5 block">Nombre <span className="text-rose-300">*</span></label>
                <input id="wh-name" className="input" value={whName} onChange={(event) => setWhName(event.target.value)} placeholder="Integrador contable, ERP externo…" maxLength={80} />
              </div>
              <div>
                <label htmlFor="wh-url" className="label mb-1.5 block">URL de destino <span className="text-rose-300">*</span></label>
                <input id="wh-url" className="input" value={whUrl} onChange={(event) => setWhUrl(event.target.value)} placeholder="https://miapp.com/webhooks/updata" />
              </div>
              <div className="md:col-span-2">
                <label htmlFor="wh-desc" className="label mb-1.5 block">Descripción (opcional)</label>
                <input id="wh-desc" className="input" value={whDescription} onChange={(event) => setWhDescription(event.target.value)} placeholder="Qué hace esta integración" maxLength={240} />
              </div>
            </div>
            <div>
              <div className="label mb-2">Eventos suscritos</div>
              <div className="grid gap-2 sm:grid-cols-2">
                {(webhookData?.events ?? []).map((eventDef) => {
                  const checked = whEvents.includes(eventDef.key);
                  return (
                    <label key={eventDef.key} className={cn('flex cursor-pointer items-start gap-2 rounded-md border px-2.5 py-2 text-[11px] transition-colors', checked ? 'border-signal/40 bg-signal/[0.06]' : 'border-line bg-abyss-900/50 hover:border-line-strong')}>
                      <input
                        type="checkbox"
                        className="mt-0.5 h-3.5 w-3.5 accent-[var(--accent)]"
                        checked={checked}
                        onChange={() => setWhEvents((prev) => (checked ? prev.filter((item) => item !== eventDef.key) : [...prev, eventDef.key]))}
                      />
                      <span>
                        <span className="block font-medium text-mist-200">{eventDef.label}</span>
                        <code className="mt-0.5 block font-mono text-[9.5px] text-mist-500">{eventDef.key}</code>
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => setWebhookOpen(false)}>Cancelar</button>
              <button type="button" className="btn btn-sm btn-primary" onClick={() => void createWebhook()} disabled={whBusy === 'create'}>
                {whBusy === 'create' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Webhook className="h-3.5 w-3.5" />} Crear webhook
              </button>
            </div>
          </div>
        ) : null}

        {whSecret && (
          <div className="rounded-lg border border-amber/35 bg-amber/[0.06] p-3.5">
            <div className="flex items-start justify-between gap-2">
              <div className="text-[11.5px] font-semibold text-amber-200">
                Secreto del webhook «{whSecret.webhook.name}» (se muestra una sola vez)
              </div>
              <button type="button" className="btn btn-xs btn-ghost" onClick={() => setWhSecret(null)} aria-label="Cerrar secreto">
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <code className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap rounded border border-line bg-abyss-925 px-2.5 py-1.5 font-mono text-[10.5px] text-mist-100">{whSecret.secret}</code>
              <button type="button" className="btn btn-xs btn-primary" onClick={() => void copy(whSecret.secret, 'Secreto del webhook')}>
                <Copy className="h-3 w-3" /> Copiar
              </button>
            </div>
            <p className="mt-2 text-[10.5px] leading-snug text-mist-500">
              Firma cada envío con HMAC-SHA256 del cuerpo usando este secreto y compáralo con el encabezado
              <code className="mx-1 rounded bg-abyss-925 px-1 font-mono text-[10px]">X-Updata-Signature: sha256=…</code>.
            </p>
          </div>
        )}

        {webhooksState.loading && !webhookData ? (
          <LoadingBlock label="Cargando webhooks" />
        ) : webhookData && webhookData.webhooks.length > 0 ? (
          <div className="space-y-2.5">
            {webhookData.webhooks.map((record) => (
              <div key={record.id} className="rounded-lg border border-line bg-abyss-900/40 p-3.5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[12.5px] font-semibold text-mist-50">{record.name}</span>
                      {record.active ? (
                        <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/30 bg-emerald-400/[0.08] px-2 py-0.5 text-[10px] font-semibold text-emerald-300"><CheckCircle2 className="h-3 w-3" /> Activo</span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full border border-amber/30 bg-amber/[0.08] px-2 py-0.5 text-[10px] font-semibold text-amber-300"><AlertTriangle className="h-3 w-3" /> Pausado</span>
                      )}
                    </div>
                    <div className="mt-1 break-all font-mono text-[10.5px] text-mist-300">{record.url}</div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[10px] text-mist-500">
                      <span>Secreto {record.secretPreview}</span>
                      <span>Creado por {record.createdBy}</span>
                      {record.description && <span>{record.description}</span>}
                    </div>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {record.events.map((eventName) => (
                        <span key={eventName} className="rounded border border-line bg-abyss-925 px-1.5 py-0.5 font-mono text-[9.5px] text-mist-400">{eventName}</span>
                      ))}
                    </div>
                  </div>
                  {canManage && (
                    <div className="flex shrink-0 flex-wrap gap-1.5">
                      <button type="button" className="btn btn-xs btn-ghost" onClick={() => void testWebhook(record)} disabled={whBusy === record.id}>
                        {whBusy === record.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <Webhook className="h-3 w-3" />} Probar
                      </button>
                      <button type="button" className="btn btn-xs btn-ghost" onClick={() => void toggleWebhook(record)} disabled={whBusy === record.id}>
                        {record.active ? 'Pausar' : 'Activar'}
                      </button>
                      <button type="button" className="btn btn-xs btn-ghost" onClick={() => void rotateWebhookSecret(record)} disabled={whBusy === record.id}>
                        <KeyRound className="h-3 w-3" /> Rotar secreto
                      </button>
                      <button type="button" className="btn btn-xs btn-ghost text-rose-300" onClick={() => void deleteWebhook(record)} disabled={whBusy === record.id}>
                        <Trash2 className="h-3 w-3" /> Eliminar
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="rounded-lg border border-dashed border-line bg-abyss-925/40 px-4 py-5 text-center text-[11.5px] text-mist-500">
            Sin webhooks configurados. Crea uno para recibir pagos, sincronizaciones ERP y eventos de la organización en tu aplicación.
          </div>
        )}

        {webhookData && webhookData.deliveries.length > 0 && (
          <div>
            <div className="label mb-2">Últimas entregas</div>
            <div className="overflow-x-auto rounded-lg border border-line">
              <table className="table-shell">
                <thead>
                  <tr><th>Fecha</th><th>Evento</th><th>Estado</th><th className="hidden sm:table-cell">Detalle</th></tr>
                </thead>
                <tbody>
                  {webhookData.deliveries.slice(0, 12).map((delivery) => (
                    <tr key={`${delivery.id}-${delivery.attempt}-${delivery.createdAt}`}>
                      <td className="whitespace-nowrap text-[10.5px] text-mist-500">{timeAgo(delivery.createdAt)}</td>
                      <td className="font-mono text-[10.5px] text-mist-300">{delivery.event}</td>
                      <td>
                        <span className={cn('chip', delivery.status === 'success' ? 'border-emerald-400/30 text-emerald-300' : 'border-rose-400/30 text-rose-300')}>
                          {delivery.status === 'success' ? `OK ${delivery.statusCode ?? ''}` : `Falló ${delivery.statusCode ?? ''}`}
                        </span>
                      </td>
                      <td className="hidden max-w-[280px] truncate text-[10.5px] text-mist-500 sm:table-cell">{delivery.error ?? `${delivery.durationMs} ms · intento ${delivery.attempt}`}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </Panel>

      <Panel
        title="Consumo del asistente IA"
        eyebrow="Control de cuotas y costo estimado del día"
        icon={Sparkles}
        actions={
          <button type="button" className="btn btn-xs btn-ghost" onClick={() => aiUsageState.reload()} disabled={aiUsageState.loading}>
            <RefreshCw className={cn('h-3 w-3', aiUsageState.loading && 'animate-spin')} /> Actualizar
          </button>
        }
        bodyClassName="space-y-3"
      >
        {aiUsageState.data ? (
          <>
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <div className="rounded-lg border border-line bg-abyss-925/50 px-3 py-2.5">
                <div className="label mb-1">Consultas del día</div>
                <div className="nums text-[16px] font-semibold text-mist-50">{aiUsageState.data.tenantUsage.requests}</div>
              </div>
              <div className="rounded-lg border border-line bg-abyss-925/50 px-3 py-2.5">
                <div className="label mb-1">Respuestas locales</div>
                <div className="nums text-[16px] font-semibold text-mist-50">{aiUsageState.data.tenantUsage.localAnswers}</div>
              </div>
              <div className="rounded-lg border border-line bg-abyss-925/50 px-3 py-2.5">
                <div className="label mb-1">Tokens</div>
                <div className="nums text-[16px] font-semibold text-mist-50">{aiUsageState.data.tenantUsage.promptTokens + aiUsageState.data.tenantUsage.completionTokens}</div>
              </div>
              <div className="rounded-lg border border-line bg-abyss-925/50 px-3 py-2.5">
                <div className="label mb-1">Costo estimado</div>
                <div className="nums text-[16px] font-semibold text-mist-50">${aiUsageState.data.tenantUsage.estimatedCostUsd.toFixed(5)}</div>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[10.5px] text-mist-500">
              <span>Fecha: {aiUsageState.data.date}</span>
              <span>Proveedor: {aiUsageState.data.provider === 'openrouter' ? `OpenRouter · ${aiUsageState.data.model}` : 'Modo local'}</span>
              <span>Límites: {aiUsageState.data.limits.dailyRequestsPerUser}/usuario · {aiUsageState.data.limits.dailyRequestsPerTenant}/organización</span>
            </div>
            {aiUsageState.data.users.length > 0 ? (
              <div className="overflow-x-auto rounded-lg border border-line">
                <table className="table-shell">
                  <thead><tr><th>Usuario</th><th>Consultas</th><th>Locales</th><th className="hidden sm:table-cell">Tokens</th><th>Costo est.</th></tr></thead>
                  <tbody>
                    {aiUsageState.data.users.slice(0, 10).map((row) => (
                      <tr key={row.userId}>
                        <td><div className="text-[11.5px] font-medium text-mist-100">{row.name}</div><div className="text-[10px] text-mist-500">{row.email}</div></td>
                        <td className="nums">{row.requests}</td>
                        <td className="nums">{row.localAnswers}</td>
                        <td className="nums hidden sm:table-cell">{row.promptTokens + row.completionTokens}</td>
                        <td className="nums">${row.estimatedCostUsd.toFixed(5)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="text-[11.5px] text-mist-500">Aún no hay consultas del asistente registradas hoy para esta organización.</p>
            )}
          </>
        ) : aiUsageState.loading ? (
          <LoadingBlock label="Cargando consumo IA" />
        ) : (
          <p className="text-[11.5px] text-mist-500">{aiUsageState.error ?? 'Sin datos de consumo.'}</p>
        )}
      </Panel>
    </div>
  );
}
