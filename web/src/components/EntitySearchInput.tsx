import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowUpRight, Building2, Loader2, MapPin, Search } from 'lucide-react';
import { api } from '../lib/api';
import { useDebounced, useClickOutside } from '../lib/hooks';
import { useAuth } from '../context/AuthContext';
import { cn, fmtInt } from '../lib/format';
import type { CatalogSearchResult, EntitySummary } from '../lib/types';

export function EntitySearchInput({
  onSelect,
  placeholder = 'Buscar empresa por nombre, RIF o código…',
  className,
  inputClassName,
  autoFocus,
  initialQuery = '',
  clearOnSelect = true,
  excludeCodes = [],
}: {
  onSelect: (entity: EntitySummary) => void;
  placeholder?: string;
  className?: string;
  inputClassName?: string;
  autoFocus?: boolean;
  initialQuery?: string;
  clearOnSelect?: boolean;
  excludeCodes?: string[];
}) {
  const navigate = useNavigate();
  const { can } = useAuth();
  const canOpenDirectory = can('directory.view');
  const [query, setQuery] = useState(initialQuery);
  const [results, setResults] = useState<EntitySummary[]>([]);
  const [total, setTotal] = useState(0);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [active, setActive] = useState(0);
  const debounced = useDebounced(query.trim(), 120);
  const containerRef = useClickOutside<HTMLDivElement>(() => setOpen(false));
  const requestId = useRef(0);
  const excludeKey = excludeCodes.join(',');

  useEffect(() => {
    const q = debounced.trim();
    if (q.length < 2) {
      requestId.current += 1;
      setResults([]);
      setTotal(0);
      setLoading(false);
      return;
    }
    const id = ++requestId.current;
    setLoading(true);
    setActive(0);
    api
      .get<CatalogSearchResult>('/catalog/entities', { q, pageSize: 12, sort: 'relevance', rank: 'relevance' })
      .then((res) => {
        if (id !== requestId.current) return;
        const excluded = new Set(excludeKey ? excludeKey.split(',') : []);
        const filtered = res.items.filter((item) => !excluded.has(item.cod_entidad));
        setResults(filtered);
        setTotal(res.total);
        setActive(0);
        setOpen(true);
        setLoading(false);
      })
      .catch(() => {
        if (id !== requestId.current) return;
        setResults([]);
        setTotal(0);
        setLoading(false);
      });
  }, [debounced, excludeKey]);

  useEffect(() => {
    const node = containerRef.current?.querySelector<HTMLElement>(`[data-result-index="${active}"]`);
    node?.scrollIntoView({ block: 'nearest' });
  }, [active, containerRef]);

  const choose = (entity: EntitySummary) => {
    onSelect(entity);
    setOpen(false);
    if (clearOnSelect) {
      setQuery('');
      setResults([]);
      setTotal(0);
      setLoading(false);
      requestId.current += 1;
    }
  };

  const value = query.trim();
  const showDropdown = open && value.length >= 2;

  return (
    <div ref={containerRef} className={cn('relative', className)}>
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-mist-500" />
        <input
          className={cn('input !pl-9', loading && '!pr-9', inputClassName)}
          value={query}
          autoFocus={autoFocus}
          placeholder={placeholder}
          onChange={(event) => {
            const next = event.target.value;
            setQuery(next);
            setActive(0);
            const trimmed = next.trim();
            if (trimmed.length >= 2) {
              setOpen(true);
              setLoading(true);
              setResults([]);
              setTotal(0);
            } else {
              setOpen(false);
              setLoading(false);
              setResults([]);
              setTotal(0);
              requestId.current += 1;
            }
          }}
          onFocus={() => {
            if (query.trim().length >= 2) {
              setOpen(true);
              if (results.length === 0 && debounced.trim() === query.trim()) {
                // Permite reabrir la búsqueda si se cerró al hacer clic fuera
                setLoading(true);
                const q = query.trim();
                const id = ++requestId.current;
                api
                  .get<CatalogSearchResult>('/catalog/entities', { q, pageSize: 12, sort: 'relevance', rank: 'relevance' })
                  .then((res) => {
                    if (id !== requestId.current) return;
                    const excluded = new Set(excludeKey ? excludeKey.split(',') : []);
                    setResults(res.items.filter((item) => !excluded.has(item.cod_entidad)));
                    setTotal(res.total);
                    setLoading(false);
                  })
                  .catch(() => {
                    if (id !== requestId.current) return;
                    setLoading(false);
                  });
              }
            }
          }}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown' && results.length) {
              event.preventDefault();
              setOpen(true);
              setActive((idx) => Math.min(idx + 1, results.length - 1));
            } else if (event.key === 'ArrowUp' && results.length) {
              event.preventDefault();
              setActive((idx) => Math.max(idx - 1, 0));
            } else if (event.key === 'Enter') {
              const target = results[active];
              if (showDropdown && target) {
                event.preventDefault();
                choose(target);
              }
            } else if (event.key === 'Escape') {
              setOpen(false);
            }
          }}
        />
        {loading && <Loader2 className="absolute right-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 animate-spin text-signal" />}
      </div>

      {showDropdown && (
        <div className="absolute left-0 right-0 top-[calc(100%+6px)] z-40 max-h-[380px] overflow-y-auto rounded-lg border border-line-strong bg-abyss-850/98 p-1.5 shadow-[var(--shadow-flyout)] backdrop-blur-xl">
          {loading && results.length === 0 && (
            <div className="flex items-center gap-2 px-3 py-3 text-[12px] text-mist-500">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-signal" />
              Buscando «{value}»…
            </div>
          )}

          {!loading && results.length === 0 && (
            <div className="px-3 py-4 text-center text-[12px] text-mist-500">
              Sin coincidencias para «{value}».
              <div className="mt-1 text-[11px] text-mist-600">Prueba con otra palabra del nombre, el RIF o el código.</div>
            </div>
          )}

          {results.map((entity, index) => (
            <button
              key={entity.cod_entidad}
              type="button"
              data-result-index={index}
              onMouseEnter={() => setActive(index)}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => choose(entity)}
              className={cn(
                'flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors',
                index === active ? 'bg-abyss-700' : 'hover:bg-abyss-750',
              )}
            >
              <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-line bg-abyss-900">
                <Building2 className="h-3.5 w-3.5 text-signal" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[12.5px] font-medium text-mist-50">{entity.razon_social}</span>
                <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10.5px] text-mist-500">
                  <span className="font-mono text-mist-400">#{entity.cod_entidad}</span>
                  {entity.tipo && <span className="truncate">{entity.tipo}</span>}
                  {entity.estado && (
                    <span className="inline-flex items-center gap-0.5">
                      <MapPin className="h-2.5 w-2.5" /> {entity.estado}
                      {entity.ciudad ? ` · ${entity.ciudad}` : ''}
                    </span>
                  )}
                </span>
              </span>
            </button>
          ))}

          {!loading && canOpenDirectory && total > 0 && (
            <button
              type="button"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                setOpen(false);
                navigate(`/empresas?q=${encodeURIComponent(value)}`);
              }}
              className="mt-1 flex w-full items-center justify-between gap-2 rounded-lg border-t border-line px-2.5 py-2 text-left text-[11.5px] font-medium text-signal transition-colors hover:bg-abyss-750"
            >
              <span>
                {total > results.length
                  ? `Ver los ${fmtInt(total)} resultados en el directorio`
                  : 'Abrir búsqueda en el directorio'}
              </span>
              <ArrowUpRight className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      )}
    </div>
  );
}
