import { useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowUpRight,
  Building2,
  Crosshair,
  ExternalLink,
  MapPin,
  RefreshCw,
  Waypoints,
} from 'lucide-react';
import { api } from '../lib/api';
import { useAsync } from '../lib/hooks';
import { CHART } from '../lib/constants';
import { cn, fmtCompact, fmtInt, fmtShare } from '../lib/format';
import type { EntitySummary, GrafoResponse, Role } from '../lib/types';
import { NetworkGraph } from '../components/NetworkGraph';
import { EntitySearchInput } from '../components/EntitySearchInput';
import {
  Badge,
  EmptyState,
  ErrorBlock,
  LoadingBlock,
  MiniBar,
  Panel,
  RoleBadge,
  Segmented,
  StatCard,
} from '../components/ui';

export default function MapaRedPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();

  const cod = searchParams.get('cod') ?? '3464';
  const role: Role = searchParams.get('rol') === 'DESTINO' ? 'DESTINO' : 'ORIGEN';
  const limite = Math.min(100, Math.max(10, Number(searchParams.get('limite')) || 60));
  const meses = [6, 12, 24].includes(Number(searchParams.get('meses'))) ? Number(searchParams.get('meses')) : 12;

  const patch = (values: Record<string, string | null>) => {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        for (const [key, value] of Object.entries(values)) {
          if (value === null || value === '') next.delete(key);
          else next.set(key, value);
        }
        return next;
      },
      { replace: true },
    );
  };

  const graphState = useAsync<GrafoResponse>(
    () => api.market<GrafoResponse>('analytics/advanced/grafo', { cod_entidad: cod, rol: role, meses, limite }),
    [cod, role, meses, limite],
    { keepPrevious: true },
  );

  const lookupState = useAsync<{ items: EntitySummary[] }>(
    () => api.get<{ items: EntitySummary[] }>('/catalog/lookup', { codes: cod }),
    [cod],
  );
  const entity = lookupState.data?.items[0] ?? null;

  const items = useMemo(
    () => [...(graphState.data?.contrapartes ?? [])].sort((a, b) => b.unidades - a.unidades || b.envios - a.envios),
    [graphState.data],
  );
  const totalUnidades = items.reduce((acc, item) => acc + (item.unidades || 0), 0);
  const totalEnvios = items.reduce((acc, item) => acc + (item.envios || 0), 0);
  const topShare = totalUnidades > 0 && items[0] ? items[0].unidades / totalUnidades : 0;
  const maxUnits = Math.max(1, ...items.map((item) => item.unidades));

  return (
    <div className="animate-fade-up space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="label mb-1.5">Mercado · Grafo de relaciones</div>
          <h1 className="text-[24px] font-semibold tracking-[-0.01em] text-mist-50 lg:text-[27px]">Mapa de red comercial</h1>
          <p className="mt-1 max-w-2xl text-[12.5px] leading-relaxed text-mist-500">
            Visualiza cómo se conecta una entidad con sus contrapartes: quién le despacha o a quién abastece, con qué
            volumen y grado de concentración.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="btn btn-sm" onClick={graphState.reload} disabled={graphState.loading}>
            <RefreshCw className={cn('h-3.5 w-3.5', graphState.loading && 'animate-spin')} /> Recalcular
          </button>
          {cod && (
            <button type="button" className="btn btn-sm btn-primary" onClick={() => navigate(`/empresas/${encodeURIComponent(cod)}`)}>
              <Building2 className="h-3.5 w-3.5" /> Abrir ficha 360
            </button>
          )}
        </div>
      </div>

      <Panel bodyClassName="p-3.5">
        <div className="grid gap-2.5 lg:grid-cols-12 lg:items-center">
          <div className="lg:col-span-5">
            <EntitySearchInput
              placeholder="Buscar entidad central por nombre, RIF o código…"
              onSelect={(selected) => patch({ cod: selected.cod_entidad })}
              clearOnSelect
            />
          </div>
          <div className="flex flex-wrap items-center gap-2 lg:col-span-7 lg:justify-end">
            <Segmented
              value={role}
              onChange={(value) => patch({ rol: value === 'ORIGEN' ? null : value })}
              options={[
                { value: 'ORIGEN', label: 'Como proveedor (origen)' },
                { value: 'DESTINO', label: 'Como comprador (destino)' },
              ]}
            />
            <select className="input !w-auto !py-1.5 text-[12px]" value={meses} onChange={(e) => patch({ meses: e.target.value })} aria-label="Ventana de meses">
              <option value={6}>6 meses</option>
              <option value={12}>12 meses</option>
              <option value={24}>24 meses</option>
            </select>
            <select className="input !w-auto !py-1.5 text-[12px]" value={limite} onChange={(e) => patch({ limite: e.target.value })} aria-label="Número de contrapartes">
              <option value={25}>Top 25</option>
              <option value={60}>Top 60</option>
              <option value={100}>Top 100</option>
            </select>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-line pt-3">
          <span className="label">Nodo central</span>
          {entity ? (
            <>
              <span className="text-[13px] font-medium text-mist-50">{entity.razon_social}</span>
              <Badge className="border-line-strong bg-abyss-800 text-mist-300">#{entity.cod_entidad}</Badge>
              {entity.tipo && <Badge className="border-signal/30 bg-signal/[0.07] text-signal-bright">{entity.tipo}</Badge>}
              {(entity.estado || entity.ciudad) && (
                <span className="inline-flex items-center gap-1 text-[11px] text-mist-500">
                  <MapPin className="h-3 w-3" /> {entity.estado}
                  {entity.ciudad ? ` · ${entity.ciudad}` : ''}
                </span>
              )}
            </>
          ) : (
            <span className="font-mono text-[12px] text-mist-300">#{cod}</span>
          )}
          <RoleBadge role={role} />
          <span className="ml-auto font-mono text-[10px] uppercase tracking-[0.12em] text-mist-600">
            {meses} meses · top {limite} contrapartes
          </span>
        </div>
      </Panel>

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard label="Contrapartes observadas" value={graphState.data ? fmtInt(items.length) : '—'} sub={`en los últimos ${meses} meses`} icon={Waypoints} tone="signal" />
        <StatCard label="Unidades totales" value={graphState.data ? fmtCompact(totalUnidades) : '—'} sub="suma de contrapartes mostradas" icon={Crosshair} tone="violet" />
        <StatCard label="Envíos totales" value={graphState.data ? fmtInt(totalEnvios) : '—'} sub="envíos observados en el período" icon={Building2} tone="amber" />
        <StatCard label="Concentración top 1" value={graphState.data ? fmtShare(topShare) : '—'} sub={items[0] ? items[0].razon_social.slice(0, 38) + (items[0].razon_social.length > 38 ? '…' : '') : 'sin contrapartes'} icon={ExternalLink} tone={topShare > 0.5 ? 'neg' : 'default'} />
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
        <Panel
          eyebrow="Grafo interactivo"
          title="Relaciones de la entidad"
          icon={Waypoints}
          bodyClassName="p-3.5"
          actions={
            graphState.data ? (
              <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-mist-600">
                {graphState.data.contrapartes.length} nodos · {role === 'ORIGEN' ? 'flujo saliente' : 'flujo entrante'}
              </span>
            ) : undefined
          }
        >
          {graphState.loading && !graphState.data ? (
            <LoadingBlock label="Construyendo grafo de relaciones" className="h-[540px]" />
          ) : graphState.error && !graphState.data ? (
            <ErrorBlock message={graphState.error} onRetry={graphState.reload} className="m-3" />
          ) : items.length === 0 ? (
            <EmptyState
              icon={Waypoints}
              title="Sin relaciones observadas"
              description={`Esta entidad no registra relaciones comerciales como ${role === 'ORIGEN' ? 'proveedor (origen)' : 'comprador (destino)'} en los últimos ${meses} meses. Prueba con el otro rol, amplía la ventana o busca otra empresa.`}
              className="!py-20"
            />
          ) : (
            <>
              {graphState.loading && <div className="mb-2 text-center font-mono text-[10px] uppercase tracking-wider text-mist-500">Actualizando grafo…</div>}
              <NetworkGraph
                centro={cod}
                centroNombre={entity?.razon_social ?? `Entidad #${cod}`}
                role={role}
                counterparties={items}
                height={560}
                onSelect={(code) => navigate(`/empresas/${code}`)}
              />
            </>
          )}
        </Panel>

        <div className="flex max-h-[660px] flex-col overflow-hidden rounded-lg border border-line bg-abyss-850/60">
          <div className="flex items-center justify-between border-b border-line px-4 py-3.5">
            <div>
              <div className="label mb-0.5">Ranking del grafo</div>
              <div className="text-[13px] font-semibold text-mist-50">Contrapartes por volumen</div>
            </div>
            <span className="nums font-mono text-[10.5px] text-mist-500">{fmtInt(items.length)}</span>
          </div>
          {items.length === 0 ? (
            <EmptyState icon={Waypoints} title="Sin contrapartes" className="!py-10" />
          ) : (
            <div className="flex-1 space-y-0.5 overflow-y-auto p-2">
              {items.slice(0, 40).map((item, index) => (
                <button
                  key={`${item.cod_contraparte}-${index}`}
                  type="button"
                  onClick={() => navigate(`/empresas/${item.cod_contraparte}`)}
                  className="group block w-full rounded-lg px-2.5 py-2.5 text-left transition-colors hover:bg-abyss-750"
                >
                  <div className="flex items-start gap-2">
                    <span className="nums mt-0.5 w-5 shrink-0 font-mono text-[10px] text-mist-600">{String(index + 1).padStart(2, '0')}</span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-2">
                        <span className="line-clamp-2 text-[12px] font-medium leading-snug text-mist-100 group-hover:text-signal-bright">
                          {item.razon_social}
                        </span>
                        <ArrowUpRight className="mt-0.5 h-3 w-3 shrink-0 text-mist-600 group-hover:text-signal" />
                      </div>
                      <div className="mt-0.5 text-[10px] text-mist-500">
                        #{item.cod_contraparte} · {item.tipo} · {item.estado}
                      </div>
                      <div className="mt-1.5 flex items-center gap-2">
                        <MiniBar value={item.unidades} max={maxUnits} color={CHART.signal} height={3} />
                        <span className="nums w-20 shrink-0 text-right font-mono text-[10px] text-mist-400">
                          {fmtCompact(item.unidades)} u
                        </span>
                      </div>
                      <div className="mt-1 flex items-center justify-between font-mono text-[9.5px] text-mist-500">
                        <span>{fmtInt(item.envios)} envíos</span>
                        <span>{fmtShare(totalUnidades > 0 ? item.unidades / totalUnidades : 0)} del volumen</span>
                      </div>
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}
          <div className="border-t border-line px-4 py-2.5 text-[10.5px] leading-relaxed text-mist-500">
            La intensidad del enlace refleja los envíos entre las partes; el tamaño del nodo, las unidades. La ausencia de
            relación no implica que nunca existió.
          </div>
        </div>
      </div>
    </div>
  );
}
