import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  CalendarRange,
  CheckCircle2,
  Clock,
  CreditCard,
  FileImage,
  Gauge,
  Loader2,
  MapPin,
  MessageSquare,
  Package,
  RefreshCw,
  Search,
  Settings2,
  ShieldAlert,
  Timer,
  Users,
  Volume2,
  Wallet,
} from 'lucide-react';
import { api } from '../../lib/api';
import { useApp } from '../../context/AppContext';
import { cn, errorMessage, fmtInt } from '../../lib/format';
import { vaultGet, vaultSet } from '../../lib/offlineDb';
import type { FieldEngine } from '../../lib/fieldOffline';
import {
  caracasToday,
  creditMeta,
  fmtDayLabel,
  fmtFieldBs,
  fmtFieldDateTime,
  fmtFieldDuration,
  fmtFieldUsd,
  outcomeMeta,
  shiftDay,
} from '../../lib/fieldUi';
import type { FieldCoveragePoint, FieldSupervision, FieldVisit } from '../../lib/types';
import { EmptyState, ErrorBlock, LoadingBlock, Panel, Spinner } from '../ui';

const SUP_CACHE_KEY = 'field:supervision:v1';

function FieldStat({
  label,
  value,
  sub,
  tone = 'default',
  icon: Icon,
}: {
  label: string;
  value: string;
  sub?: string;
  tone?: 'default' | 'signal' | 'good' | 'warn' | 'bad' | 'info';
  icon?: typeof Gauge;
}) {
  const toneClass =
    tone === 'bad'
      ? 'border-rose-400/30'
      : tone === 'warn'
        ? 'border-amber-400/30'
        : tone === 'good'
          ? 'border-emerald-400/25'
          : tone === 'info' || tone === 'signal'
            ? 'border-signal/30'
            : 'border-line';
  const iconTone =
    tone === 'bad'
      ? 'text-rose-300'
      : tone === 'warn'
        ? 'text-amber-300'
        : tone === 'good'
          ? 'text-emerald-300'
          : 'text-signal';
  return (
    <div className={cn('rounded-lg border bg-abyss-850/70 p-3', toneClass)}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10.5px] font-semibold uppercase tracking-[0.09em] text-mist-500">{label}</span>
        {Icon && <Icon className={cn('h-3.5 w-3.5 shrink-0', iconTone)} strokeWidth={1.8} />}
      </div>
      <div className="nums mt-1.5 text-[19px] font-semibold leading-none tracking-[-0.02em] text-mist-50">{value}</div>
      {sub && <div className="mt-1.5 text-[10.5px] leading-snug text-mist-500">{sub}</div>}
    </div>
  );
}

function MiniBar({ pct, tone = 'signal' }: { pct: number | null; tone?: 'signal' | 'good' | 'warn' | 'bad' }) {
  const clamped = Math.max(0, Math.min(100, pct ?? 0));
  const bar =
    tone === 'bad'
      ? 'bg-rose-400'
      : tone === 'warn'
        ? 'bg-amber-400'
        : tone === 'good'
          ? 'bg-emerald-400'
          : 'bg-signal';
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-abyss-900">
      <div className={cn('h-full rounded-full transition-[width]', bar)} style={{ width: `${clamped}%` }} />
    </div>
  );
}

function complianceTone(pct: number | null): 'good' | 'warn' | 'bad' | 'signal' {
  if (pct === null) return 'signal';
  if (pct >= 80) return 'good';
  if (pct >= 50) return 'warn';
  return 'bad';
}

/* ------------------------------------------------------------------ */
/* Mapa de calor y cobertura                                            */
/* ------------------------------------------------------------------ */

function coverageColor(days: number | null): string {
  if (days === null) return '#fb7185';
  if (days > 21) return '#f97316';
  if (days > 14) return '#fbbf24';
  if (days > 7) return '#a3e635';
  return '#34d399';
}

function CoverageHeatmap({ points }: { points: FieldCoveragePoint[] }) {
  const valid = useMemo(
    () =>
      points.filter(
        (point) =>
          point.geo &&
          Number.isFinite(point.geo.lat) &&
          Number.isFinite(point.geo.lng) &&
          point.geo.lat >= -90 &&
          point.geo.lat <= 90 &&
          point.geo.lng >= -180 &&
          point.geo.lng <= 180,
      ),
    [points],
  );

  const bounds = useMemo(() => {
    if (!valid.length) {
      return { minLat: 0, maxLat: 1, minLng: 0, maxLng: 1 };
    }
    const lats = valid.map((point) => point.geo!.lat);
    const lngs = valid.map((point) => point.geo!.lng);
    let minLat = Math.min(...lats);
    let maxLat = Math.max(...lats);
    let minLng = Math.min(...lngs);
    let maxLng = Math.max(...lngs);
    if (maxLat - minLat < 0.02) {
      const center = (maxLat + minLat) / 2;
      minLat = center - 0.012;
      maxLat = center + 0.012;
    }
    if (maxLng - minLng < 0.02) {
      const center = (maxLng + minLng) / 2;
      minLng = center - 0.012;
      maxLng = center + 0.012;
    }
    const latPad = (maxLat - minLat) * 0.08;
    const lngPad = (maxLng - minLng) * 0.08;
    return {
      minLat: minLat - latPad,
      maxLat: maxLat + latPad,
      minLng: minLng - lngPad,
      maxLng: maxLng + lngPad,
    };
  }, [valid]);

  if (!valid.length) {
    return (
      <EmptyState
        icon={MapPin}
        title="Aún no hay coordenadas para el mapa de calor"
        description="Las ubicaciones se registran con el check-in GPS de las visitas (la primera visita fija la referencia del cliente) o al planificar paradas con geolocalización. Cuando el equipo registre visitas verás aquí la cobertura por zona y antigüedad."
        className="!py-8"
      />
    );
  }

  const W = 640;
  const H = 360;
  const PAD = 30;
  const plotW = W - PAD * 2;
  const plotH = H - PAD * 2;
  const xOf = (lng: number) => PAD + ((lng - bounds.minLng) / (bounds.maxLng - bounds.minLng)) * plotW;
  const yOf = (lat: number) => PAD + ((bounds.maxLat - lat) / (bounds.maxLat - bounds.minLat)) * plotH;

  const gridLines = [0, 0.25, 0.5, 0.75, 1];

  return (
    <div className="space-y-2">
      <div className="overflow-hidden rounded-lg border border-line bg-abyss-950/70">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="h-auto w-full text-mist-500"
          role="img"
          aria-label={`Mapa de cobertura con ${valid.length} clientes geolocalizados`}
        >
          <defs>
            <radialGradient id="field-heat-bg" cx="50%" cy="45%" r="75%">
              <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.09" />
              <stop offset="100%" stopColor="transparent" />
            </radialGradient>
          </defs>
          <rect x="0" y="0" width={W} height={H} fill="url(#field-heat-bg)" />
          {gridLines.map((ratio) => (
            <g key={`grid-${ratio}`}>
              <line
                x1={PAD + ratio * plotW}
                x2={PAD + ratio * plotW}
                y1={PAD}
                y2={H - PAD}
                stroke="currentColor"
                strokeOpacity="0.13"
                strokeDasharray="3 5"
              />
              <line
                x1={PAD}
                x2={W - PAD}
                y1={PAD + ratio * plotH}
                y2={PAD + ratio * plotH}
                stroke="currentColor"
                strokeOpacity="0.13"
                strokeDasharray="3 5"
              />
            </g>
          ))}
          <rect
            x={PAD}
            y={PAD}
            width={plotW}
            height={plotH}
            fill="none"
            stroke="currentColor"
            strokeOpacity="0.22"
            rx="4"
          />
          <text x={PAD} y={H - 10} fontSize="9.5" fill="currentColor" fillOpacity="0.65">
            {bounds.minLng.toFixed(3)}° O
          </text>
          <text x={W - PAD} y={H - 10} fontSize="9.5" textAnchor="end" fill="currentColor" fillOpacity="0.65">
            {bounds.maxLng.toFixed(3)}° O
          </text>
          <text x={6} y={PAD - 8} fontSize="9.5" fill="currentColor" fillOpacity="0.65">
            {bounds.maxLat.toFixed(3)}° N
          </text>
          <text x={6} y={H - PAD + 4} fontSize="9.5" fill="currentColor" fillOpacity="0.65">
            {bounds.minLat.toFixed(3)}° N
          </text>

          {valid.map((point) => {
            const color = coverageColor(point.daysSinceVisit);
            const critical = point.daysSinceVisit === null || point.daysSinceVisit > 21;
            const risk = point.creditStatus === 'vencido' || point.creditStatus === 'excedido';
            return (
              <g key={point.cod_entidad}>
                {(point.geofenceAlerts > 0 || risk) && (
                  <circle
                    cx={xOf(point.geo!.lng)}
                    cy={yOf(point.geo!.lat)}
                    r={risk ? 10 : 9}
                    fill="none"
                    stroke={risk ? '#fb7185' : '#f59e0b'}
                    strokeOpacity="0.7"
                    strokeWidth="1.2"
                  />
                )}
                <circle
                  cx={xOf(point.geo!.lng)}
                  cy={yOf(point.geo!.lat)}
                  r={critical ? 5.6 : 4.6}
                  fill={color}
                  fillOpacity="0.86"
                  stroke="#0b1220"
                  strokeWidth="1"
                >
                  <title>
                    {`${point.razon_social} · ${point.zone || 'Sin zona'} · ${
                      point.daysSinceVisit === null ? 'Sin visitas registradas' : `Última visita hace ${point.daysSinceVisit} días`
                    } · ${point.visitCount} visita(s) · ${point.ownerName}${
                      point.geofenceAlerts > 0 ? ` · ${point.geofenceAlerts} alerta(s) de geocerca` : ''
                    }`}
                  </title>
                </circle>
              </g>
            );
          })}
        </svg>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[10.5px] text-mist-500">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-[#34d399]" /> ≤ 7 días
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-[#a3e635]" /> 8–14 días
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-[#fbbf24]" /> 15–21 días
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-[#f97316]" /> &gt; 21 días
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-[#fb7185]" /> Sin visita
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full border border-amber-400" /> Alerta geocerca
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full border border-rose-400" /> Crédito vencido/excedido
        </span>
      </div>
      <p className="text-[10.5px] text-mist-500">
        {valid.length} cliente{valid.length === 1 ? '' : 's'} geolocalizado{valid.length === 1 ? '' : 's'} de {points.length} en cobertura.
        Pasa el cursor sobre cada punto para ver el detalle.
      </p>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Evidencias de visita                                                 */
/* ------------------------------------------------------------------ */

function VisitEvidence({ visit, photoSrc }: { visit: FieldVisit; photoSrc: (id: string) => string | null }) {
  const [failed, setFailed] = useState<Record<string, boolean>>({});
  const images = visit.photos
    .map((id) => ({ id, src: photoSrc(id) }))
    .filter((entry): entry is { id: string; src: string } => Boolean(entry.src));
  const voiceSrc = visit.voiceNoteId ? photoSrc(visit.voiceNoteId) : null;
  const signatureSrc = visit.signatureId ? photoSrc(visit.signatureId) : null;
  if (!images.length && !voiceSrc && !signatureSrc) return null;
  return (
    <div className="mt-2 flex flex-wrap items-start gap-2">
      {images.map(({ id, src }) =>
        failed[id] ? (
          <span key={id} className="inline-flex h-14 w-20 items-center justify-center rounded-md border border-line bg-abyss-900 text-[9.5px] text-mist-500">
            Sin vista previa
          </span>
        ) : (
          <a
            key={id}
            href={src}
            target="_blank"
            rel="noreferrer"
            className="block overflow-hidden rounded-md border border-line transition-colors hover:border-line-bright"
            title="Abrir evidencia"
          >
            <img
              src={src}
              alt={`Evidencia de ${visit.clientName}`}
              className="h-14 w-20 object-cover"
              loading="lazy"
              onError={() => setFailed((previous) => ({ ...previous, [id]: true }))}
            />
          </a>
        ),
      )}
      {signatureSrc && (
        <a
          href={signatureSrc}
          target="_blank"
          rel="noreferrer"
          className="block overflow-hidden rounded-md border border-line bg-white p-0.5 transition-colors hover:border-line-bright"
          title="Abrir firma del cliente"
        >
          <img src={signatureSrc} alt={`Firma de ${visit.clientName}`} className="h-14 w-24 object-contain" loading="lazy" />
        </a>
      )}
      {voiceSrc && (
        <div className="flex items-center gap-1.5 rounded-md border border-line bg-abyss-900/60 px-2 py-1.5">
          <Volume2 className="h-3.5 w-3.5 shrink-0 text-signal" />
          <audio controls src={voiceSrc} className="h-7 max-w-[170px]" preload="none" />
        </div>
      )}
    </div>
  );
}

function VisitCommentBox({ visit, engine }: { visit: FieldVisit; engine: FieldEngine }) {
  const { toast } = useApp();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState('');
  const [saving, setSaving] = useState(false);
  const save = async () => {
    if (!text.trim()) {
      toast('Escribe un comentario de supervisión.', 'error');
      return;
    }
    setSaving(true);
    try {
      await api.patch(`/field/visits/${encodeURIComponent(visit.id)}/comment`, { comment: text.trim() });
      toast('Comentario guardado y notificado al vendedor.', 'success');
      setEditing(false);
      setText('');
      await engine.refresh();
    } catch (error) {
      toast(errorMessage(error), 'error');
    } finally {
      setSaving(false);
    }
  };
  return (
    <div className="mt-2">
      {visit.supervisorComment && !editing && (
        <div className="rounded-md border border-sky-400/30 bg-sky-400/10 px-2.5 py-1.5 text-[10.5px] text-sky-100">
          <span className="font-semibold">Supervisión ({visit.commentedBy ?? 'supervisor'}):</span> {visit.supervisorComment}
        </div>
      )}
      {editing ? (
        <div className="mt-1.5 flex flex-wrap items-start gap-1.5">
          <textarea
            className="input min-h-[54px] flex-1 text-[11.5px]"
            placeholder="Comentario o indicación para el vendedor…"
            value={text}
            onChange={(event) => setText(event.target.value)}
            maxLength={1000}
          />
          <div className="flex gap-1.5">
            <button type="button" className="btn btn-xs btn-primary" disabled={saving || !engine.online} onClick={() => void save()}>
              {saving ? <Loader2 className="h-3 w-3 animate-spin" /> : 'Enviar'}
            </button>
            <button type="button" className="btn btn-xs btn-ghost" onClick={() => setEditing(false)} disabled={saving}>
              Cancelar
            </button>
          </div>
        </div>
      ) : (
        <button type="button" className="btn btn-xs btn-ghost !px-1.5 text-[10px]" onClick={() => setEditing(true)} disabled={!engine.online}>
          <MessageSquare className="h-3 w-3" /> {visit.supervisorComment ? 'Editar comentario' : 'Comentar visita'}
        </button>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Pestaña de supervisión                                               */
/* ------------------------------------------------------------------ */

export function SupervisionTab({
  engine,
  photoSrc,
}: {
  engine: FieldEngine;
  photoSrc: (id: string) => string | null;
}) {
  const { toast } = useApp();
  const data = engine.data;
  const today = data?.today ?? caracasToday();
  const [from, setFrom] = useState(() => shiftDay(today, -29));
  const [to, setTo] = useState(today);
  const [ownerId, setOwnerId] = useState('all');
  const [sup, setSup] = useState<FieldSupervision | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loadedAt, setLoadedAt] = useState<Date | null>(null);
  const [radius, setRadius] = useState(String(data?.settings.geofenceRadiusM ?? 120));
  const [savingRadius, setSavingRadius] = useState(false);
  const [unvisitedQuery, setUnvisitedQuery] = useState('');

  useEffect(() => {
    if (data) setRadius(String(data.settings.geofenceRadiusM));
  }, [data?.settings.geofenceRadiusM]);

  useEffect(() => {
    let cancelled = false;
    void vaultGet<FieldSupervision>(SUP_CACHE_KEY).then((cached) => {
      if (!cancelled && cached) {
        setSup((previous) => previous ?? cached);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const load = useCallback(async () => {
    if (!navigator.onLine) {
      setError('Sin conexión: mostrando la última descarga de supervisión disponible.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const response = await api.get<FieldSupervision>('/field/supervision', { from, to, ownerId });
      setSup(response);
      setLoadedAt(new Date());
      void vaultSet(SUP_CACHE_KEY, response).catch(() => undefined);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [from, ownerId, to]);

  useEffect(() => {
    void load();
  }, [load, engine.online]);

  const handleSaveRadius = async () => {
    const value = Number(radius);
    if (!Number.isFinite(value) || value < 20 || value > 2000) {
      toast('El radio de geocerca debe estar entre 20 y 2000 metros.', 'error');
      return;
    }
    setSavingRadius(true);
    try {
      await api.patch('/field/settings', { geofenceRadiusM: Math.round(value) });
      toast('Radio de geocerca actualizado.', 'success');
      await engine.refresh();
      await load();
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setSavingRadius(false);
    }
  };

  const filteredUnvisited = useMemo(() => {
    const items = sup?.unvisitedClients ?? [];
    const query = unvisitedQuery.trim().toLowerCase();
    if (!query) return items;
    return items.filter((client) =>
      `${client.razon_social} ${client.zone} ${client.ownerName} ${client.cod_entidad}`.toLowerCase().includes(query),
    );
  }, [sup, unvisitedQuery]);

  const validSellers = sup?.sellers ?? data?.sellers ?? [];

  return (
    <div className="space-y-4">
      <Panel
        title="Supervisión de rutas y cobertura"
        eyebrow="Gerencia de campo · datos en tiempo real"
        icon={BarChart3}
        bodyClassName="space-y-3"
        actions={
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => void load()} disabled={loading || !engine.online}>
            {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
            Actualizar
          </button>
        }
      >
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className="label" htmlFor="sup-from">
              Desde
            </label>
            <input id="sup-from" type="date" className="input mt-1" value={from} max={to} onChange={(event) => setFrom(event.target.value)} />
          </div>
          <div>
            <label className="label" htmlFor="sup-to">
              Hasta
            </label>
            <input id="sup-to" type="date" className="input mt-1" value={to} min={from} onChange={(event) => setTo(event.target.value)} />
          </div>
          <div>
            <label className="label" htmlFor="sup-seller">
              Vendedor
            </label>
            <select id="sup-seller" className="input mt-1" value={ownerId} onChange={(event) => setOwnerId(event.target.value)}>
              <option value="all">Todo el equipo</option>
              {validSellers.map((seller) => (
                <option key={seller.id} value={seller.id}>
                  {seller.name}
                </option>
              ))}
            </select>
          </div>
          <div className="flex items-end">
            <div className="w-full rounded-lg border border-line bg-abyss-900/50 px-3 py-2 text-[11px] leading-snug text-mist-500">
              {loadedAt
                ? `Actualizado ${loadedAt.toLocaleTimeString('es-VE', { hour: '2-digit', minute: '2-digit' })}`
                : loading
                  ? 'Consultando rutas, visitas y cartera…'
                  : 'Sin descarga reciente'}
              <span className="mt-0.5 block">
                Rango {from} → {to}
              </span>
            </div>
          </div>
        </div>
        {error && (
          <div className="flex items-start gap-2 rounded-lg border border-amber-400/30 bg-amber-400/10 px-3 py-2 text-[11.5px] leading-snug text-amber-300">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {error}
          </div>
        )}
        {!engine.online && (
          <p className="flex items-start gap-1.5 text-[11px] leading-snug text-mist-500">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-300" />
            Sin conexión: el tablero de supervisión usa la última copia descargada. Se actualiza automáticamente al recuperar señal.
          </p>
        )}
      </Panel>

      {!sup && loading && <LoadingBlock label="Cargando supervisión…" />}
      {!sup && !loading && error && <ErrorBlock message={error} onRetry={() => void load()} />}
      {!sup && !loading && !error && (
        <EmptyState icon={BarChart3} title="Sin datos de supervisión" description="Selecciona un rango de fechas y pulsa Actualizar." />
      )}

      {sup && (
        <>
          {loading && (
            <div className="flex items-center gap-2 text-[11.5px] text-mist-500">
              <Spinner className="h-3.5 w-3.5" /> Actualizando tablero…
            </div>
          )}

          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            <FieldStat
              label="Cumplimiento de ruta"
              value={`${sup.kpis.compliancePct}%`}
              sub={`${fmtInt(sup.kpis.visitedStops)} de ${fmtInt(sup.kpis.plannedStops)} paradas visitadas`}
              tone={complianceTone(sup.kpis.compliancePct)}
              icon={CheckCircle2}
            />
            <FieldStat
              label="Visitas del período"
              value={fmtInt(sup.kpis.totalVisits)}
              sub={`${fmtInt(sup.kpis.effectiveVisits)} efectivas · ${fmtInt(sup.kpis.sinGestionVisits)} sin gestión`}
              tone="info"
              icon={Users}
            />
            <FieldStat
              label="Tiempo de gestión"
              value={fmtFieldDuration(sup.kpis.avgManagementSec)}
              sub={`Traslado promedio: ${fmtFieldDuration(sup.kpis.avgTravelSec)}`}
              tone="default"
              icon={Timer}
            />
            <FieldStat
              label="Cobertura de cartera"
              value={`${sup.kpis.coveragePct}%`}
              sub={`${fmtInt(sup.kpis.clientsUnvisited21)} de ${fmtInt(sup.kpis.clientsTotal)} clientes sin visita 21+ días`}
              tone={sup.kpis.clientsUnvisited21 > 0 ? 'warn' : 'good'}
              icon={Gauge}
            />
            <FieldStat
              label="Cobranza del período"
              value={fmtFieldUsd(sup.kpis.collectedEquivalentUsd)}
              sub={`${fmtFieldUsd(sup.kpis.collectedUsd)} USD + ${fmtFieldBs(sup.kpis.collectedVes)} · ${fmtInt(sup.kpis.payments)} cobro(s)`}
              tone="good"
              icon={Wallet}
            />
            <FieldStat
              label="Crédito por cobrar"
              value={fmtFieldUsd(sup.kpis.creditBalanceUsd)}
              sub={
                sup.kpis.creditOverdueCount > 0
                  ? `${fmtFieldUsd(sup.kpis.creditOverdueUsd)} vencido/excedido en ${sup.kpis.creditOverdueCount} cliente(s)`
                  : 'Sin saldos vencidos o excedidos'
              }
              tone={sup.kpis.creditOverdueCount > 0 ? 'bad' : 'default'}
              icon={CreditCard}
            />
          </div>

          {sup.kpis.geofenceAlerts > 0 && (
            <div className="flex items-start gap-2.5 rounded-lg border border-rose-400/35 bg-rose-400/[0.08] px-3.5 py-3 text-[11.5px] leading-relaxed text-rose-300">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" />
              <div>
                <strong>{fmtInt(sup.kpis.geofenceAlerts)} visita(s) con alerta de geocerca</strong> en el período (check-in o check-out fuera del radio configurado de {data?.settings.geofenceRadiusM ?? '—'} m). Revisa las evidencias y distancias en «Visitas recientes».
              </div>
            </div>
          )}

          {/* Cumplimiento por vendedor */}
          <Panel title="Cumplimiento y métricas por vendedor" eyebrow="Rutas planificadas vs. ejecutadas" icon={Users} noPadding>
            {sup.sellerRows.length === 0 ? (
              <EmptyState icon={Users} title="Sin vendedores en el rango" className="!py-8" />
            ) : (
              <div className="table-shell overflow-x-auto !border-0 !rounded-none">
                <table className="w-full min-w-[980px] text-left text-[12px]">
                  <thead>
                    <tr>
                      <th>Vendedor</th>
                      <th className="text-right">Rutas</th>
                      <th className="text-right">Planificadas</th>
                      <th className="text-right">Visitadas</th>
                      <th className="min-w-[140px]">Cumplimiento</th>
                      <th className="text-right">Visitas</th>
                      <th className="text-right">Efectivas</th>
                      <th className="text-right">Sin gestión</th>
                      <th className="text-right">Gestión prom.</th>
                      <th className="text-right">Traslado prom.</th>
                      <th className="text-right">Geocercas</th>
                      <th className="text-right">Cobrado (USD eq.)</th>
                      <th className="text-right">Sin visita 21+d</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sup.sellerRows.map((row) => (
                      <tr key={row.sellerId}>
                        <td>
                          <span className="block whitespace-nowrap font-medium text-mist-100">{row.sellerName}</span>
                          <span className="block whitespace-nowrap text-[10.5px] text-mist-500">
                            {fmtInt(row.clientsAssigned)} cliente(s) en cartera
                          </span>
                        </td>
                        <td className="nums text-right">{fmtInt(row.routes)}</td>
                        <td className="nums text-right">{fmtInt(row.plannedStops)}</td>
                        <td className="nums text-right">{fmtInt(row.visitedStops)}</td>
                        <td>
                          {row.compliancePct === null ? (
                            <span className="text-[11px] text-mist-500">Sin ruta planificada</span>
                          ) : (
                            <div className="space-y-1">
                              <div className="flex items-center justify-between gap-2">
                                <span className="nums text-[11.5px] font-semibold text-mist-100">{row.compliancePct}%</span>
                                <span className="text-[10px] text-mist-500">{row.compliancePct >= 80 ? 'Óptimo' : row.compliancePct >= 50 ? 'Parcial' : 'Bajo'}</span>
                              </div>
                              <MiniBar pct={row.compliancePct} tone={complianceTone(row.compliancePct)} />
                            </div>
                          )}
                        </td>
                        <td className="nums text-right">{fmtInt(row.visits)}</td>
                        <td className="nums text-right text-emerald-200">{fmtInt(row.effectiveVisits)}</td>
                        <td className="nums text-right text-amber-200">{fmtInt(row.sinGestionVisits)}</td>
                        <td className="nums text-right">{fmtFieldDuration(row.avgManagementSec)}</td>
                        <td className="nums text-right">{fmtFieldDuration(row.avgTravelSec)}</td>
                        <td className={cn('nums text-right', row.geofenceAlerts > 0 ? 'font-semibold text-rose-300' : 'text-mist-500')}>
                          {row.geofenceAlerts > 0 ? fmtInt(row.geofenceAlerts) : '—'}
                        </td>
                        <td className="nums text-right font-medium text-mist-100">{fmtFieldUsd(row.collectedEquivalentUsd)}</td>
                        <td className={cn('nums text-right', row.clientsUnvisited21 > 0 ? 'text-amber-200' : 'text-mist-500')}>
                          {fmtInt(row.clientsUnvisited21)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>

          {/* Mapa de calor + zonas */}
          <div className="grid gap-4 xl:grid-cols-[1.35fr_0.65fr]">
            <Panel
              title="Mapa de calor y cobertura"
              eyebrow="Clientes geolocalizados por antigüedad de visita"
              icon={MapPin}
            >
              <CoverageHeatmap points={sup.coverage} />
            </Panel>
            <Panel title="Cobertura por zona" eyebrow="Clientes atendidos en los últimos 21 días" icon={BarChart3} noPadding>
              {sup.zones.length === 0 ? (
                <EmptyState icon={MapPin} title="Sin zonas en la cartera" className="!py-8" />
              ) : (
                <ul className="divide-y divide-line/60">
                  {sup.zones.slice(0, 14).map((zone) => (
                    <li key={zone.zone} className="px-4 py-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-[12px] font-medium text-mist-100">{zone.zone}</span>
                        <span className="nums shrink-0 text-[11px] font-semibold text-mist-200">{zone.coveragePct}%</span>
                      </div>
                      <div className="mt-1.5">
                        <MiniBar pct={zone.coveragePct} tone={zone.coveragePct >= 70 ? 'good' : zone.coveragePct >= 40 ? 'warn' : 'bad'} />
                      </div>
                      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-[10.5px] text-mist-500">
                        <span>
                          {fmtInt(zone.visited21)}/{fmtInt(zone.total)} visitados · {fmtInt(zone.geolocated)} con GPS
                        </span>
                        {zone.critical > 0 && <span className="text-amber-200">{fmtInt(zone.critical)} sin visita 21+d</span>}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          </div>

          {/* Cumplimiento diario + crédito/inventario */}
          <div className="grid gap-4 xl:grid-cols-2">
            <Panel
              title="Cumplimiento diario por vendedor"
              eyebrow="Paradas visitadas vs. planificadas"
              icon={CalendarRange}
              noPadding
            >
              {sup.daily.length === 0 ? (
                <EmptyState icon={CalendarRange} title="Sin rutas planificadas" description="No hay rutas registradas en el rango seleccionado." className="!py-8" />
              ) : (
                <div className="max-h-[300px] overflow-y-auto">
                  <table className="w-full text-left text-[11.5px]">
                    <thead className="sticky top-0 bg-abyss-850/95 backdrop-blur">
                      <tr className="border-b border-line text-[10px] uppercase tracking-[0.08em] text-mist-500">
                        <th className="px-4 py-2 font-medium">Día</th>
                        <th className="px-2 py-2 font-medium">Vendedor</th>
                        <th className="px-2 py-2 text-right font-medium">Plan.</th>
                        <th className="px-2 py-2 text-right font-medium">Visitas</th>
                        <th className="px-4 py-2 font-medium">Cumplimiento</th>
                      </tr>
                    </thead>
                    <tbody>
                      {sup.daily.slice(0, 60).map((row) => (
                        <tr key={`${row.date}-${row.sellerId}`} className="border-b border-line/60 last:border-0">
                          <td className="whitespace-nowrap px-4 py-2 capitalize text-mist-200">{fmtDayLabel(row.date)}</td>
                          <td className="px-2 py-2 text-mist-300">{row.sellerName}</td>
                          <td className="nums px-2 py-2 text-right text-mist-400">{fmtInt(row.planned)}</td>
                          <td className="nums px-2 py-2 text-right text-mist-300">{fmtInt(row.visited)}</td>
                          <td className="px-4 py-2">
                            <div className="flex items-center gap-2">
                              <div className="w-16">
                                <MiniBar pct={row.pct} tone={complianceTone(row.pct)} />
                              </div>
                              <span className="nums w-10 text-[11px] font-medium text-mist-200">{row.pct}%</span>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Panel>

            <Panel title="Crédito e inventario" eyebrow="Visibilidad en tiempo real" icon={CreditCard} noPadding>
              <div className="space-y-3 p-4">
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <div className="rounded-md border border-line bg-abyss-900/50 px-2.5 py-2">
                    <div className="text-[10px] text-mist-500">Saldo cartera</div>
                    <div className="nums mt-0.5 text-[12.5px] font-semibold text-mist-100">{fmtFieldUsd(sup.kpis.creditBalanceUsd)}</div>
                  </div>
                  <div className="rounded-md border border-line bg-abyss-900/50 px-2.5 py-2">
                    <div className="text-[10px] text-mist-500">Cupo total</div>
                    <div className="nums mt-0.5 text-[12.5px] font-semibold text-mist-100">{fmtFieldUsd(sup.kpis.creditLimitUsd)}</div>
                  </div>
                  <div className={cn('rounded-md border px-2.5 py-2', sup.kpis.creditOverdueCount > 0 ? 'border-rose-400/35 bg-rose-400/[0.07]' : 'border-line bg-abyss-900/50')}>
                    <div className="text-[10px] text-mist-500">Vencido / excedido</div>
                    <div className={cn('nums mt-0.5 text-[12.5px] font-semibold', sup.kpis.creditOverdueCount > 0 ? 'text-rose-200' : 'text-mist-100')}>
                      {fmtFieldUsd(sup.kpis.creditOverdueUsd)}
                    </div>
                  </div>
                  <div className={cn('rounded-md border px-2.5 py-2', sup.inventory.lowStock.length > 0 ? 'border-amber-400/35 bg-amber-400/[0.07]' : 'border-line bg-abyss-900/50')}>
                    <div className="text-[10px] text-mist-500">Stock bajo</div>
                    <div className={cn('nums mt-0.5 text-[12.5px] font-semibold', sup.inventory.lowStock.length > 0 ? 'text-amber-200' : 'text-mist-100')}>
                      {fmtInt(sup.inventory.lowStock.length)} SKU
                    </div>
                  </div>
                </div>

                {sup.creditAccounts.length > 0 && (
                  <div className="overflow-hidden rounded-lg border border-line">
                    <div className="max-h-[170px] overflow-y-auto">
                      <table className="w-full text-left text-[11.5px]">
                        <thead className="sticky top-0 bg-abyss-850/95 backdrop-blur">
                          <tr className="border-b border-line text-[10px] uppercase tracking-[0.08em] text-mist-500">
                            <th className="px-3 py-1.5 font-medium">Cliente</th>
                            <th className="px-2 py-1.5 text-right font-medium">Cupo</th>
                            <th className="px-2 py-1.5 text-right font-medium">Saldo</th>
                            <th className="px-2 py-1.5 font-medium">Vence</th>
                            <th className="px-3 py-1.5 font-medium">Estado</th>
                          </tr>
                        </thead>
                        <tbody>
                          {sup.creditAccounts.map((account) => (
                            <tr key={account.cod_entidad} className="border-b border-line/60 last:border-0">
                              <td className="max-w-[180px] truncate px-3 py-1.5 text-mist-200" title={`${account.razon_social} · ${account.ownerName}`}>
                                {account.razon_social}
                                <span className="block truncate text-[10px] text-mist-500">{account.ownerName}</span>
                              </td>
                              <td className="nums px-2 py-1.5 text-right text-mist-400">{fmtFieldUsd(account.limitUsd)}</td>
                              <td className="nums px-2 py-1.5 text-right font-medium text-mist-100">{fmtFieldUsd(account.balanceUsd)}</td>
                              <td className="nums px-2 py-1.5 text-mist-400">{account.dueDate ?? '—'}</td>
                              <td className="px-3 py-1.5">
                                <span className={cn('rounded border px-1.5 py-0.5 text-[9.5px] font-semibold', creditMeta(account.status).tone)}>
                                  {creditMeta(account.status).label}
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                <div>
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 text-[11px] font-semibold text-mist-300">
                      <Package className="h-3.5 w-3.5 text-amber-300" /> Inventario en alerta
                    </span>
                    <span className="text-[10.5px] text-mist-500">
                      {fmtInt(sup.inventory.availableUnits)} und disponibles · {fmtFieldUsd(sup.inventory.stockValueUsd)} valorizado
                    </span>
                  </div>
                  {sup.inventory.lowStock.length === 0 ? (
                    <p className="text-[11px] text-mist-500">
                      Stock saludable en los {fmtInt(sup.inventory.totalSkus)} SKU monitoreados.
                    </p>
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      {sup.inventory.lowStock.map((item) => (
                        <span
                          key={item.sku}
                          className="inline-flex items-center gap-1.5 rounded-md border border-amber-400/35 bg-amber-400/10 px-2 py-1 text-[10.5px] text-amber-300"
                          title={`${item.name} · stock ${item.stock} · reservado ${item.reserved} · ${fmtFieldUsd(item.priceUsd)}`}
                        >
                          <AlertTriangle className="h-3 w-3" /> {item.sku} · {fmtInt(item.available)} disp.
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </Panel>
          </div>

          {/* Clientes sin visita + visitas recientes */}
          <div className="grid gap-4 xl:grid-cols-2">
            <Panel
              title="Clientes sin visita reciente"
              eyebrow={`${fmtInt(sup.kpis.clientsUnvisited21)} cliente(s) con 21+ días o sin visitas`}
              icon={Clock}
              noPadding
            >
              <div className="border-b border-line p-3">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-mist-500" />
                  <input
                    className="input !pl-8"
                    placeholder="Filtrar por cliente, zona o vendedor…"
                    value={unvisitedQuery}
                    onChange={(event) => setUnvisitedQuery(event.target.value)}
                    aria-label="Filtrar clientes sin visita"
                  />
                </div>
              </div>
              {filteredUnvisited.length === 0 ? (
                <EmptyState icon={CheckCircle2} title="Cobertura al día" description="No hay clientes sin visita en el filtro actual." className="!py-8" />
              ) : (
                <ul className="max-h-[330px] divide-y divide-line/60 overflow-y-auto">
                  {filteredUnvisited.slice(0, 50).map((client) => (
                    <li key={client.cod_entidad} className="flex items-start justify-between gap-2 px-4 py-2.5">
                      <div className="min-w-0">
                        <div className="truncate text-[12px] font-medium text-mist-100">{client.razon_social}</div>
                        <div className="mt-0.5 truncate text-[10.5px] text-mist-500">
                          {client.zone || 'Sin zona'} · {client.ownerName}
                        </div>
                      </div>
                      <div className="shrink-0 text-right">
                        <span
                          className={cn(
                            'block text-[11px] font-semibold',
                            client.daysSinceVisit === null || client.daysSinceVisit > 45
                              ? 'text-rose-300'
                              : client.daysSinceVisit > 30
                                ? 'text-orange-300'
                                : 'text-amber-200',
                          )}
                        >
                          {client.daysSinceVisit === null ? 'Sin visitas' : `Hace ${client.daysSinceVisit} días`}
                        </span>
                        <span className="mt-0.5 block text-[10px] text-mist-500">
                          {fmtInt(client.visitCount)} visita(s)
                          {client.lastVisitAt ? ` · ${fmtFieldDateTime(client.lastVisitAt)}` : ''}
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              {filteredUnvisited.length > 50 && (
                <div className="border-t border-line px-4 py-2 text-[10.5px] text-mist-500">
                  Mostrando 50 de {fmtInt(filteredUnvisited.length)} clientes sin visita reciente.
                </div>
              )}
            </Panel>

            <Panel
              title="Visitas recientes y evidencias"
              eyebrow="Últimas visitas del rango con check-in/check-out"
              icon={FileImage}
              noPadding
            >
              {sup.recentVisits.length === 0 ? (
                <EmptyState icon={MapPin} title="Sin visitas en el rango" description="Cuando el equipo sincronice visitas aparecerán aquí con su resultado y evidencia." className="!py-8" />
              ) : (
                <ul className="max-h-[390px] divide-y divide-line/60 overflow-y-auto">
                  {sup.recentVisits.slice(0, 60).map((visit) => {
                    const meta = outcomeMeta(visit.outcome);
                    return (
                      <li key={visit.id} className="px-4 py-3">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="truncate text-[12.5px] font-medium text-mist-100">{visit.clientName}</div>
                            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10.5px] text-mist-500">
                              <span>{visit.sellerName}</span>
                              <span>·</span>
                              <span>{fmtFieldDateTime(visit.checkin.at)}</span>
                              {visit.durationSec !== null && (
                                <>
                                  <span>·</span>
                                  <span className="inline-flex items-center gap-1">
                                    <Clock className="h-3 w-3" /> {fmtFieldDuration(visit.durationSec)}
                                  </span>
                                </>
                              )}
                              {visit.paymentId && (
                                <>
                                  <span>·</span>
                                  <span className="inline-flex items-center gap-1 text-emerald-300">
                                    <Wallet className="h-3 w-3" /> Con cobro
                                  </span>
                                </>
                              )}
                            </div>
                          </div>
                          <div className="flex shrink-0 flex-col items-end gap-1">
                            <span className={cn('inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-semibold', meta.tone)}>
                              <span className={cn('h-1.5 w-1.5 rounded-full', meta.dot)} /> {meta.label}
                            </span>
                            {visit.geofenceAlert && (
                              <span className="inline-flex items-center gap-1 rounded border border-rose-400/40 bg-rose-400/10 px-1.5 py-0.5 text-[9.5px] font-medium text-rose-200">
                                <ShieldAlert className="h-3 w-3" />
                                Fuera de geocerca{visit.checkin.distanceM != null ? ` · ${fmtInt(visit.checkin.distanceM)} m` : ''}
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="mt-1 text-[11px] text-mist-400">
                          {visit.reasonLabel}
                          {visit.notes ? ` · ${visit.notes.slice(0, 160)}` : ''}
                        </div>
                        {visit.nextStep && (
                          <div className="mt-0.5 text-[10.5px] text-mist-500">Próximo paso: {visit.nextStep.slice(0, 140)}</div>
                        )}
                        <VisitEvidence visit={visit} photoSrc={photoSrc} />
                        <VisitCommentBox visit={visit} engine={engine} />
                      </li>
                    );
                  })}
                </ul>
              )}
            </Panel>
          </div>

          {/* Configuración de geocerca */}
          <Panel title="Geocerca y configuración de campo" eyebrow="Aplica a nuevas visitas del equipo" icon={Settings2}>
            <div className="flex flex-wrap items-end gap-3">
              <div>
                <label className="label" htmlFor="sup-radius">
                  Radio de geocerca (metros)
                </label>
                <input
                  id="sup-radius"
                  className="input mt-1 w-40"
                  type="number"
                  min="20"
                  max="2000"
                  step="5"
                  value={radius}
                  onChange={(event) => setRadius(event.target.value)}
                />
              </div>
              <button type="button" className="btn btn-sm btn-primary" onClick={() => void handleSaveRadius()} disabled={savingRadius || !engine.online}>
                {savingRadius ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Settings2 className="h-3.5 w-3.5" />}
                Guardar radio
              </button>
              <p className="max-w-xl text-[11px] leading-relaxed text-mist-500">
                Entre 20 y 2000 m. Si el vendedor marca check-in o check-out fuera de este radio respecto al local, la visita se guarda con
                alerta de geocerca. La primera visita sin coordenadas registra la referencia del cliente.
              </p>
            </div>
            <div className="mt-3 grid gap-2 text-[11px] text-mist-500 sm:grid-cols-3">
              <div className="rounded-md border border-line bg-abyss-900/50 px-3 py-2">
                <span className="block text-[10px] uppercase tracking-[0.08em] text-mist-500">Cartera analizada</span>
                <span className="nums mt-0.5 block text-[12.5px] font-semibold text-mist-100">{fmtInt(sup.kpis.clientsTotal)} clientes</span>
              </div>
              <div className="rounded-md border border-line bg-abyss-900/50 px-3 py-2">
                <span className="block text-[10px] uppercase tracking-[0.08em] text-mist-500">Duración promedio</span>
                <span className="nums mt-0.5 block text-[12.5px] font-semibold text-mist-100">{fmtFieldDuration(sup.kpis.avgManagementSec)}</span>
              </div>
              <div className="rounded-md border border-line bg-abyss-900/50 px-3 py-2">
                <span className="block text-[10px] uppercase tracking-[0.08em] text-mist-500">Traslado promedio</span>
                <span className="nums mt-0.5 block text-[12.5px] font-semibold text-mist-100">{fmtFieldDuration(sup.kpis.avgTravelSec)}</span>
              </div>
            </div>
          </Panel>
        </>
      )}
    </div>
  );
}

