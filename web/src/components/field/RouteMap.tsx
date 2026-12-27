import { useMemo } from 'react';
import { MapPin, Navigation, Route as RouteIcon } from 'lucide-react';
import { haversineMeters } from '../../lib/fieldOffline';
import type { FieldClient, FieldRoute } from '../../lib/types';
import { cn } from '../../lib/format';

function fmtKm(meters: number): string {
  return meters < 1000 ? `${Math.round(meters)} m` : `${(meters / 1000).toFixed(1)} km`;
}

function fmtMins(minutes: number): string {
  if (minutes < 60) return `${Math.round(minutes)} min`;
  return `${Math.floor(minutes / 60)} h ${Math.round(minutes % 60)} min`;
}

export function RouteMap({ route, clients }: { route: FieldRoute; clients: FieldClient[] }) {
  const stops = useMemo(() => route.stops.slice().sort((a, b) => a.order - b.order), [route.stops]);
  const geoStops = stops.filter((stop) => stop.lat !== null && stop.lng !== null);
  const metrics = useMemo(() => {
    let totalMeters = 0;
    let cumulativeMinutes = 0;
    const rows = stops.map((stop, index) => {
      const previous = index > 0 ? stops[index - 1] : null;
      let segmentMeters: number | null = null;
      if (
        previous &&
        previous.lat !== null &&
        previous.lng !== null &&
        stop.lat !== null &&
        stop.lng !== null
      ) {
        segmentMeters = haversineMeters(previous.lat, previous.lng, stop.lat, stop.lng);
        totalMeters += segmentMeters;
        cumulativeMinutes += segmentMeters / 1000 / 24 * 60 + 12;
      } else if (index === 0) {
        cumulativeMinutes += 12;
      }
      return { stop, segmentMeters, cumulativeMinutes, etaMinutes: Math.round(cumulativeMinutes) };
    });
    return { rows, totalMeters, totalMinutes: Math.round(cumulativeMinutes) };
  }, [stops]);

  const nearby = useMemo(() => {
    const inRoute = new Set(stops.map((stop) => stop.cod_entidad).filter(Boolean));
    const candidates = clients
      .filter((client) => !inRoute.has(client.cod_entidad) && client.geo)
      .map((client) => {
        let min = Number.POSITIVE_INFINITY;
        for (const stop of geoStops) {
          const distance = haversineMeters(client.geo!.lat, client.geo!.lng, stop.lat as number, stop.lng as number);
          if (distance < min) min = distance;
        }
        return { client, distance: min };
      })
      .filter((entry) => Number.isFinite(entry.distance) && entry.distance <= 2500)
      .sort((a, b) => a.distance - b.distance)
      .slice(0, 5);
    return candidates;
  }, [clients, geoStops, stops]);

  const bounds = useMemo(() => {
    if (!geoStops.length) return null;
    const lats = geoStops.map((stop) => stop.lat as number);
    const lngs = geoStops.map((stop) => stop.lng as number);
    const minLat = Math.min(...lats);
    const maxLat = Math.max(...lats);
    const minLng = Math.min(...lngs);
    const maxLng = Math.max(...lngs);
    return {
      minLat,
      maxLat,
      minLng,
      maxLng,
      latSpan: Math.max(0.01, maxLat - minLat),
      lngSpan: Math.max(0.01, maxLng - minLng),
    };
  }, [geoStops]);

  const width = 620;
  const height = 260;
  const pad = 32;
  const coordsFor = (lat: number, lng: number) => {
    if (!bounds) return { x: width / 2, y: height / 2 };
    return {
      x: pad + ((lng - bounds.minLng) / bounds.lngSpan) * (width - pad * 2),
      y: height - pad - ((lat - bounds.minLat) / bounds.latSpan) * (height - pad * 2),
    };
  };
  const points = geoStops.map((stop) => ({ stop, ...coordsFor(stop.lat as number, stop.lng as number) }));

  return (
    <div className="space-y-3 rounded-xl border border-line bg-abyss-850/60 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-[12px] font-semibold text-mist-100">
          <RouteIcon className="h-4 w-4 text-signal" /> Mapa y tiempos estimados de la ruta
        </div>
        <div className="flex flex-wrap items-center gap-2 text-[10.5px] text-mist-400">
          <span className="rounded border border-line bg-abyss-900 px-2 py-0.5">≈ {fmtKm(metrics.totalMeters)} en ruta</span>
          <span className="rounded border border-line bg-abyss-900 px-2 py-0.5">≈ {fmtMins(metrics.totalMinutes)} con visitas</span>
          <span className="rounded border border-line bg-abyss-900 px-2 py-0.5">
            {geoStops.length}/{stops.length} con GPS
          </span>
        </div>
      </div>

      {points.length ? (
        <svg viewBox={`0 0 ${width} ${height}`} className="h-auto w-full rounded-lg border border-line bg-abyss-950/70" role="img" aria-label="Mapa de paradas de la ruta">
          <defs>
            <pattern id="route-grid" width="32" height="32" patternUnits="userSpaceOnUse">
              <path d="M 32 0 L 0 0 0 32" fill="none" stroke="rgba(148,163,184,0.08)" strokeWidth="1" />
            </pattern>
          </defs>
          <rect width={width} height={height} fill="url(#route-grid)" />
          {points.length > 1 && (
            <polyline
              points={points.map((point) => `${point.x},${point.y}`).join(' ')}
              fill="none"
              stroke="var(--accent, #7dff62)"
              strokeWidth="2"
              strokeDasharray="6 4"
              opacity="0.7"
            />
          )}
          {points.map((point, index) => (
            <g key={point.stop.id}>
              <circle
                cx={point.x}
                cy={point.y}
                r="11"
                fill={point.stop.status === 'visitado' ? '#34d399' : '#0b0f14'}
                stroke={point.stop.status === 'visitado' ? '#6ee7b7' : 'var(--accent, #7dff62)'}
                strokeWidth="2"
              />
              <text x={point.x} y={point.y + 4} textAnchor="middle" fontSize="10" fontWeight="700" fill={point.stop.status === 'visitado' ? '#052e1c' : '#e5edf7'}>
                {index + 1}
              </text>
              <text x={point.x + 14} y={point.y - 6} fontSize="9.5" fill="#cbd5e1">
                {point.stop.name.slice(0, 22)}
              </text>
              <text x={point.x + 14} y={point.y + 6} fontSize="8.5" fill="#94a3b8">
                {metrics.rows[index]?.etaMinutes ?? 0} min
              </text>
            </g>
          ))}
        </svg>
      ) : (
        <p className="rounded-lg border border-dashed border-line px-3 py-4 text-center text-[11.5px] text-mist-500">
          Ninguna parada tiene coordenadas GPS todavía. El check-in de la primera visita fijará la ubicación.
        </p>
      )}

      <div className="grid gap-3 lg:grid-cols-2">
        <div>
          <div className="label mb-1.5 flex items-center gap-1.5">
            <Navigation className="h-3.5 w-3.5 text-signal" /> Orden estimado de visita
          </div>
          <ol className="space-y-1">
            {metrics.rows.slice(0, 8).map((row, index) => (
              <li key={row.stop.id} className="flex items-center justify-between gap-2 rounded-md border border-line/70 bg-abyss-900/40 px-2.5 py-1.5 text-[11.5px]">
                <span className="flex min-w-0 items-center gap-2">
                  <span
                    className={cn(
                      'nums flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-[10px] font-semibold',
                      row.stop.status === 'visitado'
                        ? 'border-emerald-400/40 bg-emerald-400/15 text-emerald-200'
                        : 'border-line-strong bg-abyss-900 text-mist-300',
                    )}
                  >
                    {index + 1}
                  </span>
                  <span className="truncate text-mist-200">{row.stop.name}</span>
                </span>
                <span className="nums shrink-0 text-[10.5px] text-mist-500">
                  {row.segmentMeters !== null ? `${fmtKm(row.segmentMeters)} · ` : ''}
                  ETA {row.etaMinutes} min
                </span>
              </li>
            ))}
          </ol>
        </div>
        <div>
          <div className="label mb-1.5 flex items-center gap-1.5">
            <MapPin className="h-3.5 w-3.5 text-amber" /> Clientes cerca de la ruta
          </div>
          {nearby.length ? (
            <ul className="space-y-1">
              {nearby.map((entry) => (
                <li key={entry.client.cod_entidad} className="flex items-center justify-between gap-2 rounded-md border border-line/70 bg-abyss-900/40 px-2.5 py-1.5 text-[11.5px]">
                  <span className="min-w-0">
                    <span className="block truncate text-mist-200">{entry.client.razon_social}</span>
                    <span className="block truncate text-[10px] text-mist-500">{entry.client.zone || entry.client.ciudad}</span>
                  </span>
                  <span className="nums shrink-0 text-[10.5px] text-amber-200">a {fmtKm(entry.distance)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="rounded-lg border border-dashed border-line px-3 py-3 text-[11px] text-mist-500">
              Sin clientes geolocalizados adicionales dentro de 2,5 km de la ruta.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
