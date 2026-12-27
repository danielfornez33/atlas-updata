import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowUpRight, Building2, CornerDownLeft, FileSearch, Search, type LucideIcon } from 'lucide-react';
import { PAGES } from '../lib/constants';
import { api } from '../lib/api';
import { useDebounced } from '../lib/hooks';
import { cn, fmtInt } from '../lib/format';
import type { CatalogSearchResult, EntitySummary } from '../lib/types';
import { Spinner } from './ui';
import { useAuth } from '../context/AuthContext';

interface PaletteItem {
  key: string;
  group: 'Páginas' | 'Empresas' | 'Acciones';
  title: string;
  subtitle: string;
  icon: LucideIcon;
  to: string;
}

function normalize(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

export function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const navigate = useNavigate();
  const { can, features } = useAuth();
  const canDirectory = can('directory.view');
  const canCompanies = can('companies.view');
  const canShipments = can('shipments.view');
  const [query, setQuery] = useState('');
  const [entities, setEntities] = useState<EntitySummary[]>([]);
  const [entityTotal, setEntityTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const debounced = useDebounced(query.trim(), 220);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setEntities([]);
    setActiveIndex(0);
    const timer = window.setTimeout(() => inputRef.current?.focus(), 30);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const handler = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [open, onClose]);

  useEffect(() => {
    if (!open || !canDirectory || debounced.length < 2) {
      setEntities([]);
      setEntityTotal(0);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    api
      .get<CatalogSearchResult>('/catalog/entities', { q: debounced, pageSize: 8, sort: 'relevance', rank: 'relevance' })
      .then((res) => {
        if (cancelled) return;
        setEntities(res.items);
        setEntityTotal(res.total);
        setLoading(false);
      })
      .catch(() => {
        if (cancelled) return;
        setEntities([]);
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, debounced, canDirectory]);

  const items = useMemo<PaletteItem[]>(() => {
    const q = normalize(query.trim());
    const tokens = q.split(/\s+/).filter(Boolean);
    const pageItems: PaletteItem[] = PAGES.filter((page) => {
      if (!can(page.permission)) return false;
      if (page.feature && !features[page.feature]) return false;
      if (!tokens.length) return true;
      const haystack = normalize(`${page.label} ${page.description} ${page.keywords}`);
      return tokens.every((token) => haystack.includes(token));
    }).map((page) => ({
      key: `page:${page.to}`,
      group: 'Páginas',
      title: page.label,
      subtitle: page.description,
      icon: page.icon,
      to: page.to,
    }));

    const entityItems: PaletteItem[] = (canDirectory && canCompanies ? entities : []).map((entity) => ({
      key: `entity:${entity.cod_entidad}`,
      group: 'Empresas',
      title: entity.razon_social,
      subtitle: `#${entity.cod_entidad} · ${entity.tipo ?? 'Sin tipo'} · ${entity.estado || 'Sin estado'}${entity.ciudad ? ` / ${entity.ciudad}` : ''}`,
      icon: Building2,
      to: `/empresas/${entity.cod_entidad}`,
    }));

    const rawQuery = query.trim();
    const actionItems: PaletteItem[] = [];
    if (rawQuery) {
      if (canDirectory) {
        actionItems.push({
          key: 'action:directory',
          group: 'Acciones',
          title: `Buscar «${rawQuery}» en el directorio`,
          subtitle: 'Filtra las 32.882 empresas del catálogo maestro',
          icon: FileSearch,
          to: `/empresas?q=${encodeURIComponent(rawQuery)}`,
        });
      }
      if (canShipments && /^\d{3,}$/.test(rawQuery)) {
        actionItems.push({
          key: 'action:guide',
          group: 'Acciones',
          title: `Abrir envío N.º ${rawQuery}`,
          subtitle: 'Ver trazabilidad completa del envío',
          icon: FileSearch,
          to: `/envios?nro=${rawQuery}`,
        });
      }
    }

    const limitPages = rawQuery ? 4 : 9;
    return [...pageItems.slice(0, limitPages), ...entityItems, ...actionItems];
  }, [query, entities, can, canDirectory, canCompanies, canShipments]);

  useEffect(() => {
    setActiveIndex(0);
  }, [items.length, debounced]);

  useEffect(() => {
    const node = listRef.current?.querySelector<HTMLElement>(`[data-index="${activeIndex}"]`);
    node?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex]);

  if (!open) return null;

  const go = (item: PaletteItem) => {
    navigate(item.to);
    onClose();
  };

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((idx) => (items.length ? (idx + 1) % items.length : 0));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((idx) => (items.length ? (idx - 1 + items.length) % items.length : 0));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const item = items[activeIndex];
      if (item) go(item);
    }
  };

  let lastGroup = '';
  let runningIndex = -1;

  return (
    <div
      className="fixed inset-0 z-[65] flex items-start justify-center dialog-overlay px-4 pt-[9vh] backdrop-blur-sm"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div role="dialog" aria-modal="true" aria-label="Búsqueda global" className="animate-modal-in panel w-full max-w-2xl overflow-hidden shadow-[var(--shadow-flyout)]">
        <div className="flex items-center gap-3 border-b border-line px-4 py-3.5">
          <Search className="h-4 w-4 shrink-0 text-signal" />
          <input
            ref={inputRef}
            className="w-full bg-transparent text-[14px] text-mist-50 outline-none placeholder:text-mist-600"
            placeholder="Buscar empresas, páginas o envíos…"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={handleKeyDown}
            aria-label="Buscar"
          />
          {loading && <Spinner className="shrink-0" />}
          <kbd className="hidden shrink-0 rounded border border-line-strong bg-abyss-900 px-1.5 py-0.5 font-mono text-[10px] text-mist-500 sm:block">
            ESC
          </kbd>
        </div>

        <div ref={listRef} className="max-h-[58vh] overflow-y-auto p-2">
          {items.length === 0 && (
            <div className="px-4 py-10 text-center text-[12.5px] text-mist-500">
              Sin resultados. Prueba con el nombre de una empresa, su RIF o un número de envío.
            </div>
          )}
          {items.map((item) => {
            runningIndex += 1;
            const index = runningIndex;
            const showGroup = item.group !== lastGroup;
            lastGroup = item.group;
            const Icon = item.icon;
            return (
              <div key={item.key}>
                {showGroup && (
                  <div className="label px-2.5 pb-1.5 pt-3 first:pt-1">
                    {item.group}
                    {item.group === 'Empresas' && entityTotal > 0 ? ` · ${fmtInt(entityTotal)} coincidencias` : ''}
                  </div>
                )}
                <button
                  type="button"
                  data-index={index}
                  onMouseEnter={() => setActiveIndex(index)}
                  onClick={() => go(item)}
                  className={cn(
                    'flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left transition-colors',
                    index === activeIndex ? 'bg-abyss-700' : 'hover:bg-abyss-750/70',
                  )}
                >
                  <span
                    className={cn(
                      'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border',
                      index === activeIndex
                        ? 'border-signal/40 bg-signal/10 text-signal'
                        : 'border-line bg-abyss-925 text-mist-400',
                    )}
                  >
                    <Icon className="h-4 w-4" strokeWidth={1.8} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-medium text-mist-50">{item.title}</span>
                    <span className="mt-0.5 block truncate text-[11.5px] text-mist-500">{item.subtitle}</span>
                  </span>
                  {index === activeIndex ? (
                    <CornerDownLeft className="h-3.5 w-3.5 shrink-0 text-mist-500" />
                  ) : (
                    <ArrowUpRight className="hidden h-3.5 w-3.5 shrink-0 text-mist-600 sm:block" />
                  )}
                </button>
              </div>
            );
          })}
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-line bg-abyss-925/50 px-4 py-2 text-[10.5px] text-mist-500">
          <span className="flex items-center gap-3">
            <span className="flex items-center gap-1">
              <kbd className="rounded border border-line-strong px-1 font-mono">↑</kbd>
              <kbd className="rounded border border-line-strong px-1 font-mono">↓</kbd> navegar
            </span>
            <span className="flex items-center gap-1">
              <kbd className="rounded border border-line-strong px-1 font-mono">↵</kbd> abrir
            </span>
          </span>
          <span className="font-mono uppercase tracking-[0.14em]">Updata · Command</span>
        </div>
      </div>
    </div>
  );
}
