import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CalendarDays,
  CheckCircle2,
  ListOrdered,
  Loader2,
  MapPin,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { api } from '../../lib/api';
import { useApp } from '../../context/AppContext';
import { cn, errorMessage, fmtInt } from '../../lib/format';
import { daysSinceIso, creditMeta, fmtFieldDate, zoneOfClient } from '../../lib/fieldUi';
import { haversineMeters, newLocalId, type FieldEngine } from '../../lib/fieldOffline';
import type { FieldClient, FieldRoute } from '../../lib/types';
import { ModalShell } from './FieldModals';

function normalizeText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function RoutePlannerModal({
  engine,
  onClose,
  initialDate,
}: {
  engine: FieldEngine;
  onClose: () => void;
  initialDate?: string;
}) {
  const { toast } = useApp();
  const data = engine.data;
  const [mode, setMode] = useState<'manual' | 'auto'>('auto');
  const [date, setDate] = useState(initialDate ?? data?.today ?? '');
  const [title, setTitle] = useState('');
  const [zone, setZone] = useState('');
  const [notes, setNotes] = useState('');
  const [search, setSearch] = useState('');
  const [zoneFilter, setZoneFilter] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [daysSince, setDaysSince] = useState('21');
  const [limit, setLimit] = useState('15');
  const [autoZone, setAutoZone] = useState('');
  const [ownerId, setOwnerId] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const clients = data?.clients ?? [];
  const zones = useMemo(() => {
    const set = new Set<string>();
    for (const client of clients) if (client.zone) set.add(client.zone);
    return [...set].sort((a, b) => a.localeCompare(b, 'es'));
  }, [clients]);

  const filteredClients = useMemo(() => {
    const query = normalizeText(search);
    return clients.filter((client) => {
      if (zoneFilter && client.zone !== zoneFilter) return false;
      if (!query) return true;
      return normalizeText(`${client.razon_social} ${client.rif ?? ''} ${client.cod_entidad} ${client.zone}`).includes(query);
    });
  }, [clients, search, zoneFilter]);

  const selectedClients = selectedIds
    .map((id) => clients.find((client) => client.cod_entidad === id))
    .filter((client): client is FieldClient => Boolean(client));

  if (!data) return null;

  const toggleClient = (cod: string) => {
    setSelectedIds((previous) =>
      previous.includes(cod) ? previous.filter((id) => id !== cod) : [...previous, cod],
    );
  };

  const moveSelected = (index: number, direction: -1 | 1) => {
    setSelectedIds((previous) => {
      const target = index + direction;
      if (target < 0 || target >= previous.length) return previous;
      const next = previous.slice();
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  };

  const buildOfflineRoutePayload = (pool: FieldClient[], routeMeta: { title: string; zone: string; notes: string }) => {
    const stops = pool.map((client) => ({
      id: newLocalId('stop'),
      cod_entidad: client.cod_entidad,
      name: client.razon_social,
      address: client.address || client.direccion || '',
      zone: client.zone,
      rif: client.rif ?? '',
      lat: client.geo?.lat ?? null,
      lng: client.geo?.lng ?? null,
      notes: client.lastVisitAt
        ? `Última visita: ${client.lastVisitAt.slice(0, 10)}${client.lastReasonLabel ? ` · ${client.lastReasonLabel}` : ''}`
        : 'Sin visitas registradas',
    }));
    return {
      id: newLocalId('route'),
      date,
      title: routeMeta.title,
      zone: routeMeta.zone,
      notes: routeMeta.notes,
      ownerId: data.owner.id,
      stops,
    };
  };

  const saveManual = async () => {
    setError(null);
    if (!date) {
      setError('Selecciona la fecha de la ruta.');
      return;
    }
    if (!selectedClients.length) {
      setError('Agrega al menos un cliente a la ruta.');
      return;
    }
    setSaving(true);
    try {
      const routeZone = zone.trim() || selectedClients.find((client) => client.zone)?.zone || '';
      const payload = buildOfflineRoutePayload(selectedClients, {
        title: title.trim() || `Rutero ${routeZone || 'general'} · ${date}`,
        zone: routeZone,
        notes: notes.trim(),
      });
      await engine.enqueue('route', payload);
      toast('Ruta guardada en el dispositivo. Se sincronizará automáticamente.', 'success');
      onClose();
      if (engine.online) void engine.syncNow();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const saveAuto = async () => {
    setError(null);
    if (!date) {
      setError('Selecciona la fecha de la ruta.');
      return;
    }
    const days = Math.min(180, Math.max(7, Math.trunc(Number(daysSince) || 21)));
    const max = Math.min(40, Math.max(1, Math.trunc(Number(limit) || 15)));
    setSaving(true);
    try {
      if (engine.online) {
        const response = await api.post<{ route: FieldRoute; count: number; daysSince: number }>(
          '/field/routes/auto',
          {
            date,
            daysSince: days,
            limit: max,
            zone: autoZone.trim(),
            ownerId: data.canSupervise && ownerId ? ownerId : undefined,
          },
        );
        toast(`Ruta automática creada con ${response.count} parada${response.count === 1 ? '' : 's'}.`, 'success');
        await engine.refresh();
        onClose();
        return;
      }
      // Sin conexión: misma lógica de prioridad comercial + cercanía GPS calculada en el dispositivo
      const targetZone = normalizeText(autoZone);
      const targetTs = Date.parse(`${date}T12:00:00Z`);
      const scored = data.clients
        .filter((client) => {
          if (client.lastVisitAt) {
            const daysAgo = daysSinceIso(client.lastVisitAt) ?? 0;
            if (daysAgo < days) return false;
          }
          if (targetZone) {
            const haystack = normalizeText(`${client.estado} ${client.ciudad} ${client.zone}`);
            if (!haystack.includes(targetZone)) return false;
          }
          return true;
        })
        .map((client) => {
          const daysOld = client.lastVisitAt
            ? Math.max(0, Math.round((targetTs - Date.parse(client.lastVisitAt)) / 86_400_000))
            : 180;
          const creditBoost =
            client.credit.status === 'vencido' || client.credit.status === 'excedido'
              ? 45
              : client.credit.status === 'por_vencer'
                ? 22
                : 0;
          const dealBoost = Math.min(30, client.openDeals * 10);
          const lastVisitBoost = client.lastOutcome === 'sin_gestion' ? 8 : 0;
          const priority = daysOld + creditBoost + dealBoost + lastVisitBoost;
          const reasons = [
            creditBoost >= 45
              ? `crédito ${client.credit.status}`
              : creditBoost > 0
                ? 'crédito por vencer'
                : '',
            client.openDeals > 0 ? `${client.openDeals} oportunidad(es) abierta(s)` : '',
            client.lastVisitAt ? `${daysOld} día(s) sin visita` : 'sin visitas registradas',
          ].filter(Boolean);
          return { client, priority, reasons };
        })
        .sort((a, b) => {
          if (b.priority !== a.priority) return b.priority - a.priority;
          const aTs = a.client.lastVisitAt ? Date.parse(a.client.lastVisitAt) : 0;
          const bTs = b.client.lastVisitAt ? Date.parse(b.client.lastVisitAt) : 0;
          if (aTs !== bTs) return aTs - bTs;
          return (
            (a.client.ciudad || '').localeCompare(b.client.ciudad || '', 'es') ||
            a.client.razon_social.localeCompare(b.client.razon_social, 'es')
          );
        })
        .slice(0, max);
      if (!scored.length) {
        setError('No hay clientes de la cartera que cumplan el criterio (sin visita reciente o fuera de zona).');
        setSaving(false);
        return;
      }
      const remaining = scored.slice();
      const ordered: typeof scored = [];
      let current = remaining.shift()!;
      ordered.push(current);
      while (remaining.length) {
        const currentGeo = current.client.geo;
        let bestIndex = 0;
        if (currentGeo) {
          let bestDistance = Number.POSITIVE_INFINITY;
          remaining.forEach((candidate, index) => {
            if (!candidate.client.geo) return;
            const distance = haversineMeters(
              currentGeo.lat,
              currentGeo.lng,
              candidate.client.geo.lat,
              candidate.client.geo.lng,
            );
            if (distance < bestDistance) {
              bestDistance = distance;
              bestIndex = index;
            }
          });
        }
        current = remaining.splice(bestIndex, 1)[0];
        ordered.push(current);
      }
      const pool = ordered.map((entry) => entry.client);
      const routeZone = autoZone.trim() || [pool[0].estado, pool[0].ciudad].filter(Boolean).join(' / ');
      const payload = buildOfflineRoutePayload(pool, {
        title: `Ruta auto · ${routeZone || 'cartera'} · ${date}`,
        zone: routeZone,
        notes: `Planificada sin conexión por prioridad comercial y cercanía GPS: clientes sin visita en ${days}+ días${autoZone.trim() ? ` · zona ${autoZone.trim()}` : ''}.`,
      });
      // Añade la razón de prioridad a las notas de cada parada.
      const payloadWithNotes = {
        ...payload,
        stops: payload.stops.map((stop, index) => {
          const entry = ordered[index];
          const reasons = entry?.reasons.length ? `Prioridad ${entry.priority}: ${entry.reasons.join(', ')}` : `Prioridad ${entry?.priority ?? ''}`;
          return { ...stop, notes: stop.notes ? `${reasons} · ${stop.notes}` : reasons };
        }),
      };
      await engine.enqueue('route', payloadWithNotes);
      toast(`Ruta guardada con ${pool.length} parada${pool.length === 1 ? '' : 's'}. Se sincronizará al recuperar señal.`, 'success');
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const footer =
    mode === 'manual' ? (
      <>
        <span className="mr-auto text-[11.5px] text-mist-500">
          {selectedClients.length} cliente{selectedClients.length === 1 ? '' : 's'} seleccionado{selectedClients.length === 1 ? '' : 's'}
        </span>
        <button type="button" className="btn btn-sm btn-ghost" onClick={onClose} disabled={saving}>
          Cancelar
        </button>
        <button type="button" className="btn btn-sm btn-primary" onClick={() => void saveManual()} disabled={saving || !selectedClients.length}>
          {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
          Guardar ruta
        </button>
      </>
    ) : (
      <>
        <button type="button" className="btn btn-sm btn-ghost" onClick={onClose} disabled={saving}>
          Cancelar
        </button>
        <button type="button" className="btn btn-sm btn-primary" onClick={() => void saveAuto()} disabled={saving}>
          {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
          Generar ruta automática
        </button>
      </>
    );

  return (
    <ModalShell
      title="Planificar rutero"
      subtitle={`Cartera de ${data.owner.name} · ${fmtInt(data.clients.length)} clientes disponibles`}
      onClose={onClose}
      icon={<MapPin className="h-4 w-4" />}
      maxWidth="max-w-3xl"
      footer={footer}
    >
      <div className="space-y-4 p-4">
        <div className="inline-flex rounded-lg border border-line bg-abyss-925/60 p-0.5" role="tablist" aria-label="Modo de planificación">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'auto'}
            onClick={() => setMode('auto')}
            className={cn(
              'btn btn-xs !border-0 !bg-transparent',
              mode === 'auto' ? '!bg-signal/15 !text-signal-bright' : 'text-mist-400',
            )}
          >
            <Sparkles className="h-3.5 w-3.5" /> Ruta automática
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'manual'}
            onClick={() => setMode('manual')}
            className={cn(
              'btn btn-xs !border-0 !bg-transparent',
              mode === 'manual' ? '!bg-signal/15 !text-signal-bright' : 'text-mist-400',
            )}
          >
            <ListOrdered className="h-3.5 w-3.5" /> Selección manual
          </button>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <div>
            <label className="label" htmlFor="planner-date">
              Fecha de la ruta
            </label>
            <input
              id="planner-date"
              type="date"
              className="input mt-1"
              value={date}
              onChange={(event) => setDate(event.target.value)}
            />
          </div>
          {mode === 'manual' ? (
            <>
              <div>
                <label className="label" htmlFor="planner-title">
                  Título (opcional)
                </label>
                <input
                  id="planner-title"
                  className="input mt-1"
                  placeholder="Ej. Ruta Valencia centro"
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                  maxLength={140}
                />
              </div>
              <div>
                <label className="label" htmlFor="planner-zone">
                  Zona (opcional)
                </label>
                <input
                  id="planner-zone"
                  className="input mt-1"
                  list="planner-zones"
                  placeholder="Estado / Ciudad"
                  value={zone}
                  onChange={(event) => setZone(event.target.value)}
                  maxLength={120}
                />
                <datalist id="planner-zones">
                  {zones.map((value) => (
                    <option key={value} value={value} />
                  ))}
                </datalist>
              </div>
            </>
          ) : (
            <>
              <div>
                <label className="label" htmlFor="planner-zone-auto">
                  Zona (opcional)
                </label>
                <input
                  id="planner-zone-auto"
                  className="input mt-1"
                  list="planner-zones-auto"
                  placeholder="Ej. Carabobo o Valencia"
                  value={autoZone}
                  onChange={(event) => setAutoZone(event.target.value)}
                  maxLength={120}
                />
                <datalist id="planner-zones-auto">
                  {zones.map((value) => (
                    <option key={value} value={value} />
                  ))}
                </datalist>
              </div>
              <DaysLimit
                daysSince={daysSince}
                setDaysSince={setDaysSince}
                limit={limit}
                setLimit={setLimit}
              />
            </>
          )}
        </div>

        {mode === 'auto' && (
          <div className="space-y-3">
            <div className="flex items-start gap-2 rounded-lg border border-signal/30 bg-signal/[0.06] px-3 py-2.5 text-[11.5px] leading-relaxed text-mist-300">
              <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-signal" />
              <span>
                Selecciona automáticamente los clientes con más tiempo sin visita (o sin visitas registradas), ordenados por
                antigüedad y zona. {engine.online ? 'El servidor calcula la ruta con la cartera actualizada.' : 'Sin conexión: la ruta se calcula en el dispositivo y se sincroniza al recuperar señal.'}
              </span>
            </div>
            {data.canSupervise && engine.online && data.sellers.length > 1 && (
              <div>
                <label className="label" htmlFor="planner-owner">
                  Planificar para vendedor
                </label>
                <select
                  id="planner-owner"
                  className="input mt-1 max-w-sm"
                  value={ownerId}
                  onChange={(event) => setOwnerId(event.target.value)}
                >
                  <option value="">Mi cartera ({data.owner.name})</option>
                  {data.sellers
                    .filter((seller) => seller.id !== data.owner.id)
                    .map((seller) => (
                      <option key={seller.id} value={seller.id}>
                        {seller.name}
                      </option>
                    ))}
                </select>
              </div>
            )}
            <div>
              <label className="label" htmlFor="planner-auto-notes">
                Notas de la ruta (opcional)
              </label>
              <input
                id="planner-auto-notes"
                className="input mt-1"
                placeholder="Instrucciones para el vendedor…"
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                maxLength={500}
              />
            </div>
            {notes.trim() === '' && (
              <p className="text-[10.5px] text-mist-500">La ruta automática usa un título y notas estándar si no escribes notas.</p>
            )}
          </div>
        )}

        {mode === 'manual' && (
          <div className="grid gap-3 lg:grid-cols-[1.15fr_0.85fr]">
            <div className="rounded-lg border border-line bg-abyss-900/40">
              <div className="space-y-2 border-b border-line p-3">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-mist-500" />
                  <input
                    className="input !pl-8"
                    placeholder="Buscar cliente por nombre, RIF, zona o código…"
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    aria-label="Buscar cliente"
                  />
                </div>
                <select
                  className="input"
                  value={zoneFilter}
                  onChange={(event) => setZoneFilter(event.target.value)}
                  aria-label="Filtrar por zona"
                >
                  <option value="">Todas las zonas</option>
                  {zones.map((value) => (
                    <option key={value} value={value}>
                      {value}
                    </option>
                  ))}
                </select>
              </div>
              <div className="max-h-[280px] divide-y divide-line/60 overflow-y-auto">
                {filteredClients.length === 0 ? (
                  <p className="px-3 py-6 text-center text-[12px] text-mist-500">Sin clientes que coincidan con el filtro.</p>
                ) : (
                  filteredClients.slice(0, 200).map((client) => {
                    const selected = selectedIds.includes(client.cod_entidad);
                    const days = daysSinceIso(client.lastVisitAt);
                    return (
                      <button
                        key={client.cod_entidad}
                        type="button"
                        onClick={() => toggleClient(client.cod_entidad)}
                        className={cn(
                          'flex w-full items-start gap-2.5 px-3 py-2.5 text-left transition-colors hover:bg-abyss-750/60',
                          selected && 'bg-signal/[0.08]',
                        )}
                        aria-pressed={selected}
                      >
                        <span
                          className={cn(
                            'mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border text-[10px] font-bold',
                            selected ? 'border-signal bg-signal !text-[#062004]' : 'border-line-strong bg-abyss-900 text-transparent',
                          )}
                        >
                          ✓
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[12.5px] font-medium text-mist-100">{client.razon_social}</span>
                          <span className="mt-0.5 block truncate text-[11px] text-mist-500">
                            {client.rif ? `${client.rif} · ` : ''}
                            {zoneOfClient(client)}
                          </span>
                        </span>
                        <span className="shrink-0 text-right">
                          <span
                            className={cn(
                              'block text-[10.5px] font-medium',
                              days === null || days > 21 ? 'text-rose-300' : days > 14 ? 'text-amber-200' : 'text-emerald-200',
                            )}
                          >
                            {days === null ? 'Sin visitas' : `Hace ${days} d`}
                          </span>
                          {client.credit.status === 'vencido' || client.credit.status === 'excedido' ? (
                            <span className="mt-0.5 inline-block rounded border border-rose-400/40 bg-rose-400/10 px-1 py-0.5 text-[9.5px] text-rose-200">
                              {creditMeta(client.credit.status).label}
                            </span>
                          ) : (
                            <span className="mt-0.5 block text-[10px] text-mist-500">{fmtFieldDate(client.lastVisitAt)}</span>
                          )}
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
            </div>

            <div className="flex min-h-[220px] flex-col rounded-lg border border-line bg-abyss-900/40">
              <div className="flex items-center justify-between border-b border-line px-3 py-2.5">
                <span className="flex items-center gap-1.5 text-[11.5px] font-semibold text-mist-200">
                  <ListOrdered className="h-3.5 w-3.5 text-signal" /> Orden de visitas ({selectedClients.length})
                </span>
                {selectedIds.length > 0 && (
                  <button type="button" className="btn btn-xs btn-ghost !px-1.5" onClick={() => setSelectedIds([])} title="Quitar todos">
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              {selectedClients.length === 0 ? (
                <p className="flex flex-1 items-center justify-center px-4 py-8 text-center text-[11.5px] leading-relaxed text-mist-500">
                  Selecciona clientes de la lista para armar la ruta en el orden de visita deseado.
                </p>
              ) : (
                <ol className="max-h-[280px] divide-y divide-line/60 overflow-y-auto p-1.5">
                  {selectedClients.map((client, index) => (
                    <li key={client.cod_entidad} className="flex items-center gap-2 rounded px-1.5 py-2">
                      <span className="nums flex h-5 w-5 shrink-0 items-center justify-center rounded bg-signal/15 text-[10.5px] font-semibold text-signal-bright">
                        {index + 1}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[11.5px] font-medium text-mist-100">{client.razon_social}</span>
                        <span className="block truncate text-[10px] text-mist-500">{zoneOfClient(client)}</span>
                      </span>
                      <button type="button" className="btn btn-xs btn-ghost !px-1" onClick={() => moveSelected(index, -1)} disabled={index === 0} aria-label="Subir parada">
                        <ArrowUp className="h-3 w-3" />
                      </button>
                      <button type="button" className="btn btn-xs btn-ghost !px-1" onClick={() => moveSelected(index, 1)} disabled={index === selectedClients.length - 1} aria-label="Bajar parada">
                        <ArrowDown className="h-3 w-3" />
                      </button>
                      <button type="button" className="btn btn-xs btn-ghost !px-1" onClick={() => toggleClient(client.cod_entidad)} aria-label="Quitar parada">
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </li>
                  ))}
                </ol>
              )}
            </div>
            <div className="lg:col-span-2">
              <label className="label" htmlFor="planner-manual-notes">
                Notas de la ruta (opcional)
              </label>
              <input
                id="planner-manual-notes"
                className="input mt-1"
                placeholder="Ej. Cobrar saldo vencido, llevar exhibición…"
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                maxLength={500}
              />
            </div>
          </div>
        )}

        {error && (
          <div className="flex items-start gap-2 rounded-lg border border-rose-400/35 bg-rose-400/10 px-3 py-2.5 text-[11.5px] leading-snug text-rose-200">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> {error}
          </div>
        )}
        <p className="flex items-center gap-1.5 text-[10.5px] text-mist-500">
          <CalendarDays className="h-3.5 w-3.5" /> Las rutas quedan disponibles sin conexión junto con la cartera descargada.
        </p>
      </div>
    </ModalShell>
  );
}

function DaysLimit({
  daysSince,
  setDaysSince,
  limit,
  setLimit,
}: {
  daysSince: string;
  setDaysSince: (value: string) => void;
  limit: string;
  setLimit: (value: string) => void;
}) {
  return (
    <>
      <div>
        <label className="label" htmlFor="planner-days">
          Sin visita hace (días)
        </label>
        <input
          id="planner-days"
          className="input mt-1"
          type="number"
          min="7"
          max="180"
          step="1"
          value={daysSince}
          onChange={(event) => setDaysSince(event.target.value)}
        />
      </div>
      <div>
        <label className="label" htmlFor="planner-limit">
          Máx. paradas
        </label>
        <input
          id="planner-limit"
          className="input mt-1"
          type="number"
          min="1"
          max="40"
          step="1"
          value={limit}
          onChange={(event) => setLimit(event.target.value)}
        />
      </div>
    </>
  );
}
