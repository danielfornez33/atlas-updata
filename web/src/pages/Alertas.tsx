import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  BellRing,
  CheckCircle2,
  LockKeyhole,
  Plus,
  RefreshCw,
  ShieldAlert,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import { useAsync } from '../lib/hooks';
import { useApp } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import {
  ALL_TIERS,
  RULE_META,
  SEVERITY_META,
  TIER_COLORS,
  tierStyle,
} from '../lib/constants';
import { cn, fmtCompact, fmtDec, fmtInt, fmtPctSigned, fmtShare, timeAgo } from '../lib/format';
import type {
  AlertRule,
  AlertsEvaluation,
  EntityMetrics,
  Role,
  RuleType,
  Severity,
} from '../lib/types';
import { EntitySearchInput } from '../components/EntitySearchInput';
import {
  Badge,
  Delta,
  EmptyState,
  ErrorBlock,
  InlineStat,
  LoadingBlock,
  Panel,
  RoleBadge,
  Segmented,
  Spinner,
  StatCard,
  TierBadge,
} from '../components/ui';

function describeRule(rule: AlertRule): string {
  switch (rule.type) {
    case 'score_below':
      return `Score ${rule.role} < ${rule.threshold} pts`;
    case 'score_above':
      return `Score ${rule.role} ≥ ${rule.threshold} pts`;
    case 'units_drop_pct':
      return `Caída de unidades ${rule.role} ≥ ${rule.threshold}%`;
    case 'no_activity':
      return `Menos de ${rule.threshold} mes(es) con actividad (12m)`;
    case 'tier_in':
      return `Tier ${rule.role} en ${rule.tiers.join(', ')}`;
    default:
      return '';
  }
}

const DEFAULT_FORM = {
  name: '',
  type: 'units_drop_pct' as RuleType,
  role: 'DESTINO' as Role,
  threshold: String(RULE_META.units_drop_pct.defaultThreshold),
  tiers: [] as string[],
  severity: 'media' as Severity,
  cod_entidad: '',
};

export default function AlertasPage() {
  const navigate = useNavigate();
  const {
    workspace,
    addWatch,
    removeWatch,
    createRule,
    updateRule,
    deleteRule,
    toast,
  } = useApp();
  const { can } = useAuth();
  const canManage = can('alerts.manage');

  const watchlist = workspace?.watchlist ?? [];
  const rules = workspace?.rules ?? [];
  const watchCodes = useMemo(() => watchlist.map((w) => w.cod_entidad), [watchlist]);
  const evalKey = useMemo(
    () =>
      `${watchCodes.join(',')}::${rules
        .map((r) => `${r.id}:${r.type}:${r.threshold}:${r.role}:${r.tiers.join('|')}:${r.cod_entidad}:${r.severity}:${r.enabled}`)
        .join(';')}`,
    [watchCodes, rules],
  );

  const evaluation = useAsync<AlertsEvaluation>(
    () => api.get<AlertsEvaluation>('/alerts/evaluate'),
    [evalKey],
    { keepPrevious: true },
  );
  const evalData = evaluation.data;

  const [severityFilter, setSeverityFilter] = useState<string>('');
  const [confirmRuleId, setConfirmRuleId] = useState<string | null>(null);
  const [form, setForm] = useState({ ...DEFAULT_FORM });
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [addingWatch, setAddingWatch] = useState(false);

  const metricsByCode = useMemo(() => {
    const map = new Map<string, EntityMetrics>();
    for (const item of evalData?.watchlist ?? []) map.set(item.cod_entidad, item);
    return map;
  }, [evalData]);

  const alerts = evalData?.alerts ?? [];
  const filteredAlerts = severityFilter ? alerts.filter((a) => a.severity === severityFilter) : alerts;
  const severityCounts = useMemo(() => {
    const counts: Record<string, number> = { alta: 0, media: 0, baja: 0 };
    for (const alert of alerts) counts[alert.severity] = (counts[alert.severity] ?? 0) + 1;
    return counts;
  }, [alerts]);

  const activeRules = rules.filter((r) => r.enabled).length;
  const ruleMeta = RULE_META[form.type];

  const toggleTier = (tier: string) => {
    setForm((prev) => ({
      ...prev,
      tiers: prev.tiers.includes(tier) ? prev.tiers.filter((t) => t !== tier) : [...prev.tiers, tier],
    }));
  };

  const handleAddWatch = async (code: string, name: string) => {
    if (watchCodes.includes(code)) {
      toast(`${name} ya está en la watchlist`, 'info');
      return;
    }
    setAddingWatch(true);
    await addWatch([code]);
    setAddingWatch(false);
  };

  const handleCreateRule = async () => {
    setFormError(null);
    if (ruleMeta.needsThreshold) {
      const value = Number(form.threshold);
      if (form.threshold.trim() === '' || !Number.isFinite(value)) {
        setFormError('Ingresa un umbral numérico válido.');
        return;
      }
      if (form.type === 'units_drop_pct' && (value <= 0 || value > 100)) {
        setFormError('La caída debe estar entre 1 y 100%.');
        return;
      }
      if ((form.type === 'score_below' || form.type === 'score_above') && (value < 0 || value > 100)) {
        setFormError('El score debe estar entre 0 y 100.');
        return;
      }
    }
    if (form.type === 'tier_in' && form.tiers.length === 0) {
      setFormError('Selecciona al menos un tier.');
      return;
    }
    setSubmitting(true);
    const ok = await createRule({
      name: form.name.trim() || ruleMeta.defaultName,
      type: form.type,
      role: form.role,
      threshold: ruleMeta.needsThreshold ? Number(form.threshold) : null,
      tiers: form.type === 'tier_in' ? form.tiers : [],
      severity: form.severity,
      cod_entidad: form.cod_entidad || null,
      enabled: true,
    });
    setSubmitting(false);
    if (ok) {
      setForm({ ...DEFAULT_FORM, role: form.role, severity: form.severity });
    }
  };

  const watchedMetrics: Array<{ code: string; metrics: EntityMetrics | null }> = watchCodes.map((code) => ({
    code,
    metrics: metricsByCode.get(code) ?? null,
  }));

  return (
    <div className="animate-fade-up space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="label mb-1.5">Operación · Vigilancia y monitoreo</div>
          <h1 className="text-[24px] font-semibold tracking-[-0.01em] text-mist-50 lg:text-[27px]">Alertas &amp; watchlist</h1>
          <p className="mt-1 max-w-2xl text-[12.5px] leading-relaxed text-mist-500">
            Vigila empresas clave y define reglas sobre sus señales de actividad de mercado: score, caída de unidades, baja
            actividad o tier. Las reglas se evalúan contra la analítica en caché de los últimos 12 meses.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {evalData && (
            <span className="hidden font-mono text-[10px] uppercase tracking-[0.12em] text-mist-600 sm:block">
              Evaluado {timeAgo(evalData.evaluatedAt)}
            </span>
          )}
          <button type="button" className="btn btn-sm btn-primary" onClick={evaluation.reload} disabled={evaluation.loading}>
            <RefreshCw className={cn('h-3.5 w-3.5', evaluation.loading && 'animate-spin')} /> Evaluar ahora
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard label="Empresas vigiladas" value={fmtInt(watchlist.length)} sub="watchlist persistente" icon={Star} tone="amber" />
        <StatCard label="Reglas activas" value={`${activeRules} / ${rules.length}`} sub="reglas habilitadas sobre la watchlist" icon={ShieldAlert} tone="signal" />
        <StatCard
          label="Alertas disparadas"
          value={evalData ? fmtInt(alerts.length) : '—'}
          sub={evalData ? `${severityCounts.alta} alta(s) · ${severityCounts.media} media(s) · ${severityCounts.baja} baja(s)` : 'sin evaluar'}
          icon={BellRing}
          tone={alerts.length ? 'neg' : 'default'}
        />
        <StatCard
          label="Última evaluación"
          value={evalData ? timeAgo(evalData.evaluatedAt) : '—'}
          sub="se recalcula al cambiar la watchlist o las reglas"
          icon={Activity}
          tone="violet"
        />
      </div>

      {evaluation.error && !evalData && <ErrorBlock message={evaluation.error} onRetry={evaluation.reload} />}

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        {/* Alertas disparadas */}
        <Panel
          eyebrow="Motor de reglas"
          title="Alertas disparadas"
          icon={BellRing}
          actions={
            <div className="flex flex-wrap items-center gap-1">
              {[
                { key: '', label: `Todas (${alerts.length})` },
                { key: 'alta', label: `Alta (${severityCounts.alta ?? 0})` },
                { key: 'media', label: `Media (${severityCounts.media ?? 0})` },
                { key: 'baja', label: `Baja (${severityCounts.baja ?? 0})` },
              ].map((item) => (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setSeverityFilter(item.key)}
                  className={cn(
                    'rounded-md border px-2 py-1 font-mono text-[9.5px] uppercase tracking-wider transition-colors',
                    severityFilter === item.key ? 'border-signal/45 bg-signal/10 text-signal-bright' : 'border-line bg-abyss-925 text-mist-500 hover:text-mist-200',
                  )}
                >
                  {item.label}
                </button>
              ))}
            </div>
          }
        >
          {evaluation.loading && !evalData ? (
            <LoadingBlock label="Evaluando reglas de alerta" />
          ) : alerts.length === 0 ? (
            <EmptyState
              icon={CheckCircle2}
              title={watchlist.length === 0 ? 'Aún no hay empresas vigiladas' : rules.length === 0 ? 'No has definido reglas de alerta' : 'Sin alertas disparadas'}
              description={
                watchlist.length === 0
                  ? canManage
                    ? 'Añade empresas a la watchlist (aquí al lado) y crea reglas para monitorear sus señales de actividad.'
                    : 'Un usuario con permiso para gestionar alertas debe añadir empresas a la watchlist para comenzar el monitoreo.'
                  : rules.length === 0
                    ? canManage
                      ? 'Crea tu primera regla en el panel «Nueva regla»: por ejemplo, caída de unidades ≥ 30% o score por debajo de 50.'
                      : 'No hay reglas configuradas. Un usuario con permiso para gestionar alertas puede definirlas.'
                    : 'Ninguna regla se cumple ahora mismo para las empresas vigiladas. Puedes ajustar umbrales o añadir más empresas.'
              }
              className="!py-12"
            />
          ) : filteredAlerts.length === 0 ? (
            <EmptyState icon={BellRing} title="Sin alertas en esta severidad" description="Cambia el filtro para ver todas las alertas." className="!py-10" />
          ) : (
            <div className={cn('space-y-2.5', evaluation.loading && 'opacity-60')}>
              {filteredAlerts.map((alert) => {
                const sev = SEVERITY_META[alert.severity];
                return (
                  <div
                    key={alert.id}
                    className="group relative overflow-hidden rounded-lg border border-line bg-abyss-925/60 p-3.5 pl-4 transition-colors hover:border-line-strong"
                  >
                    <span className={cn('absolute inset-y-0 left-0 w-1', sev.bar)} />
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge className={sev.className} dot={sev.dot}>
                            {sev.label}
                          </Badge>
                          <RoleBadge role={alert.role} />
                          <span className="font-mono text-[10px] uppercase tracking-wider text-mist-500">{alert.ruleName}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => navigate(`/empresas/${alert.cod_entidad}`)}
                          className="mt-2 flex items-start gap-1.5 text-left text-[13px] font-medium leading-snug text-mist-50 hover:text-signal-bright"
                        >
                          {alert.razon_social}
                          <ArrowUpRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-mist-500" />
                        </button>
                        <div className="mt-0.5 font-mono text-[10px] text-mist-500">#{alert.cod_entidad}</div>
                        <p className="mt-2 text-[12px] leading-relaxed text-mist-300">{alert.message}</p>
                      </div>
                      <div className="hidden shrink-0 rounded-lg border border-line bg-abyss-900 px-2.5 py-2 text-right sm:block">
                        <div className="label !text-[8.5px]">Valor</div>
                        <div className="nums mt-1 font-mono text-[14px] font-semibold text-mist-50">
                          {typeof alert.value === 'number' ? fmtDec(alert.value, 1) : alert.value ?? '—'}
                        </div>
                        <div className="mt-1 font-mono text-[9px] text-mist-600">umbral {String(alert.threshold ?? '—')}</div>
                      </div>
                    </div>
                  </div>
                );
              })}
              {evalData && (
                <div className="flex items-start gap-2 rounded-lg border border-line bg-abyss-925/40 px-3 py-2.5 text-[10.5px] leading-relaxed text-mist-500">
                  <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0 text-amber" />
                  <span>
                    Las alertas reflejan cambios en la actividad observada en el mercado (últimos 12 meses). El mes más reciente
                    puede estar en curso; valida antes de contactar al cliente. No constituyen alertas de crédito ni de pagos.
                  </span>
                </div>
              )}
            </div>
          )}
        </Panel>

        {/* Watchlist */}
        <Panel eyebrow="Cuentas vigiladas" title="Watchlist" icon={Star}>
          {canManage ? (
            <div className="mb-3">
              <EntitySearchInput
                placeholder="Añadir empresa a la watchlist…"
                onSelect={(entity) => void handleAddWatch(entity.cod_entidad, entity.razon_social)}
                clearOnSelect
                excludeCodes={watchCodes}
              />
              {addingWatch && (
                <div className="mt-1.5 flex items-center gap-1.5 text-[11px] text-mist-500">
                  <Spinner className="h-3 w-3" /> Añadiendo…
                </div>
              )}
            </div>
          ) : (
            <div className="mb-3 flex items-start gap-2 rounded-md border border-line bg-abyss-925/50 px-3 py-2.5 text-[11.5px] leading-relaxed text-mist-500">
              <LockKeyhole className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              Modo solo lectura: puedes consultar la watchlist, pero no añadir ni quitar empresas.
            </div>
          )}

          {watchedMetrics.length === 0 ? (
            <EmptyState
              icon={Star}
              title="Watchlist vacía"
              description={
                canManage
                  ? 'Busca empresas arriba o añádelas con la estrella desde el directorio, el screener, las oportunidades o la ficha 360.'
                  : 'Aún no hay empresas vigiladas. Un usuario con permiso para gestionar alertas puede añadirlas.'
              }
              className="!py-10"
            />
          ) : (
            <div className={cn('space-y-2', evaluation.loading && 'opacity-70')}>
              {watchedMetrics.map(({ code, metrics }) => {
                const name = metrics?.razon_social ?? `Entidad #${code}`;
                const o = metrics?.scores.ORIGEN ?? null;
                const d = metrics?.scores.DESTINO ?? null;
                const dest = metrics?.trend.DESTINO ?? null;
                const orig = metrics?.trend.ORIGEN ?? null;
                const delta = dest?.units_change_pct ?? orig?.units_change_pct ?? null;
                return (
                  <div key={code} className="rounded-lg border border-line bg-abyss-925/60 p-3">
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => navigate(`/empresas/${code}`)}
                        className="group min-w-0 text-left"
                      >
                        <div className="line-clamp-1 text-[12.5px] font-medium text-mist-50 group-hover:text-signal-bright">{name}</div>
                        <div className="mt-0.5 text-[10px] text-mist-500">
                          #{code}
                          {metrics?.tipo ? ` · ${metrics.tipo}` : ''}
                          {metrics?.estado ? ` · ${metrics.estado}` : ''}
                        </div>
                      </button>
                      <div className="flex shrink-0 items-center gap-0.5">
                        <button
                          type="button"
                          className="btn btn-xs btn-ghost !px-1.5"
                          title="Abrir ficha 360"
                          onClick={() => navigate(`/empresas/${code}`)}
                        >
                          <ArrowUpRight className="h-3.5 w-3.5" />
                        </button>
                        {canManage && (
                          <button
                            type="button"
                            className="btn btn-xs btn-ghost !px-1.5 hover:text-rose-300"
                            title="Quitar de la watchlist"
                            onClick={() => void removeWatch(code)}
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="mt-2.5 grid grid-cols-3 gap-2">
                      <div className="rounded-lg border border-line bg-abyss-900/70 px-2.5 py-2">
                        <div className="label !text-[8px]">Score origen</div>
                        <div className="mt-1 flex items-center gap-1.5">
                          <span className="nums font-mono text-[13px] font-semibold text-mist-50">{o ? o.score : '—'}</span>
                          {o && <TierBadge tier={o.tier} />}
                        </div>
                      </div>
                      <div className="rounded-lg border border-line bg-abyss-900/70 px-2.5 py-2">
                        <div className="label !text-[8px]">Score destino</div>
                        <div className="mt-1 flex items-center gap-1.5">
                          <span className="nums font-mono text-[13px] font-semibold text-mist-50">{d ? d.score : '—'}</span>
                          {d && <TierBadge tier={d.tier} />}
                        </div>
                      </div>
                      <div className="rounded-lg border border-line bg-abyss-900/70 px-2.5 py-2">
                        <div className="label !text-[8px]">Var. unidades</div>
                        <div className="mt-1.5 flex items-center">
                          <Delta value={delta} />
                        </div>
                      </div>
                    </div>
                    {metrics && (
                      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-mist-500">
                        <span>Actividad: {metrics.activityMonths ?? '—'} mes(es) en 12m</span>
                        {dest?.latest_unidades !== null && dest?.latest_unidades !== undefined && (
                          <span>Unid. destino último mes: {fmtCompact(dest.latest_unidades)}</span>
                        )}
                        {orig?.latest_envios ? <span>Envíos origen: {fmtInt(orig.latest_envios)}</span> : null}
                      </div>
                    )}
                    {!metrics && (
                      <div className="mt-2 text-[10.5px] text-mist-500">Sin métricas todavía; pulsa «Evaluar ahora» o espera unos segundos.</div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </Panel>
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_400px]">
        {/* Reglas */}
        <Panel eyebrow="Automatización" title="Reglas de alerta" icon={ShieldAlert} noPadding>
          {rules.length === 0 ? (
            <EmptyState
              icon={ShieldAlert}
              title="Sin reglas configuradas"
              description={
                canManage
                  ? 'Crea una regla con el formulario de la derecha. Cada regla se aplica a todas las empresas de tu watchlist o solo a una entidad concreta.'
                  : 'No hay reglas configuradas. Un usuario con permiso para gestionar alertas puede definirlas.'
              }
              className="!py-12"
            />
          ) : (
            <div className="divide-y divide-line">
              {rules.map((rule) => {
                const sev = SEVERITY_META[rule.severity];
                return (
                  <div key={rule.id} className={cn('flex flex-wrap items-center gap-3 px-4 py-3', !rule.enabled && 'opacity-55')}>
                    <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: sev.dot }} />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[12.5px] font-medium text-mist-100">{rule.name}</span>
                        <Badge className={sev.className}>{sev.label}</Badge>
                        <RoleBadge role={rule.role} />
                        {rule.cod_entidad && (
                          <span className="font-mono text-[10px] text-mist-500">solo #{rule.cod_entidad}</span>
                        )}
                      </div>
                      <div className="mt-1 text-[11.5px] text-mist-400">{describeRule(rule)}</div>
                      <div className="mt-0.5 text-[10px] text-mist-600">
                        {RULE_META[rule.type].hint}
                      </div>
                    </div>
                    {canManage && (
                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          role="switch"
                          aria-checked={rule.enabled}
                          title={rule.enabled ? 'Desactivar regla' : 'Activar regla'}
                          onClick={() => void updateRule(rule.id, { enabled: !rule.enabled })}
                          className={cn(
                            'relative h-5 w-9 rounded-full border transition-colors',
                            rule.enabled ? 'border-signal/50 bg-signal/25' : 'border-line-strong bg-abyss-900',
                          )}
                        >
                          <span
                            className={cn(
                              'absolute top-0.5 h-3.5 w-3.5 rounded-full bg-mist-100 transition-transform',
                              rule.enabled ? 'translate-x-[17px] bg-signal-bright' : 'translate-x-0.5 bg-mist-500',
                            )}
                          />
                        </button>
                        {confirmRuleId === rule.id ? (
                          <>
                            <button type="button" className="btn btn-xs btn-ghost" onClick={() => setConfirmRuleId(null)}>
                              Cancelar
                            </button>
                            <button
                              type="button"
                              className="btn btn-xs btn-danger"
                              onClick={() => {
                                setConfirmRuleId(null);
                                void deleteRule(rule.id);
                              }}
                            >
                              Eliminar
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            className="btn btn-xs btn-ghost !px-1.5 hover:text-rose-300"
                            title="Eliminar regla"
                            onClick={() => setConfirmRuleId(rule.id)}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
          <div className="border-t border-line px-4 py-3 text-[10.5px] leading-relaxed text-mist-500">
            Evaluación bajo demanda contra la analítica de los últimos 12 meses (caché de 10 min). Las variaciones de unidades
            comparan el último mes con actividad frente al anterior; el mes en curso puede ser parcial.
          </div>
        </Panel>

        {/* Nueva regla */}
        {canManage ? (
        <Panel eyebrow="Constructor de reglas" title="Nueva regla de alerta" icon={Plus}>
          <div className="space-y-3.5">
            <div>
              <div className="label mb-1.5">Nombre (opcional)</div>
              <input
                className="input"
                placeholder={ruleMeta.defaultName}
                value={form.name}
                maxLength={100}
                onChange={(event) => setForm({ ...form, name: event.target.value })}
              />
            </div>

            <div>
              <div className="label mb-1.5">Tipo de condición</div>
              <select
                className="input"
                value={form.type}
                onChange={(event) => {
                  const type = event.target.value as RuleType;
                  setFormError(null);
                  setForm({ ...form, type, threshold: String(RULE_META[type].defaultThreshold) });
                }}
              >
                {(Object.keys(RULE_META) as RuleType[]).map((type) => (
                  <option key={type} value={type}>
                    {RULE_META[type].label}
                  </option>
                ))}
              </select>
              <p className="mt-1.5 text-[11px] leading-relaxed text-mist-500">{ruleMeta.hint}</p>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <div className="label mb-1.5">Rol analizado</div>
                <Segmented
                  className="w-full"
                  size="sm"
                  value={form.role}
                  onChange={(role) => setForm({ ...form, role })}
                  options={[
                    { value: 'ORIGEN', label: 'Proveedor' },
                    { value: 'DESTINO', label: 'Comprador' },
                  ]}
                />
              </div>
              <div>
                <div className="label mb-1.5">Severidad</div>
                <Segmented
                  className="w-full"
                  size="sm"
                  value={form.severity}
                  onChange={(severity) => setForm({ ...form, severity })}
                  options={[
                    { value: 'alta', label: 'Alta' },
                    { value: 'media', label: 'Media' },
                    { value: 'baja', label: 'Baja' },
                  ]}
                />
              </div>
            </div>

            {ruleMeta.needsThreshold && (
              <div>
                <div className="label mb-1.5">
                  {ruleMeta.thresholdLabel} ({ruleMeta.unit})
                </div>
                <input
                  className="input font-mono"
                  type="number"
                  value={form.threshold}
                  min={form.type === 'score_below' || form.type === 'score_above' ? 0 : 1}
                  max={form.type === 'no_activity' ? 24 : form.type === 'units_drop_pct' ? 100 : 100}
                  onChange={(event) => setForm({ ...form, threshold: event.target.value })}
                />
              </div>
            )}

            {form.type === 'tier_in' && (
              <div>
                <div className="label mb-1.5">Tiers objetivo (selección múltiple)</div>
                <div className="flex flex-wrap gap-1.5">
                  {ALL_TIERS.map((tier) => {
                    const active = form.tiers.includes(tier);
                    return (
                      <button
                        key={tier}
                        type="button"
                        onClick={() => toggleTier(tier)}
                        className={cn(
                          'rounded-md border px-2.5 py-1.5 font-mono text-[10.5px] font-semibold uppercase tracking-wider transition-all',
                          active ? tierStyle(tier) : 'border-line bg-abyss-925 text-mist-400 hover:border-line-strong hover:text-mist-100',
                        )}
                      >
                        <span className="mr-1 inline-block h-1.5 w-1.5 rounded-full" style={{ background: TIER_COLORS[tier] }} />
                        {tier}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div>
              <div className="label mb-1.5">Aplicar a</div>
              <select className="input" value={form.cod_entidad} onChange={(event) => setForm({ ...form, cod_entidad: event.target.value })}>
                <option value="">Toda mi watchlist ({watchlist.length} empresa(s))</option>
                {watchedMetrics.map(({ code, metrics }) => (
                  <option key={code} value={code}>
                    Solo #{code} — {metrics?.razon_social ?? 'Entidad'}
                  </option>
                ))}
              </select>
            </div>

            {formError && (
              <div className="flex items-start gap-2 rounded-lg border border-rose-400/35 bg-rose-400/[0.07] px-3 py-2 text-[11.5px] text-rose-200">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {formError}
              </div>
            )}

            <button type="button" className="btn btn-primary w-full" onClick={() => void handleCreateRule()} disabled={submitting}>
              {submitting ? <Spinner className="text-white" /> : <Plus className="h-4 w-4" />}
              Crear regla
            </button>

            <p className="text-[10.5px] leading-relaxed text-mist-500">
              Las reglas se guardan en el workspace local del servidor. Si la watchlist está vacía, la regla no disparará
              alertas hasta que añadas empresas.
            </p>
          </div>
        </Panel>
        ) : (
          <Panel eyebrow="Constructor de reglas" title="Nueva regla de alerta" icon={Plus}>
            <div className="flex items-start gap-2 rounded-lg border border-line bg-abyss-925/50 p-3.5 text-[12px] leading-relaxed text-mist-500">
              <LockKeyhole className="mt-0.5 h-4 w-4 shrink-0" />
              <div>
                <div className="font-semibold text-mist-200">Solo lectura</div>
                <p className="mt-1">
                  Tu rol puede consultar la watchlist, las reglas y las alertas disparadas, pero no crear ni modificar reglas.
                  Solicita el permiso «Gestionar alertas» si necesitas configurarlas.
                </p>
              </div>
            </div>
          </Panel>
        )}
      </div>
    </div>
  );
}
