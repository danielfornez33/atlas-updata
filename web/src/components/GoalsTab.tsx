import { useCallback, useEffect, useMemo, useState } from 'react';
import { Award, Loader2, Medal, RefreshCw, Save, Target, Trash2, TrendingUp, Users } from 'lucide-react';
import { api } from '../lib/api';
import { useApp } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { errorMessage, fmtInt, fmtUsd } from '../lib/format';
import type { CrmOwner, SalesPerformanceResponse, SalesPerformanceRow } from '../lib/types';
import { Panel, ProgressBar, StatCard } from './ui';

function currentPeriod(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Caracas', year: 'numeric', month: '2-digit' }).format(new Date()).slice(0, 7);
}

interface GoalForm {
  sellerId: string;
  period: string;
  salesTargetUsd: string;
  collectionTargetUsd: string;
  commissionPct: string;
  bonusUsd: string;
  notes: string;
}

function emptyForm(period: string, sellerId = ''): GoalForm {
  return {
    sellerId,
    period,
    salesTargetUsd: '0',
    collectionTargetUsd: '0',
    commissionPct: '0',
    bonusUsd: '0',
    notes: '',
  };
}

export function GoalsTab({
  owners,
  canViewAll,
  currentUserId,
}: {
  owners: CrmOwner[];
  canViewAll: boolean;
  currentUserId: string;
}) {
  const { can } = useAuth();
  const { toast } = useApp();
  const canManage = can(['crm.view_all', 'field.supervise']);
  const [period, setPeriod] = useState(currentPeriod());
  const [data, setData] = useState<SalesPerformanceResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState<GoalForm>(() => emptyForm(currentPeriod(), canViewAll ? '' : currentUserId));
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await api.get<SalesPerformanceResponse>('/crm/performance', { period });
      setData(response);
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [period]);

  useEffect(() => {
    void load();
  }, [load]);

  const rows = data?.rows ?? [];
  const ranked = useMemo(
    () => (canViewAll ? rows : rows.filter((row) => row.sellerId === currentUserId)),
    [rows, canViewAll, currentUserId],
  );
  const totalTarget = rows.reduce((sum, row) => sum + row.salesTargetUsd, 0);
  const totalSales = rows.reduce((sum, row) => sum + row.salesActualUsd, 0);
  const totalCommission = rows.reduce((sum, row) => sum + row.commissionEstimateUsd, 0);
  const avgProgress =
    rows.filter((row) => row.progressPct !== null).length > 0
      ? rows
          .filter((row) => row.progressPct !== null)
          .reduce((sum, row) => sum + (row.progressPct ?? 0), 0) /
        rows.filter((row) => row.progressPct !== null).length
      : null;

  const chooseSeller = (sellerId: string) => {
    const row = rows.find((entry) => entry.sellerId === sellerId);
    if (!row) {
      setForm((prev) => ({ ...prev, sellerId }));
      return;
    }
    setForm({
      sellerId,
      period: row.period,
      salesTargetUsd: String(row.salesTargetUsd),
      collectionTargetUsd: String(row.collectionTargetUsd),
      commissionPct: String(row.commissionPct),
      bonusUsd: String(row.bonusUsd),
      notes: row.goalNotes,
    });
  };

  const saveGoal = async () => {
    if (!form.sellerId) {
      toast('Selecciona un vendedor.', 'error');
      return;
    }
    setSaving(true);
    try {
      await api.put('/crm/goals', {
        sellerId: form.sellerId,
        period: form.period,
        salesTargetUsd: Number(form.salesTargetUsd) || 0,
        collectionTargetUsd: Number(form.collectionTargetUsd) || 0,
        commissionPct: Number(form.commissionPct) || 0,
        bonusUsd: Number(form.bonusUsd) || 0,
        notes: form.notes.trim(),
      });
      toast('Meta guardada.', 'success');
      await load();
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setSaving(false);
    }
  };

  const deleteGoal = async (row: SalesPerformanceRow) => {
    if (!row.goalId) return;
    if (!window.confirm(`¿Eliminar la meta de ${row.sellerName} para ${row.period}?`)) return;
    setDeletingId(row.goalId);
    try {
      await api.delete(`/crm/goals/${row.goalId}`);
      toast('Meta eliminada.', 'success');
      await load();
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="label">Objetivos comerciales</div>
          <h2 className="mt-0.5 flex items-center gap-2 text-[17px] font-semibold text-mist-50">
            <Target className="h-4.5 w-4.5 text-amber" /> Metas y comisiones
          </h2>
          <p className="mt-1 max-w-2xl text-[11.5px] text-mist-500">
            Base local: oportunidades ganadas del CRM{data?.cartEnabled ? ' y documentos locales confirmados' : ''}.
            No modifica el ERP ni calcula nómina; la comisión es una estimación para seguimiento comercial.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="label !mb-0" htmlFor="goals-period">Período</label>
          <input
            id="goals-period"
            type="month"
            className="input !w-auto"
            value={period}
            onChange={(event) => setPeriod(event.target.value || currentPeriod())}
          />
          <button type="button" className="btn btn-sm" onClick={() => void load()} disabled={loading}>
            <RefreshCw className={loading ? 'h-3.5 w-3.5 animate-spin' : 'h-3.5 w-3.5'} /> Actualizar
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-rose-400/35 bg-rose-400/10 px-3 py-2 text-[11.5px] text-rose-200">{error}</div>
      )}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Meta total del equipo" value={fmtUsd(totalTarget)} sub={`${fmtInt(rows.length)} vendedor(es)`} icon={Target} tone="amber" />
        <StatCard label="Ventas locales del período" value={fmtUsd(totalSales)} sub="Base de cumplimiento local" icon={TrendingUp} tone="signal" />
        <StatCard
          label="Cumplimiento promedio"
          value={avgProgress === null ? '—' : `${avgProgress.toFixed(1)}%`}
          sub="Sobre vendedores con meta"
          icon={Award}
          tone="violet"
        />
        <StatCard label="Comisiones estimadas" value={fmtUsd(totalCommission)} sub="Incluye bonos por meta cumplida" icon={Medal} tone="amber" />
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
        <Panel title="Ranking y avance por vendedor" icon={Users} noPadding>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-[11.5px]">
              <thead>
                <tr className="border-b border-line text-left text-[10px] uppercase tracking-wide text-mist-500">
                  <th className="px-3 py-2">#</th>
                  <th className="px-3 py-2">Vendedor</th>
                  <th className="px-3 py-2 text-right">Ventas</th>
                  <th className="px-3 py-2 text-right">Meta</th>
                  <th className="px-3 py-2">Avance</th>
                  <th className="px-3 py-2 text-right">Comisión est.</th>
                  <th className="px-3 py-2 text-right">Cobranza</th>
                  {data?.cartEnabled && <th className="px-3 py-2 text-right">Docs. locales</th>}
                  <th className="px-3 py-2 text-right">Pipeline</th>
                  {canManage && <th className="px-3 py-2" />}
                </tr>
              </thead>
              <tbody>
                {ranked.map((row) => (
                  <tr key={row.sellerId} className="border-b border-line/60 last:border-0">
                    <td className="nums px-3 py-2.5 font-mono text-mist-500">{String(row.rank).padStart(2, '0')}</td>
                    <td className="px-3 py-2.5">
                      <div className="font-medium text-mist-50">{row.sellerName}</div>
                      <div className="text-[10px] text-mist-500">{row.roleName} · base: {row.baseLabel}</div>
                    </td>
                    <td className="nums px-3 py-2.5 text-right font-mono font-semibold text-mist-50">{fmtUsd(row.salesActualUsd)}</td>
                    <td className="nums px-3 py-2.5 text-right font-mono text-mist-300">{fmtUsd(row.salesTargetUsd)}</td>
                    <td className="min-w-[120px] px-3 py-2.5">
                      <div className="mb-1 flex items-center justify-between text-[10px] text-mist-500">
                        <span>{row.progressPct === null ? 'Sin meta' : `${row.progressPct}%`}</span>
                        {row.bonusQualified && <span className="text-emerald-300">Bono</span>}
                      </div>
                      <ProgressBar value={row.progressPct ?? 0} color={row.progressPct !== null && row.progressPct >= 100 ? 'var(--chart-green)' : undefined} />
                    </td>
                    <td className="nums px-3 py-2.5 text-right font-mono text-emerald-300">{fmtUsd(row.commissionEstimateUsd)}</td>
                    <td className="nums px-3 py-2.5 text-right font-mono text-mist-300">
                      {fmtUsd(row.collectionActualUsd)}
                      {row.collectionTargetUsd > 0 && <div className="text-[9.5px] text-mist-500">meta {fmtUsd(row.collectionTargetUsd)}</div>}
                    </td>
                    {data?.cartEnabled && (
                      <td className="nums px-3 py-2.5 text-right font-mono text-mist-300">
                        {row.openOrders} ped. / {row.openQuotes} cot.
                        <div className="text-[9.5px] text-mist-500">{fmtUsd(row.orderDocsUsd)}</div>
                      </td>
                    )}
                    <td className="nums px-3 py-2.5 text-right font-mono text-mist-300">
                      {fmtUsd(row.pipelineOpenUsd)}
                      <div className="text-[9.5px] text-mist-500">{row.openDeals} abiertas</div>
                    </td>
                    {canManage && (
                      <td className="px-3 py-2.5 text-right">
                        {row.goalId && (
                          <button
                            type="button"
                            className="btn btn-xs btn-ghost !px-1.5 text-rose-300"
                            disabled={deletingId === row.goalId}
                            onClick={() => void deleteGoal(row)}
                            title="Eliminar meta"
                          >
                            {deletingId === row.goalId ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
                {!ranked.length && !loading && (
                  <tr>
                    <td colSpan={data?.cartEnabled ? 10 : 9} className="px-3 py-6 text-center text-[11.5px] text-mist-500">
                      No hay vendedores activos para mostrar.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </Panel>

        {canManage ? (
          <Panel title="Asignar meta" icon={Target}>
            <div className="space-y-3">
              <div>
                <label className="label" htmlFor="goal-seller">Vendedor</label>
                <select
                  id="goal-seller"
                  className="input mt-1"
                  value={form.sellerId}
                  onChange={(event) => chooseSeller(event.target.value)}
                >
                  <option value="">Selecciona vendedor…</option>
                  {owners.map((owner) => (
                    <option key={owner.id} value={owner.id}>{owner.name} · {owner.roleName}</option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="label" htmlFor="goal-period">Período</label>
                  <input
                    id="goal-period"
                    type="month"
                    className="input mt-1"
                    value={form.period}
                    onChange={(event) => setForm((prev) => ({ ...prev, period: event.target.value || period }))}
                  />
                </div>
                <div>
                  <label className="label" htmlFor="goal-commission">Comisión %</label>
                  <input
                    id="goal-commission"
                    type="number"
                    min={0}
                    max={100}
                    step="0.1"
                    className="input mt-1"
                    value={form.commissionPct}
                    onChange={(event) => setForm((prev) => ({ ...prev, commissionPct: event.target.value }))}
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="label" htmlFor="goal-sales">Meta ventas USD</label>
                  <input
                    id="goal-sales"
                    type="number"
                    min={0}
                    step="10"
                    className="input mt-1"
                    value={form.salesTargetUsd}
                    onChange={(event) => setForm((prev) => ({ ...prev, salesTargetUsd: event.target.value }))}
                  />
                </div>
                <div>
                  <label className="label" htmlFor="goal-collection">Meta cobranza USD</label>
                  <input
                    id="goal-collection"
                    type="number"
                    min={0}
                    step="10"
                    className="input mt-1"
                    value={form.collectionTargetUsd}
                    onChange={(event) => setForm((prev) => ({ ...prev, collectionTargetUsd: event.target.value }))}
                  />
                </div>
              </div>
              <div>
                <label className="label" htmlFor="goal-bonus">Bono por cumplir meta (USD)</label>
                <input
                  id="goal-bonus"
                  type="number"
                  min={0}
                  step="5"
                  className="input mt-1"
                  value={form.bonusUsd}
                  onChange={(event) => setForm((prev) => ({ ...prev, bonusUsd: event.target.value }))}
                />
              </div>
              <div>
                <label className="label" htmlFor="goal-notes">Notas</label>
                <textarea
                  id="goal-notes"
                  className="input mt-1 min-h-[64px] resize-y"
                  value={form.notes}
                  onChange={(event) => setForm((prev) => ({ ...prev, notes: event.target.value }))}
                  placeholder="Condiciones, productos foco, acuerdos…"
                />
              </div>
              <button type="button" className="btn btn-sm btn-primary w-full" onClick={() => void saveGoal()} disabled={saving}>
                {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />} Guardar meta
              </button>
            </div>
          </Panel>
        ) : (
          <Panel title="Mi meta" icon={Target}>
            {ranked[0] ? (
              <div className="space-y-2 text-[11.5px] text-mist-300">
                <div className="text-[18px] font-semibold text-mist-50">{fmtUsd(ranked[0].salesActualUsd)}</div>
                <div className="text-mist-500">Meta {fmtUsd(ranked[0].salesTargetUsd)} · {ranked[0].progressPct === null ? 'sin meta' : `${ranked[0].progressPct}%`}</div>
                <ProgressBar value={ranked[0].progressPct ?? 0} />
                <div>Comisión estimada: <strong className="text-emerald-300">{fmtUsd(ranked[0].commissionEstimateUsd)}</strong></div>
              </div>
            ) : (
              <p className="text-[11.5px] text-mist-500">Sin meta asignada para este período.</p>
            )}
          </Panel>
        )}
      </div>
    </div>
  );
}
