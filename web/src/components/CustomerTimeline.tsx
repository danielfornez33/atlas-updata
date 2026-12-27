import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  Banknote,
  Briefcase,
  CalendarClock,
  FileText,
  MapPin,
  ReceiptText,
  RefreshCw,
  ShoppingCart,
} from 'lucide-react';
import { api } from '../lib/api';
import { errorMessage, fmtShortDateTime } from '../lib/format';
import type { CustomerTimelineResponse, TimelineEvent } from '../lib/types';

const TYPE_META: Record<TimelineEvent['type'], { label: string; icon: typeof MapPin; tone: string }> = {
  deal: { label: 'Oportunidad', icon: Briefcase, tone: 'border-violet-400/35 bg-violet-400/10 text-violet-200' },
  activity: { label: 'Actividad', icon: CalendarClock, tone: 'border-sky-400/35 bg-sky-400/10 text-sky-200' },
  visit: { label: 'Visita', icon: MapPin, tone: 'border-signal/40 bg-signal/10 text-signal-bright' },
  payment: { label: 'Cobro campo', icon: Banknote, tone: 'border-emerald-400/35 bg-emerald-400/10 text-emerald-200' },
  quote: { label: 'Cotización', icon: FileText, tone: 'border-amber-400/35 bg-amber-400/10 text-amber-200' },
  order: { label: 'Pedido local', icon: ShoppingCart, tone: 'border-amber-400/35 bg-amber-400/10 text-amber-200' },
  erp_order: { label: 'Pedido ERP', icon: ShoppingCart, tone: 'border-line-strong bg-abyss-700 text-mist-300' },
  erp_invoice: { label: 'Factura ERP', icon: ReceiptText, tone: 'border-rose-400/35 bg-rose-400/10 text-rose-200' },
  erp_payment: { label: 'Cobro ERP', icon: Activity, tone: 'border-emerald-400/30 bg-emerald-400/[0.07] text-emerald-200' },
};

export function CustomerTimeline({ cod, compact = false }: { cod: string; compact?: boolean }) {
  const [data, setData] = useState<CustomerTimelineResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    api
      .get<CustomerTimelineResponse>('/crm/timeline', { cod })
      .then((res) => {
        if (!cancelled) setData(res);
      })
      .catch((err) => {
        if (!cancelled) setError(errorMessage(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [cod, reloadKey]);

  if (loading && !data) {
    return (
      <div className="flex items-center gap-2 text-[11.5px] text-mist-500">
        <RefreshCw className="h-3.5 w-3.5 animate-spin" /> Cargando historial…
      </div>
    );
  }
  if (error && !data) {
    return (
      <div className="flex items-center justify-between gap-2 rounded-lg border border-rose-400/30 bg-rose-400/10 px-3 py-2 text-[11.5px] text-rose-200">
        <span>{error}</span>
        <button type="button" className="btn btn-xs btn-ghost" onClick={() => setReloadKey((value) => value + 1)}>
          Reintentar
        </button>
      </div>
    );
  }
  const events = data?.events ?? [];
  return (
    <div className="space-y-2">
      {!compact && (
        <div className="flex items-center justify-between gap-2">
          <div className="text-[11px] text-mist-500">
            Historial unificado de CRM, campo y actividad comercial del cliente.
          </div>
          <button type="button" className="btn btn-xs btn-ghost" onClick={() => setReloadKey((value) => value + 1)}>
            <RefreshCw className="h-3 w-3" /> Actualizar
          </button>
        </div>
      )}
      {!events.length ? (
        <p className="rounded-lg border border-dashed border-line px-3 py-4 text-center text-[11.5px] text-mist-500">
          Aún no hay eventos para esta empresa.
        </p>
      ) : (
        <ol className="space-y-2">
          {events.slice(0, compact ? 12 : 80).map((event) => {
            const meta = TYPE_META[event.type] ?? TYPE_META.activity;
            const Icon = meta.icon;
            return (
              <li key={event.id} className="rounded-lg border border-line bg-abyss-900/45 px-3 py-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[9.5px] font-semibold ${meta.tone}`}>
                    <Icon className="h-2.5 w-2.5" /> {meta.label}
                  </span>
                  <span className="text-[10.5px] text-mist-500">{fmtShortDateTime(event.at)}</span>
                  {event.link && (
                    <Link to={event.link} className="ml-auto text-[10.5px] font-medium text-signal hover:underline">
                      Abrir
                    </Link>
                  )}
                </div>
                <div className="mt-1 text-[12px] font-medium text-mist-100">{event.title}</div>
                {event.detail && <div className="mt-0.5 text-[11px] leading-snug text-mist-400">{event.detail}</div>}
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
