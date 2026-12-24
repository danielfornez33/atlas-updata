import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, GitCompareArrows, Trash2, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { api } from '../lib/api';
import type { EntitySummary } from '../lib/types';

export function CompareTray() {
  const { compare, removeCompare, clearCompare } = useApp();
  const navigate = useNavigate();
  const [names, setNames] = useState<Record<string, EntitySummary>>({});
  const key = compare.join(',');

  useEffect(() => {
    if (!compare.length) return;
    let cancelled = false;
    api
      .get<{ items: EntitySummary[] }>('/catalog/lookup', { codes: compare })
      .then((res) => {
        if (cancelled) return;
        setNames((prev) => {
          const next = { ...prev };
          for (const item of res.items) next[item.cod_entidad] = item;
          return next;
        });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  if (!compare.length) return null;

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-30 flex justify-center px-3 lg:bottom-4 lg:z-40 lg:px-4">
      <div className="pointer-events-auto flex max-h-[38dvh] max-w-full flex-wrap items-center gap-2 overflow-y-auto rounded-lg border border-line-strong bg-abyss-850/95 p-2 pl-3 shadow-[var(--shadow-flyout)] backdrop-blur">
        <div className="mr-1 flex items-center gap-2">
          <GitCompareArrows className="h-4 w-4 text-signal" />
          <span className="label label-bright">Comparar</span>
          <span className="nums font-mono text-[11px] text-mist-500">{compare.length}/4</span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {compare.map((code) => (
            <span
              key={code}
              className="inline-flex max-w-[220px] items-center gap-1.5 rounded-lg border border-line bg-abyss-900 py-1 pl-2 pr-1 text-[11.5px] text-mist-200"
            >
              <span className="truncate">{names[code]?.razon_social || `#${code}`}</span>
              <button
                type="button"
                className="rounded p-0.5 text-mist-500 hover:bg-abyss-700 hover:text-mist-100"
                onClick={() => removeCompare(code)}
                aria-label={`Quitar ${code} del comparador`}
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>
        <button type="button" className="btn btn-xs btn-ghost" onClick={clearCompare} title="Limpiar comparador">
          <Trash2 className="h-3.5 w-3.5" />
        </button>
        <button type="button" className="btn btn-sm btn-primary" onClick={() => navigate('/comparador')}>
          Comparar <ArrowRight className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
