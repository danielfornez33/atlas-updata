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
import { useCredits } from '../context/CreditsContext';
import { cn, errorMessage, fmtDate, fmtInt, fmtUsd, timeAgo } from '../lib/format';
import type { AdminCreditsData, CostTable } from '../lib/types';
import { Badge, ErrorBlock, LoadingBlock, Panel, ProgressBar, StatCard } from './ui';

const TX_TYPES: Record<string, { label: string; className: string }> = {
  reveal: { label: 'Revelación', className: 'border-sky-400/40 bg-sky-400/10 text-sky-300' },
  grant: { label: 'Recarga', className: 'border-emerald-400/40 bg-emerald-400/10 text-emerald-300' },
  plan: { label: 'Plan', className: 'border-violet-400/40 bg-violet-400/10 text-violet-300' },
  reset: { label: 'Reinicio', className: 'border-amber-400/40 bg-amber-400/10 text-amber-300' },
  export: { label: 'Exportación', className: 'border-line-strong bg-abyss-700 text-mist-300' },
};

export function AdminCredits({
  canManage,
  toast,
}: {
  canManage: boolean;
  toast: (message: string, kind?: 'success' | 'error' | 'info' | 'warning') => void;
}) {
  const state = useAsync<AdminCreditsData>(() => api.get<AdminCreditsData>('/admin/credits'), []);
  const { reload: reloadOwnWallet } = useCredits();
  const data = state.data;

  const [costDraft, setCostDraft] = useState<CostTable>({ email: 3, telefonos: 2, direccion: 1, contacto: 2, pack: 6 });
  const [savingCosts, setSavingCosts] = useState(false);
  const [bonusDraft, setBonusDraft] = useState('');
  const [busyAction, setBusyAction] = useState<string | null>(null);

  useEffect(() => {
    if (data) setCostDraft(data.costs);
  }, [data?.costs.email, data?.costs.telefonos, data?.costs.direccion, data?.costs.contacto, data?.costs.pack]);

  if (state.loading && !data) return <LoadingBlock label="Cargando plan y bolsa de créditos de la droguería" />;
  if (state.error && !data) return <ErrorBlock message={state.error} onRetry={state.reload} />;
  if (!data) return null;

  const pool = data.pool;
  const plan = pool.plan;
  const total = pool.credits.included + pool.credits.bonus;
  const pctUsed = total > 0 ? Math.min(100, (pool.credits.used / total) * 100) : 0;
  const mrr = plan.priceUsd;
  const seatsExceeded = pool.seatsExceeded;
  const sellers = data.wallets.filter((wallet) => wallet.roleId === 'vendedor' && wallet.active).length;

  const patchCompany = async (payload: Record<string, unknown>, okMessage: string, key: string) => {
    setBusyAction(key);
    try {
      const next = await api.patch<AdminCreditsData>('/admin/credits/company', payload);
      state.setData(next);
      await reloadOwnWallet();
      toast(okMessage, 'success');
    } catch (error) {
      toast(errorMessage(error), 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const handlePlanChange = async (planId: string) => {
    const target = data.plans.find((item) => item.id === planId);
    if (!target || target.id === plan.id) return;
    if (
      !window.confirm(
        `¿Cambiar la droguería al plan ${target.name} ($${target.priceUsd}/mes, ${target.monthlyCredits} créditos compartidos)? El ciclo de consumo actual se reinicia.`,
      )
    ) {
      return;
    }
    await patchCompany({ planId }, `Plan de la droguería cambiado a ${target.name}`, 'plan');
  };

  const handleBonus = async () => {
    const delta = Number(bonusDraft.replace(',', '.'));
    if (!Number.isFinite(delta) || delta === 0) {
      toast('Ingresa una cantidad de créditos distinta de cero', 'warning');
      return;
    }
    await patchCompany(
      { bonusDelta: delta },
      delta > 0 ? `+${delta} crédito(s) a la bolsa de la droguería` : `${delta} crédito(s) ajustados en la bolsa`,
      'bonus',
    );
    setBonusDraft('');
  };

  const handleReset = async () => {
    if (!window.confirm('¿Reiniciar el ciclo y el consumo de créditos de la droguería? Los datos desbloqueados se conservan.')) return;
    await patchCompany({ resetCycle: true }, 'Ciclo y consumo de la droguería reiniciados', 'reset');
  };

  const handleSaveCosts = async () => {
    setSavingCosts(true);
    try {
      await api.patch('/admin/credits/costs', costDraft);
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

  const seatsLabel =
    pool.seatsLimit === null
      ? 'Vendedores ilimitados'
      : `${fmtInt(pool.seatsUsed)} de ${fmtInt(pool.seatsLimit)} vendedores activos`;

  return (
    <div className="space-y-4">
      {!canManage && (
        <div className="flex items-start gap-2 rounded-lg border border-line bg-abyss-925/50 px-3.5 py-2.5 text-[12px] text-mist-500">
          <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          Puedes consultar el plan, la bolsa compartida y el consumo del equipo en modo lectura. Para cambiar el plan,
          recargar créditos o ajustar tarifas necesitas el permiso «Gestionar créditos y planes».
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard
          label="Ingresos mensuales estimados"
          value={fmtUsd(mrr)}
          sub={`${plan.name} · ${data.wallets.length} usuario(s) en la plataforma`}
          icon={TrendingUp}
          tone="signal"
        />
        <StatCard
          label="Créditos consumidos"
          value={fmtInt(pool.credits.used)}
          sub={`de ${fmtInt(total)} en el ciclo actual de la droguería`}
          icon={Coins}
          tone="violet"
        />
        <StatCard
          label="Créditos disponibles"
          value={fmtInt(pool.credits.remaining)}
          sub="bolsa compartida de la droguería (vendedores sin costo)"
          icon={Database}
          tone="amber"
        />
        <StatCard
          label="Revelaciones hoy"
          value={fmtInt(pool.today.reveals)}
          sub={`límite diario compartido: ${fmtInt(plan.dailyRevealLimit)}`}
          icon={Users}
          tone="default"
        />
      </div>

      <Panel eyebrow="Monetización" title="Planes para droguerías" icon={Coins}>
        <div className="grid gap-3 lg:grid-cols-3">
          {data.plans.map((item) => {
            const isCurrent = item.id === plan.id;
            const seatsTag = item.seats === null ? 'Vendedores ilimitados' : `Hasta ${item.seats} vendedores`;
            return (
              <div
                key={item.id}
                className={cn(
                  'flex flex-col rounded-lg border p-4',
                  isCurrent ? 'border-signal/45 bg-signal/[0.05]' : 'border-line bg-abyss-925/50',
                )}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-[13px] font-semibold text-mist-50">{item.name}</div>
                    <div className="mt-0.5 text-[11.5px] leading-snug text-mist-500">{item.tagline}</div>
                  </div>
                  <Badge
                    className={
                      isCurrent
                        ? 'border-signal/45 bg-signal/10 text-signal-bright'
                        : 'border-line-strong bg-abyss-800 text-mist-400'
                    }
                  >
                    {isCurrent ? 'Plan actual' : seatsTag}
                  </Badge>
                </div>
                <div className="mt-3 flex items-baseline gap-1.5">
                  <span className="nums text-[26px] font-semibold leading-none text-mist-50">${item.priceUsd}</span>
                  <span className="text-[11.5px] text-mist-500">USD / mes por droguería</span>
                </div>
                <ul className="mt-3 flex-1 space-y-1.5 border-t border-line pt-3 text-[11.5px] text-mist-400">
                  {item.features.map((feature) => (
                    <li key={feature} className="flex items-start gap-1.5">
                      <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-signal" />
                      {feature}
                    </li>
                  ))}
                </ul>
                {canManage && (
                  <button
                    type="button"
                    className={cn('btn btn-sm mt-3 w-full', isCurrent ? 'btn-ghost' : 'btn-primary')}
                    disabled={isCurrent || busyAction !== null}
                    onClick={() => void handlePlanChange(item.id)}
                  >
                    {isCurrent ? 'Plan vigente' : busyAction === 'plan' ? 'Cambiando…' : 'Elegir plan'}
                  </button>
                )}
              </div>
            );
          })}
        </div>
        <div className="mt-4 flex items-start gap-2 rounded-lg border border-line bg-abyss-925/40 px-3.5 py-2.5 text-[11px] leading-relaxed text-mist-500">
          <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-signal" />
          <span>
            <strong className="text-mist-300">Modelo droguería:</strong> un único plan y una bolsa de créditos compartida para
            toda la droguería. La droguería paga la suscripción y los créditos; <strong className="text-mist-300">los vendedores
            no pagan</strong> ni tienen saldo individual. Cada dato revelado se cobra una sola vez y queda desbloqueado para todo
            el equipo.
          </span>
        </div>
      </Panel>

      <Panel
        eyebrow="Suscripción única"
        title="Plan de la droguería y bolsa compartida"
        icon={Coins}
        actions={
          <button type="button" className="btn btn-xs btn-ghost" onClick={state.reload} disabled={state.loading}>
            <RefreshCw className={cn('h-3 w-3', state.loading && 'animate-spin')} /> Actualizar
          </button>
        }
        bodyClassName="space-y-4"
      >
        <div className="grid gap-4 xl:grid-cols-2">
          <div className="space-y-3 rounded-lg border border-line bg-abyss-900/40 p-3.5">
            <div className="label">Suscripción de la droguería</div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-[15px] font-semibold text-mist-50">{plan.name}</div>
                <div className="mt-0.5 text-[11.5px] text-mist-500">{plan.tagline}</div>
              </div>
              <div className="text-right">
                <div className="nums font-mono text-[20px] font-semibold text-mist-50">${plan.priceUsd}</div>
                <div className="text-[10px] text-mist-500">USD/mes · único pagador</div>
              </div>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <div className={cn('rounded-md border px-3 py-2', seatsExceeded ? 'border-rose-400/35 bg-rose-400/[0.07]' : 'border-line bg-abyss-925/60')}>
                <div className="text-[10px] uppercase tracking-[0.08em] text-mist-500">Vendedores incluidos</div>
                <div className="mt-0.5 text-[12.5px] font-semibold text-mist-100">{seatsLabel}</div>
                <div className="mt-0.5 text-[10px] text-mist-500">
                  {pool.seatsLimit === null ? 'Sin límite de vendedores activos' : 'Los vendedores usan la app sin pagar'}
                </div>
              </div>
              <div className="rounded-md border border-line bg-abyss-925/60 px-3 py-2">
                <div className="text-[10px] uppercase tracking-[0.08em] text-mist-500">Renovación del ciclo</div>
                <div className="mt-0.5 text-[12.5px] font-semibold text-mist-100">{fmtDate(pool.period.end)}</div>
                <div className="mt-0.5 text-[10px] text-mist-500">Ciclo de {data.safeguards.periodDays} días · renueva créditos</div>
              </div>
            </div>
            {seatsExceeded && (
              <div className="flex items-start gap-2 rounded-md border border-rose-400/35 bg-rose-400/10 px-3 py-2 text-[11px] leading-snug text-rose-200">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                Tienes {pool.seatsUsed} vendedores activos y el plan permite {pool.seatsLimit}. Mejora el plan o desactiva
                vendedores para cumplir el límite.
              </div>
            )}
            <p className="text-[10.5px] leading-relaxed text-mist-500">
              Un solo pagador: la droguería. Los {fmtInt(sellers)} vendedor(es) activo(s) y el resto del equipo usan la
              plataforma sin costo individual. Solo un administrador con «Gestionar créditos y planes» puede cambiar el plan o
              recargar la bolsa.
            </p>
          </div>

          <div className="space-y-3 rounded-lg border border-line bg-abyss-900/40 p-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="label">Bolsa de créditos compartida</div>
              <span className="text-[10.5px] text-mist-500">
                {fmtInt(pool.credits.used)} usados de {fmtInt(total)}
              </span>
            </div>
            <div className="flex items-baseline gap-2">
              <span className="nums font-mono text-[24px] font-semibold leading-none text-mist-50">{fmtInt(pool.credits.remaining)}</span>
              <span className="text-[11.5px] text-mist-500">créditos disponibles para todo el equipo</span>
            </div>
            <ProgressBar
              value={pctUsed}
              color={pctUsed >= 90 ? 'var(--chart-red)' : pctUsed >= 70 ? 'var(--chart-gold)' : 'var(--chart-blue)'}
            />
            <div className="text-[10.5px] text-mist-500">
              {fmtInt(pool.credits.included)} incluidos en el plan
              {pool.credits.bonus > 0 ? ` · +${fmtInt(pool.credits.bonus)} de recargas` : ''} · {fmtInt(pool.unlockedCount)} dato(s)
              desbloqueado(s) para la droguería
            </div>
            <div className="grid grid-cols-3 gap-2 border-t border-line pt-3 text-center">
              <div>
                <div className="label !text-[9.5px]">Revelaciones hoy</div>
                <div className="nums mt-1 text-[12px] font-semibold text-mist-100">
                  {fmtInt(pool.today.reveals)}
                  <span className="text-[10px] font-normal text-mist-500"> / {fmtInt(pool.limits.dailyRevealLimit)}</span>
                </div>
              </div>
              <div>
                <div className="label !text-[9.5px]">Catálogo hoy</div>
                <div className="nums mt-1 text-[12px] font-semibold text-mist-100">
                  {fmtInt(pool.today.catalogRows)}
                  <span className="text-[10px] font-normal text-mist-500"> / {fmtInt(pool.limits.dailyCatalogRows)}</span>
                </div>
              </div>
              <div>
                <div className="label !text-[9.5px]">Exportado hoy</div>
                <div className="nums mt-1 text-[12px] font-semibold text-mist-100">
                  {fmtInt(pool.today.exportRows)}
                  <span className="text-[10px] font-normal text-mist-500"> / {fmtInt(pool.limits.dailyExportRows)}</span>
                </div>
              </div>
            </div>
            {canManage && (
              <div className="flex flex-wrap items-center gap-2 border-t border-line pt-3">
                <input
                  type="number"
                  className="input !w-[110px] !py-1.5"
                  placeholder="Créditos"
                  min={-10000}
                  max={10000}
                  value={bonusDraft}
                  onChange={(event) => setBonusDraft(event.target.value)}
                  aria-label="Créditos a recargar o ajustar en la bolsa de la droguería"
                />
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  disabled={busyAction !== null || !bonusDraft.trim()}
                  onClick={() => void handleBonus()}
                >
                  {busyAction === 'bonus' ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Coins className="h-3.5 w-3.5" />}
                  Recargar bolsa
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-ghost ml-auto"
                  disabled={busyAction !== null}
                  onClick={() => void handleReset()}
                  title="Reiniciar ciclo y consumo de la droguería"
                >
                  {busyAction === 'reset' ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <RotateCcw className="h-3.5 w-3.5" />}
                  Reiniciar ciclo
                </button>
              </div>
            )}
          </div>
        </div>
      </Panel>

      <Panel eyebrow="Equipo" title="Usuarios de la droguería" icon={Users} noPadding>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2.5 text-[11.5px] text-mist-500">
          <span>
            <span className="font-medium text-mist-200">{fmtInt(data.wallets.length)}</span> usuario(s) en la plataforma ·{' '}
            <span className="font-medium text-mist-200">{fmtInt(pool.seatsUsed)}</span> vendedor(es) activo(s)
            {pool.seatsLimit !== null ? ` de ${fmtInt(pool.seatsLimit)} incluidos` : ' · vendedores ilimitados'}
          </span>
          <span className="inline-flex items-center gap-1.5 text-[10.5px] text-emerald-300">
            <CheckCircle2 className="h-3.5 w-3.5" /> Vendedores sin costo individual
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="table-shell">
            <thead>
              <tr>
                <th>Usuario</th>
                <th>Rol</th>
                <th>Estado</th>
                <th>Tipo de acceso</th>
                <th className="text-right">Consumo en el ciclo</th>
              </tr>
            </thead>
            <tbody>
              {data.wallets.map((wallet) => (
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
                  <td className="text-[11.5px] text-mist-400">
                    {wallet.roleId === 'vendedor' ? (
                      <span className="inline-flex items-center gap-1.5 text-signal-bright">
                        <CheckCircle2 className="h-3.5 w-3.5" /> Vendedor incluido en el plan
                      </span>
                    ) : (
                      'Usuario del equipo'
                    )}
                  </td>
                  <td className="nums text-right font-mono text-[11.5px] text-mist-100">
                    {fmtInt(wallet.usedThisCycle)} créd.
                    <span className="block text-[10px] font-normal text-mist-500">revelaciones del ciclo</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="border-t border-line px-4 py-3 text-[10.5px] leading-relaxed text-mist-500">
          Los vendedores no tienen plan, saldo ni cobro individual: su operación diaria (CRM, rutero, visitas, cobros, inventario)
          es gratuita y las revelaciones que hacen consumen de la bolsa compartida de la droguería. El consumo por usuario se
          calcula con las revelaciones del ciclo actual.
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
              <div className="mt-1 text-[10.5px] text-mist-500">créditos de la bolsa de la droguería</div>
            </div>
          ))}
        </div>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
          <p className="max-w-xl text-[10.5px] leading-relaxed text-mist-500">
            Las tarifas nuevas aplican a las próximas revelaciones y se descuentan de la bolsa compartida de la droguería. El pack
            nunca cuesta más que la suma de los campos bloqueados. Los datos de visitadores médicos se cobran al doble de la
            tarifa base (×{pool.costMultipliers?.visitadoresMedicos ?? 2}). Los campos sin información no consumen créditos.
          </p>
          {canManage && (
            <button type="button" className="btn btn-sm btn-primary" disabled={!costsDirty || savingCosts} onClick={() => void handleSaveCosts()}>
              {savingCosts ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />} Guardar tarifas
            </button>
          )}
        </div>
      </Panel>

      <Panel eyebrow="Protección de datos" title="Salvaguardas activas" icon={ShieldCheck}>
        <div className="space-y-2.5">
          <div className="grid grid-cols-2 gap-2.5">
            <div className="rounded-lg border border-line bg-abyss-925/50 px-3 py-2.5">
              <div className="label !text-[10px]">Máx. filas por exportación</div>
              <div className="nums mt-1 font-mono text-[16px] font-semibold text-mist-50">{data.safeguards.maxRowsPerExport}</div>
            </div>
            <div className="rounded-lg border border-line bg-abyss-925/50 px-3 py-2.5">
              <div className="label !text-[10px]">Trazabilidad CSV</div>
              <div className="mt-1 text-[12.5px] font-semibold text-mist-50">trace id por usuario</div>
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
