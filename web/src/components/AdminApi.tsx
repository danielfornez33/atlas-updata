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
  Trash2,
  Webhook,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useAsync } from '../lib/hooks';
import { cn, errorMessage, fmtDate, timeAgo } from '../lib/format';
import type { ApiKeyRecord, ApiKeysResponse, ApiScope } from '../lib/types';
import { ErrorBlock, LoadingBlock, Panel, StatCard } from './ui';

const DEFAULT_SCOPES: ApiScope[] = ['catalog:read', 'erp:read', 'credits:read', 'rates:read'];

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
    </div>
  );
}
