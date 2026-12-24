import type { ReactNode } from 'react';
import { useApp } from '../context/AppContext';
import { fmtCompact, fmtDate, fmtInt, monthLabel, timeAgo } from '../lib/format';
import { Delta } from './ui';

export function TickerBar() {
  const { ticker, tickerError } = useApp();

  if (!ticker) {
    return (
      <div className="hidden h-9 shrink-0 items-center gap-3 overflow-hidden border-b border-line bg-abyss-925/80 px-4 backdrop-blur-md sm:flex">
        <span className="text-[11.5px] font-semibold text-signal">Mercado</span>
        <span className="text-[11.5px] text-mist-500">
          {tickerError ? `Sin datos de mercado: ${tickerError}` : 'Cargando indicadores de mercado…'}
        </span>
      </div>
    );
  }

  const { latest, prev, resumen, status } = ticker;
  const change = (curr?: number, before?: number) =>
    curr !== undefined && before !== undefined && before > 0 ? ((curr - before) / before) * 100 : null;

  const cells: Array<{ label: string; value: string; extra?: ReactNode; accent?: boolean }> = [
    {
      label: `Envíos · ${latest ? monthLabel(latest.month) : 'último mes'}`,
      value: latest ? fmtInt(latest.envios) : '—',
      extra: latest && prev ? <Delta value={change(latest.envios, prev.envios)} /> : undefined,
    },
    {
      label: 'Unidades despachadas',
      value: latest ? fmtCompact(latest.unidades) : '—',
      extra: latest && prev ? <Delta value={change(latest.unidades, prev.unidades)} /> : undefined,
    },
    {
      label: 'Entidades activas',
      value: latest ? `${fmtInt(latest.entidades_destino)} destino · ${fmtInt(latest.entidades_origen)} origen` : '—',
      extra: latest && prev ? <Delta value={change(latest.entidades_destino, prev.entidades_destino)} /> : undefined,
    },
    {
      label: 'Empresas registradas',
      value: fmtInt(resumen.entidades),
      extra: <span className="text-[11px] text-mist-500">{resumen.distribucion_tipos.length} tipos</span>,
    },
    {
      label: 'Envíos históricos',
      value: fmtCompact(resumen.envios),
      extra: <span className="text-[11px] text-mist-500">desde {fmtDate(resumen.fecha_min)}</span>,
    },
    {
      label: 'Cobertura analítica',
      value: `${status.coverage.meses} meses cargados`,
      extra: (
        <span className={status.historical_complete ? 'text-pos' : 'text-amber-soft'}>
          {status.historical_complete ? 'histórico completo' : 'histórico parcial'}
        </span>
      ),
      accent: true,
    },
    {
      label: 'Último registro',
      value: fmtDate(resumen.fecha_max, true),
      extra: <span className="text-[11px] text-mist-500">actualizado {timeAgo(ticker.generatedAt)}</span>,
    },
  ];

  const loop = [...cells, ...cells];

  return (
    <div className="relative hidden h-9 shrink-0 items-center overflow-hidden border-b border-line bg-abyss-925/80 backdrop-blur-md sm:flex">
      <div className="z-10 flex h-full shrink-0 items-center gap-2 border-r border-line bg-abyss-900/80 px-3.5">
        <span className="live-dot h-1.5 w-1.5 rounded-full bg-pos" />
        <span className="text-[11.5px] font-semibold text-mist-100">Ticker de mercado</span>
      </div>
      <div className="relative flex-1 overflow-hidden">
        <div className="ticker-track items-center">
          {loop.map((cell, index) => (
            <div key={index} className="flex h-9 items-center gap-2.5 border-r border-line/70 px-4">
              <span className="text-[11px] font-medium text-mist-500">{cell.label}</span>
              <span className={`nums text-[12px] font-semibold ${cell.accent ? 'text-amber-soft' : 'text-mist-100'}`}>
                {cell.value}
              </span>
              {cell.extra}
            </div>
          ))}
        </div>
        <div className="pointer-events-none absolute inset-y-0 left-0 w-8 bg-gradient-to-r from-abyss-925 to-transparent" />
        <div className="pointer-events-none absolute inset-y-0 right-0 w-8 bg-gradient-to-l from-abyss-925 to-transparent" />
      </div>
    </div>
  );
}
