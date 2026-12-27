import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Coins,
  Database,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldCheck,
  TrendingUp,
  Users,
} from 'lucide-react';
import { api } from '../lib/api';
import { useAsync } from '../lib/hooks';
import { useAuth } from '../context/AuthContext';
import { useCredits } from '../context/CreditsContext';
import { cn, errorMessage, fmtInt, timeAgo } from '../lib/format';
import type { AdminCreditsData, CostTable } from '../lib/types';
import { Badge, ErrorBlock, LoadingBlock, Panel, ProgressBar, StatCard } from './ui';

const TX_TYPES: Record<string, { label: string; className: string }> = {
  reveal: { label: 'Revelación', className: 'border-sky-400/40 bg-sky-400/10 text-sky-300' },
  grant: { label: 'Recarga anterior', className: 'border-emerald-400/40 bg-emerald-400/10 text-emerald-300' },
  plan: { label: 'Plan anterior', className: 'border-violet-400/40 bg-violet-400/10 text-violet-300' },
  reset: { label: 'Reinicio diario', className: 'border-amber-400/40 bg-amber-400/10 text-amber-300' },
  export: { label: 'Exportación', className: 'border-line-strong bg-abyss-700 text-mist-300' },
  config: { label: 'Configuración', className: 'border-violet-400/40 bg-violet-400/10 text-violet-300' },
};

export function AdminCredits({
  canManage,
  toast,
}: {
  canManage: boolean;
  toast: (message: string, kind?: 'success' | 'error' | 'info' | 'warning') => void;
}) {
  const { user, refresh: refreshAuth } = useAuth();
  const isSuperadmin = user?.roleId === 'superadmin';
  const [selectedTenantId, setSelectedTenantId] = useState('');
  const state = useAsync<AdminCreditsData>(
    () => api.get<AdminCreditsData>('/admin/credits', selectedTenantId ? { tenantId: selectedTenantId } : undefined),
    [selectedTenantId],
  );
  const { reload: reloadOwnWallet } = useCredits();
  const data = state.data;

  const [costDraft, setCostDraft] = useState<CostTable>({ email: 3, telefonos: 2, direccion: 1, contacto: 2, pack: 6 });
  const [savingCosts, setSavingCosts] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [licenseUsersDraft, setLicenseUsersDraft] = useState('');
  const [licenseCreditsDraft, setLicenseCreditsDraft] = useState('');
  const [savingLicense, setSavingLicense] = useState(false);
  const [savingFeature, setSavingFeature] = useState(false);

  useEffect(() => {
    if (data) setCostDraft(data.costs);
  }, [data?.costs.email, data?.costs.telefonos, data?.costs.direccion, data?.costs.contacto, data?.costs.pack]);

  useEffect(() => {
    if (!data) return;
    setLicenseUsersDraft(String(data.license.maxUsers));
    setLicenseCreditsDraft(String(data.license.dailyCreditsPerUser));
  }, [data?.tenantId, data?.license.maxUsers, data?.license.dailyCreditsPerUser]);

  if (state.loading && !data) return <LoadingBlock label="Cargando licencia y consumo de créditos de la droguería" />;
  if (state.error && !data) return <ErrorBlock message={state.error} onRetry={state.reload} />;
  if (!data) return null;

  const currentTenantId = selectedTenantId || data.tenantId || user?.tenantId || '';
  const license = data.license;
  const wallets = data.wallets;
  const suggested = data.suggestedLicense ?? { maxUsers: 5, dailyCreditsPerUser: 50 };
  const totalUsedToday = wallets.reduce((sum, wallet) => sum + wallet.usedToday, 0);
  const totalRevealsToday = wallets.reduce((sum, wallet) => sum + wallet.revealsToday, 0);
  const totalDailyCapacity = license.maxUsers * license.dailyCreditsPerUser;
  const seatsExceeded = license.seatsExceeded;
  const selectedTenant = (data.tenants ?? []).find((tenant) => tenant.id === currentTenantId) ?? data.tenant;
  const licenseDirty =
    Number(licenseUsersDraft) !== license.maxUsers || Number(licenseCreditsDraft) !== license.dailyCreditsPerUser;

  const patchCompany = async (payload: Record<string, unknown>, okMessage: string, key: string) => {
    setBusyAction(key);
    try {
      const next = await api.patch<AdminCreditsData>('/admin/credits/company', { ...payload, tenantId: currentTenantId });
      state.setData(next);
      await reloadOwnWallet();
      toast(okMessage, 'success');
    } catch (error) {
      toast(errorMessage(error), 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const handleReset = async () => {
    if (!window.confirm('¿Reiniciar el consumo diario de créditos de todos los usuarios de la organización? Los datos desbloqueados se conservan.')) return;
    await patchCompany({ resetDailyUsage: true }, 'Consumo diario de créditos reiniciado', 'reset');
  };

  const handleSaveLicense = async () => {
    if (!isSuperadmin) return;
    const maxUsers = Number(licenseUsersDraft);
    if (!Number.isInteger(maxUsers) || maxUsers < 1 || maxUsers > 500) {
      toast('La cantidad de usuarios de la licencia debe ser un entero entre 1 y 500.', 'error');
      return;
    }
    const dailyCreditsPerUser = Number(licenseCreditsDraft);
    if (!Number.isInteger(dailyCreditsPerUser) || dailyCreditsPerUser < 1 || dailyCreditsPerUser > 10000) {
      toast('El máximo de créditos diarios por usuario debe ser un entero entre 1 y 10.000.', 'error');
      return;
    }
    setSavingLicense(true);
    try {
      await api.patch(`/admin/tenants/${currentTenantId}/license`, { maxUsers, dailyCreditsPerUser });
      toast(
        `Licencia actualizada: ${maxUsers} usuario(s) y ${dailyCreditsPerUser} crédito(s) diarios por usuario.`,
        'success',
      );
      state.reload();
      await reloadOwnWallet();
    } catch (error) {
      toast(errorMessage(error), 'error');
    } finally {
      setSavingLicense(false);
    }
  };

  const handleToggleCart = async (cartEnabled: boolean) => {
    setSavingFeature(true);
    try {
      await api.patch(`/admin/tenants/${currentTenantId}/features`, { cartEnabled });
      toast(`Carrito local ${cartEnabled ? 'activado' : 'desactivado'} para la organización.`, 'success');
      state.reload();
      await refreshAuth();
    } catch (error) {
      toast(errorMessage(error), 'error');
    } finally {
      setSavingFeature(false);
    }
  };

  const handleSaveCosts = async () => {
    setSavingCosts(true);
    try {
      await api.patch('/admin/credits/costs', { ...costDraft, tenantId: currentTenantId });
      state.reload();
      await reloadOwnWallet();
      toast('Tarifas de datos actualizadas', 'success');
    } catch (error) {
      toast(errorMessage(error), 'error');
    } finally {
      setSavingCosts(false);
    }
  };

  const costsDirty =
    costDraft.email !== data.costs.email ||
    costDraft.telefonos !== data.costs.telefonos ||
    costDraft.direccion !== data.costs.direccion ||
    costDraft.contacto !== data.costs.contacto ||
    costDraft.pack !== data.costs.pack;

  return (
    <div className="space-y-4">
      {!canManage && (
        <div className="flex items-start gap-2 rounded-lg border border-line bg-abyss-925/50 px-3.5 py-2.5 text-[12px] text-mist-500">
          <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          Puedes consultar la licencia, el consumo diario y las salvaguardas en modo lectura. Para reiniciar el consumo o
          ajustar tarifas necesitas el permiso «Gestionar créditos y tarifas».
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard
          label="Licencia · usuarios activos"
          value={`${fmtInt(license.activeUsers)} / ${fmtInt(license.maxUsers)}`}
          sub={`${fmtInt(license.totalUsers)} cuenta(s) creadas · licencia manual`}
          icon={Users}
          tone={seatsExceeded ? 'amber' : 'signal'}
        />
        <StatCard
          label="Créditos diarios por usuario"
          value={fmtInt(license.dailyCreditsPerUser)}
          sub="máximo diario · se renueva cada día"
          icon={Coins}
          tone="violet"
        />
        <StatCard
          label="Consumo de hoy del equipo"
          value={fmtInt(totalUsedToday)}
          sub={`de ${fmtInt(totalDailyCapacity)} crédito(s) diarios posibles`}
          icon={Database}
          tone="amber"
        />
        <StatCard
          label="Revelaciones hoy"
          value={fmtInt(totalRevealsToday)}
          sub="los datos revelados quedan compartidos en la organización"
          icon={TrendingUp}
          tone="default"
        />
      </div>

      <Panel
        eyebrow="Licencia manual · sin mensualidad ni pasarelas de pago"
        title="Licencia de la organización"
        icon={ShieldCheck}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {isSuperadmin && (data.tenants?.length ?? 0) > 0 && (
              <div className="flex items-center gap-2">
                <label htmlFor="credits-tenant-select" className="text-[10.5px] font-medium text-mist-500">
                  Organización
                </label>
                <select
                  id="credits-tenant-select"
                  className="input !w-auto !py-1.5 text-[11.5px]"
                  value={currentTenantId}
                  onChange={(event) => setSelectedTenantId(event.target.value)}
                >
                  {(data.tenants ?? []).map((tenant) => (
                    <option key={tenant.id} value={tenant.id} disabled={!tenant.active && tenant.id !== currentTenantId}>
                      {tenant.name}
                      {tenant.active ? '' : ' (inactiva)'}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <button type="button" className="btn btn-xs btn-ghost" onClick={() => state.reload()} disabled={state.loading}>
              <RefreshCw className={cn('h-3 w-3', state.loading && 'animate-spin')} /> Actualizar
            </button>
          </div>
        }
        bodyClassName="space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-abyss-900/50 p-3.5">
          <div className="min-w-0">
            <div className="text-[14px] font-semibold text-mist-50">{selectedTenant?.name ?? 'Organización actual'}</div>
            <div className="mt-0.5 text-[11px] text-mist-500">
              {selectedTenant?.slug ? <span className="font-mono">{selectedTenant.slug} · </span> : null}
              ID <span className="font-mono text-mist-300">{currentTenantId}</span>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-mist-400">
              <span className="chip">
                <Users className="h-3 w-3 text-signal" /> {fmtInt(license.activeUsers)} de {fmtInt(license.maxUsers)} usuario(s) activo(s)
              </span>
              <span className="chip">
                <Coins className="h-3 w-3 text-amber" /> {fmtInt(license.dailyCreditsPerUser)} créditos diarios por usuario
              </span>
              <span className="chip">
                Capacidad diaria: {fmtInt(totalDailyCapacity)} créditos
              </span>
            </div>
          </div>
          {seatsExceeded && (
            <Badge className="border-amber/40 bg-amber/10 text-amber-soft">
              <AlertTriangle className="h-3 w-3" /> Límite de usuarios excedido
            </Badge>
          )}
        </div>

        {seatsExceeded && (
          <div className="flex items-start gap-2 rounded-md border border-rose-400/35 bg-rose-400/10 px-3 py-2 text-[11px] leading-snug text-rose-200">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            La organización tiene {license.activeUsers} usuario(s) activo(s) y la licencia permite {license.maxUsers}. Ajusta la
            licencia o desactiva cuentas para volver al límite.
          </div>
        )}

        {isSuperadmin ? (
          <div className="space-y-3 rounded-lg border border-line bg-abyss-925/40 p-3.5">
            <div className="grid gap-3 md:grid-cols-2">
              <div>
                <label htmlFor="license-max-users" className="label mb-1.5 block">
                  Cantidad de usuarios de la licencia
                </label>
                <input
                  id="license-max-users"
                  type="number"
                  min={1}
                  max={500}
                  step={1}
                  className="input"
                  value={licenseUsersDraft}
                  onChange={(event) => setLicenseUsersDraft(event.target.value)}
                  disabled={state.loading || savingLicense}
                />
                <div className="mt-1 text-[10.5px] text-mist-500">
                  Cuentas activas permitidas (incluye invitaciones activas). Actualmente hay {fmtInt(license.activeUsers)} activa(s).
                </div>
              </div>
              <div>
                <label htmlFor="license-daily-credits" className="label mb-1.5 block">
                  Máximo de créditos diarios por usuario
                </label>
                <input
                  id="license-daily-credits"
                  type="number"
                  min={1}
                  max={10000}
                  step={1}
                  className="input"
                  value={licenseCreditsDraft}
                  onChange={(event) => setLicenseCreditsDraft(event.target.value)}
                  disabled={state.loading || savingLicense}
                />
                <div className="mt-1 text-[10.5px] text-mist-500">
                  Cada usuario consume de su propio límite diario; se renueva automáticamente cada día.
                </div>
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-line bg-abyss-900/50 px-3 py-2.5">
              <div className="min-w-0">
                <div className="text-[12px] font-semibold text-mist-100">Carrito de pedidos y cotizaciones (opcional)</div>
                <div className="mt-0.5 text-[10.5px] leading-relaxed text-mist-500">
                  Si está desactivado, el módulo no se muestra ni se menciona en ninguna parte de la interfaz para esta organización.
                  Los documentos son locales y no modifican el ERP.
                </div>
              </div>
              <label className="flex shrink-0 cursor-pointer items-center gap-2 text-[11.5px] text-mist-200">
                <input
                  type="checkbox"
                  className="h-4 w-4 accent-[var(--accent)]"
                  checked={Boolean(selectedTenant?.cartEnabled)}
                  disabled={savingFeature || state.loading}
                  onChange={(event) => void handleToggleCart(event.target.checked)}
                />
                {selectedTenant?.cartEnabled ? 'Activado' : 'Desactivado'}
              </label>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-line bg-abyss-900/50 px-3 py-2">
              <div className="text-[11px] leading-relaxed text-mist-500">
                <strong className="text-signal">Sugerido por Updata:</strong> {fmtInt(suggested.maxUsers)} usuario(s) y{' '}
                {fmtInt(suggested.dailyCreditsPerUser)} crédito(s) diarios por usuario.
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  className="btn btn-xs btn-ghost"
                  onClick={() => {
                    setLicenseUsersDraft(String(suggested.maxUsers));
                    setLicenseCreditsDraft(String(suggested.dailyCreditsPerUser));
                  }}
                  disabled={state.loading || savingLicense}
                >
                  Aplicar sugerido
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  onClick={() => void handleSaveLicense()}
                  disabled={!licenseDirty || savingLicense || state.loading}
                >
                  {savingLicense ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                  Guardar licencia
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div className="rounded-lg border border-line bg-abyss-925/50 px-3.5 py-2.5 text-[11.5px] leading-relaxed text-mist-500">
            Solo un superadministrador puede ajustar la cantidad de usuarios y el máximo de créditos diarios por usuario de la
            licencia. Puedes reiniciar el consumo diario de la organización si tienes el permiso correspondiente.
          </div>
        )}
      </Panel>

      <Panel
        eyebrow="Equipo"
        title="Usuarios y consumo diario"
        icon={Users}
        noPadding
        actions={
          canManage ? (
            <button
              type="button"
              className="btn btn-xs btn-ghost"
              onClick={() => void handleReset()}
              disabled={busyAction !== null}
              title="Reiniciar el consumo diario de créditos de todos los usuarios"
            >
              {busyAction === 'reset' ? <RefreshCw className="h-3 w-3 animate-spin" /> : <RotateCcw className="h-3 w-3" />}
              Reiniciar consumo diario
            </button>
          ) : null
        }
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2.5 text-[11.5px] text-mist-500">
          <span>
            <span className="font-medium text-mist-200">{fmtInt(wallets.length)}</span> usuario(s) en la organización ·{' '}
            <span className="font-medium text-mist-200">{fmtInt(license.activeUsers)}</span> activo(s) de{' '}
            <span className="font-medium text-mist-200">{fmtInt(license.maxUsers)}</span> en la licencia
          </span>
          <span className="inline-flex items-center gap-1.5 text-[10.5px] text-emerald-300">
            <CheckCircle2 className="h-3.5 w-3.5" /> Renovación diaria automática
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="table-shell">
            <thead>
              <tr>
                <th>Usuario</th>
                <th>Rol</th>
                <th>Estado</th>
                <th>Consumo hoy</th>
                <th className="text-right">Restante hoy</th>
                <th className="text-right">Revelaciones hoy</th>
              </tr>
            </thead>
            <tbody>
              {wallets.map((wallet) => {
                const pct = wallet.dailyLimit > 0 ? Math.min(100, (wallet.usedToday / wallet.dailyLimit) * 100) : 0;
                return (
                  <tr key={wallet.userId}>
                    <td className="max-w-[260px]">
                      <div className="truncate text-[12.5px] font-medium text-mist-50">{wallet.name}</div>
                      <div className="truncate text-[10.5px] text-mist-500">{wallet.email}</div>
                    </td>
                    <td>
                      <Badge className="border-line-strong bg-abyss-800 text-mist-400">{wallet.roleName}</Badge>
                    </td>
                    <td>
                      {wallet.active ? (
                        <span className="inline-flex items-center gap-1.5 text-[11.5px] text-emerald-300">
                          <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" /> Activo
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 text-[11.5px] text-mist-500">
                          <span className="h-1.5 w-1.5 rounded-full bg-mist-500" /> Inactivo
                        </span>
                      )}
                    </td>
                    <td className="min-w-[170px]">
                      <div className="nums text-[11.5px] font-medium text-mist-100">
                        {fmtInt(wallet.usedToday)} / {fmtInt(wallet.dailyLimit)} créd.
                      </div>
                      <div className="mt-1 max-w-[150px]">
                        <ProgressBar
                          value={pct}
                          color={pct >= 90 ? 'var(--chart-red)' : pct >= 70 ? 'var(--chart-gold)' : 'var(--chart-blue)'}
                        />
                      </div>
                    </td>
                    <td className="nums text-right font-mono text-[11.5px] text-mist-100">{fmtInt(wallet.remainingToday)}</td>
                    <td className="nums text-right font-mono text-[11.5px] text-mist-300">{fmtInt(wallet.revealsToday)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="border-t border-line px-4 py-3 text-[10.5px] leading-relaxed text-mist-500">
          Cada usuario consume créditos de su propio máximo diario de{' '}
          <strong className="text-mist-300">{fmtInt(license.dailyCreditsPerUser)} crédito(s)</strong>. Las revelaciones descuentan
          créditos según la tarifa por dato y los campos desbloqueados quedan disponibles para toda la organización. No hay cobro
          individual ni mensualidad.
        </div>
      </Panel>

      <Panel eyebrow="Tarifas de datos" title="Costo por revelación" icon={Coins}>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {(
            [
              ['email', 'Correo electrónico'],
              ['telefonos', 'Teléfono'],
              ['direccion', 'Dirección'],
              ['contacto', 'Persona de contacto'],
              ['pack', 'Ficha completa (pack)'],
            ] as Array<[keyof CostTable, string]>
          ).map(([key, label]) => (
            <div key={key}>
              <label className="label mb-1.5 block" htmlFor={`cost-${key}`}>
                {label}
              </label>
              <input
                id={`cost-${key}`}
                type="number"
                min={0}
                max={100}
                step={1}
                className="input"
                disabled={!canManage}
                value={costDraft[key]}
                onChange={(event) => setCostDraft((prev) => ({ ...prev, [key]: Number(event.target.value) }))}
              />
              <div className="mt-1 text-[10.5px] text-mist-500">créditos diarios del usuario</div>
            </div>
          ))}
        </div>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
          <p className="max-w-xl text-[10.5px] leading-relaxed text-mist-500">
            Las tarifas nuevas aplican a las próximas revelaciones y se descuentan del máximo diario de cada usuario. El pack
            nunca cuesta más que la suma de los campos bloqueados. Los datos de visitadores médicos se cobran al doble de la
            tarifa base (×{2}). Los campos sin información no consumen créditos.
          </p>
          {canManage && (
            <button
              type="button"
              className="btn btn-sm btn-primary"
              disabled={!costsDirty || savingCosts}
              onClick={() => void handleSaveCosts()}
            >
              {savingCosts ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />} Guardar tarifas
            </button>
          )}
        </div>
      </Panel>

      <Panel eyebrow="Protección de datos" title="Salvaguardas activas" icon={ShieldCheck}>
        <div className="space-y-2.5">
          <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
            <div className="rounded-lg border border-line bg-abyss-925/50 px-3 py-2.5">
              <div className="label !text-[10px]">Máx. filas por exportación</div>
              <div className="nums mt-1 font-mono text-[16px] font-semibold text-mist-50">{data.safeguards.maxRowsPerExport}</div>
            </div>
            <div className="rounded-lg border border-line bg-abyss-925/50 px-3 py-2.5">
              <div className="label !text-[10px]">Catálogo diario</div>
              <div className="nums mt-1 font-mono text-[16px] font-semibold text-mist-50">
                {fmtInt(data.safeguards.dailyCatalogRows)}
              </div>
            </div>
            <div className="rounded-lg border border-line bg-abyss-925/50 px-3 py-2.5">
              <div className="label !text-[10px]">Exportación diaria</div>
              <div className="nums mt-1 font-mono text-[16px] font-semibold text-mist-50">
                {fmtInt(data.safeguards.dailyExportRows)}
              </div>
            </div>
            <div className="rounded-lg border border-line bg-abyss-925/50 px-3 py-2.5">
              <div className="label !text-[10px]">Tope revelaciones/usuario/día</div>
              <div className="nums mt-1 font-mono text-[16px] font-semibold text-mist-50">
                {fmtInt(data.safeguards.dailyRevealsPerUser)}
              </div>
            </div>
          </div>
          <ul className="space-y-2 text-[11.5px] leading-relaxed text-mist-400">
            {data.safeguards.notes.map((note) => (
              <li key={note} className="flex items-start gap-2">
                <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-pos" />
                <span>{note}</span>
              </li>
            ))}
            <li className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber" />
              <span>
                Límite general antifuerza bruta: 300 peticiones/minuto por usuario, 45 búsquedas de catálogo/minuto, 8
                revelaciones/minuto y 20 exportaciones/hora. Los excesos devuelven 429 y quedan auditados.
              </span>
            </li>
          </ul>
        </div>
      </Panel>

      <Panel eyebrow="Auditoría de consumo" title="Movimientos recientes de créditos y exportaciones" icon={Coins} noPadding>
        {data.transactions.length === 0 ? (
          <div className="px-4 py-8 text-center text-[12px] text-mist-500">Aún no hay movimientos registrados.</div>
        ) : (
          <div className="max-h-[380px] overflow-auto">
            <table className="table-shell">
              <thead>
                <tr>
                  <th className="w-[140px]">Fecha</th>
                  <th>Usuario</th>
                  <th>Tipo</th>
                  <th className="text-right">Créditos</th>
                  <th>Detalle</th>
                </tr>
              </thead>
              <tbody>
                {data.transactions.slice(0, 80).map((tx) => {
                  const meta = TX_TYPES[tx.type] ?? { label: tx.type, className: 'border-line-strong bg-abyss-700 text-mist-300' };
                  return (
                    <tr key={tx.id}>
                      <td className="whitespace-nowrap text-[11px] text-mist-400" title={timeAgo(tx.at)}>
                        {new Date(tx.at).toLocaleString('es-VE', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}
                      </td>
                      <td className="text-[12px] text-mist-200">{tx.userName}</td>
                      <td>
                        <Badge className={meta.className}>{meta.label}</Badge>
                      </td>
                      <td
                        className={cn(
                          'nums text-right font-mono text-[11.5px] font-semibold',
                          tx.credits > 0 ? 'text-pos' : tx.credits < 0 ? 'text-neg' : 'text-mist-500',
                        )}
                      >
                        {tx.credits > 0 ? '+' : ''}
                        {tx.credits !== 0 ? tx.credits : '—'}
                      </td>
                      <td className="max-w-[460px] text-[11.5px] leading-snug text-mist-300">
                        {tx.detail}
                        {tx.traceId && <span className="ml-1.5 font-mono text-[10px] text-mist-500">{tx.traceId}</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
}
