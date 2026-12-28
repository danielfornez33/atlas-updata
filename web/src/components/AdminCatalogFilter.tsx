import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  EyeOff,
  Filter,
  ListFilter,
  Loader2,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  ShieldOff,
  Tag,
} from 'lucide-react';
import { api } from '../lib/api';
import { cn, errorMessage, fmtInt } from '../lib/format';
import type { CatalogFilterResponse, CatalogMasterFilterConfig } from '../lib/types';
import { ErrorBlock, LoadingBlock, Panel, StatCard } from './ui';

function linesFromList(values: string[]): string {
  return values.join('\n');
}

function listFromText(value: string): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const part of value.split(/[\n,;]+/)) {
    const clean = part.replace(/\s+/g, ' ').trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(clean);
  }
  return result;
}

export function AdminCatalogFilter({
  toast,
}: {
  toast: (message: string, kind?: 'success' | 'error' | 'info' | 'warning') => void;
}) {
  const [data, setData] = useState<CatalogFilterResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [enabled, setEnabled] = useState(true);
  const [selectedTypes, setSelectedTypes] = useState<Set<string>>(new Set());
  const [keywordsText, setKeywordsText] = useState('');
  const [codesText, setCodesText] = useState('');
  const [typeSearch, setTypeSearch] = useState('');
  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const applyConfigToDraft = (config: CatalogMasterFilterConfig) => {
    setEnabled(config.enabled);
    setSelectedTypes(new Set(config.excludedTypes));
    setKeywordsText(linesFromList(config.excludeKeywords));
    setCodesText(linesFromList(config.excludedCodes));
  };

  const load = async () => {
    setLoading(true);
    try {
      const response = await api.get<CatalogFilterResponse>('/admin/catalog-filter');
      setData(response);
      applyConfigToDraft(response.config);
      setError(null);
      setSaveError(null);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const typeOptions = data?.stats.typeOptions ?? [];
  const filteredTypes = useMemo(() => {
    const q = typeSearch
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .trim();
    if (!q) return typeOptions;
    return typeOptions.filter((option) =>
      option.value
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .includes(q),
    );
  }, [typeOptions, typeSearch]);

  const toggleType = (value: string) => {
    setSelectedTypes((prev) => {
      const next = new Set(prev);
      if (next.has(value)) next.delete(value);
      else next.add(value);
      return next;
    });
  };

  const applySuggestedLocally = () => {
    if (!data) return;
    applyConfigToDraft({ ...data.defaults, enabled: true });
  };

  const clearLists = () => {
    setSelectedTypes(new Set());
    setKeywordsText('');
    setCodesText('');
  };

  const save = async () => {
    setSaveError(null);
    setSaving(true);
    try {
      const response = await api.patch<CatalogFilterResponse>('/admin/catalog-filter', {
        enabled,
        excludedTypes: [...selectedTypes],
        excludeKeywords: listFromText(keywordsText),
        excludedCodes: listFromText(codesText),
      });
      setData(response);
      applyConfigToDraft(response.config);
      toast(
        `Filtro maestro guardado: ${fmtInt(response.stats.hiddenEntities)} entidad(es) oculta(s) de ${fmtInt(response.stats.totalEntities)}.`,
        'success',
      );
    } catch (err) {
      setSaveError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const resetSuggested = async () => {
    if (!window.confirm('¿Restablecer el filtro maestro a los valores sugeridos? Se ocultarán los tipos gubernamentales y las entidades con JIPANA/CONSALUD.')) return;
    setResetting(true);
    setSaveError(null);
    try {
      const response = await api.patch<CatalogFilterResponse>('/admin/catalog-filter', { reset: true });
      setData(response);
      applyConfigToDraft(response.config);
      toast('Filtro maestro restablecido a los valores sugeridos.', 'success');
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setResetting(false);
    }
  };

  if (loading && !data) return <LoadingBlock label="Cargando filtro maestro del catálogo" />;
  if (error && !data) return <ErrorBlock message={error} onRetry={() => void load()} />;
  if (!data) return null;

  const stats = data.stats;
  const hiddenSample = stats.hiddenSample.length ? stats.hiddenSample : [];

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard label="Entidades del catálogo" value={fmtInt(stats.totalEntities)} sub="fuente completa del proveedor" icon={Tag} tone="default" />
        <StatCard label="Entidades visibles" value={fmtInt(stats.visibleEntities)} sub="para todas las organizaciones" icon={CheckCircle2} tone="signal" />
        <StatCard label="Entidades ocultas" value={fmtInt(stats.hiddenEntities)} sub={enabled ? 'filtro maestro activo' : 'filtro maestro desactivado'} icon={EyeOff} tone={stats.hiddenEntities > 0 ? 'amber' : 'default'} />
        <StatCard label="Tipos excluidos" value={fmtInt(selectedTypes.size)} sub={`${fmtInt(listFromText(keywordsText).length)} palabra(s) · ${fmtInt(listFromText(codesText).length)} código(s)`} icon={ShieldOff} tone="violet" />
      </div>

      <Panel
        eyebrow="Administración global · Catálogo y directorio"
        title="Filtro maestro de entidades"
        icon={Filter}
        actions={
          <div className="flex flex-wrap items-center gap-1.5">
            <button type="button" className="btn btn-xs btn-ghost" onClick={() => void load()} disabled={loading}>
              <RefreshCw className={cn('h-3 w-3', loading && 'animate-spin')} /> Actualizar
            </button>
            <button type="button" className="btn btn-xs btn-ghost" onClick={applySuggestedLocally} disabled={saving || resetting}>
              <RotateCcw className="h-3 w-3" /> Aplicar sugeridos
            </button>
            <button type="button" className="btn btn-xs btn-ghost" onClick={resetSuggested} disabled={saving || resetting}>
              {resetting ? <Loader2 className="h-3 w-3 animate-spin" /> : <RotateCcw className="h-3 w-3" />} Restablecer servidor
            </button>
            <button type="button" className="btn btn-sm btn-primary" onClick={() => void save()} disabled={saving || resetting}>
              {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
              Guardar filtro
            </button>
          </div>
        }
        bodyClassName="space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-abyss-925/50 px-3.5 py-3">
          <div className="min-w-0">
            <div className="text-[12.5px] font-semibold text-mist-100">Activar filtro maestro</div>
            <div className="mt-0.5 max-w-3xl text-[11px] leading-relaxed text-mist-500">
              Cuando está activo, las entidades excluidas se ocultan para todos los usuarios y organizaciones en el Directorio,
              búsquedas, facetas, resumen de mercado, detección de ubicaciones, fichas y respuestas del asistente. No se modifica
              el catálogo original del proveedor ni el ERP de las organizaciones.
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={enabled}
            onClick={() => setEnabled((prev) => !prev)}
            className={cn(
              'relative h-6 w-11 shrink-0 rounded-full border transition-colors',
              enabled ? 'border-signal/50 bg-signal/30' : 'border-line-strong bg-abyss-900',
            )}
            title={enabled ? 'Desactivar filtro maestro' : 'Activar filtro maestro'}
          >
            <span
              className={cn(
                'absolute top-0.5 h-4 w-4 rounded-full transition-transform',
                enabled ? 'translate-x-[21px] bg-signal' : 'translate-x-0.5 bg-mist-500',
              )}
            />
          </button>
        </div>

        <div className="grid gap-4 xl:grid-cols-2">
          <div className="rounded-lg border border-line bg-abyss-925/35 p-3.5">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="flex items-center gap-1.5 text-[12.5px] font-semibold text-mist-100">
                  <ListFilter className="h-3.5 w-3.5 text-signal" /> Tipos de entidad excluidos
                </div>
                <div className="mt-0.5 text-[10.5px] text-mist-500">
                  Oculta todos los registros cuyo tipo coincida exactamente (sin distinguir mayúsculas ni acentos).
                </div>
              </div>
              <button type="button" className="btn btn-xs btn-ghost" onClick={() => setSelectedTypes(new Set())}>
                Limpiar tipos
              </button>
            </div>
            <div className="relative mb-2">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-mist-500" />
              <input
                className="input !pl-8 text-[11.5px]"
                placeholder="Buscar tipo de entidad…"
                value={typeSearch}
                onChange={(event) => setTypeSearch(event.target.value)}
              />
            </div>
            <div className="max-h-[330px] space-y-1 overflow-y-auto rounded-md border border-line bg-abyss-900/40 p-1.5">
              {filteredTypes.map((option) => {
                const active = selectedTypes.has(option.value);
                return (
                  <label
                    key={option.value}
                    className={cn(
                      'flex cursor-pointer items-center justify-between gap-2 rounded-md border px-2.5 py-1.5 text-[11.5px] transition-colors',
                      active ? 'border-amber-400/35 bg-amber-400/10 text-amber-100' : 'border-transparent text-mist-300 hover:border-line hover:bg-abyss-800/60',
                    )}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <input
                        type="checkbox"
                        className="h-3.5 w-3.5 shrink-0 accent-[var(--accent)]"
                        checked={active}
                        onChange={() => toggleType(option.value)}
                      />
                      <span className="truncate">{option.value}</span>
                    </span>
                    <span className="nums shrink-0 font-mono text-[10px] text-mist-500">{fmtInt(option.count)}</span>
                  </label>
                );
              })}
              {!filteredTypes.length && (
                <div className="px-2 py-3 text-center text-[11px] text-mist-500">Sin tipos que coincidan con la búsqueda.</div>
              )}
            </div>
          </div>

          <div className="space-y-3">
            <div className="rounded-lg border border-line bg-abyss-925/35 p-3.5">
              <div className="mb-1.5 flex items-center gap-1.5 text-[12.5px] font-semibold text-mist-100">
                <ShieldOff className="h-3.5 w-3.5 text-amber" /> Palabras clave excluidas
              </div>
              <div className="mb-2 text-[10.5px] leading-relaxed text-mist-500">
                Una por línea. Se oculta toda entidad cuya razón social contenga la palabra (ej.: JIPANA). No distingue
                mayúsculas ni acentos.
              </div>
              <textarea
                className="input min-h-[130px] resize-y font-mono text-[11.5px]"
                placeholder={'JIPANA\nCONSALUD'}
                value={keywordsText}
                onChange={(event) => setKeywordsText(event.target.value)}
              />
            </div>
            <div className="rounded-lg border border-line bg-abyss-925/35 p-3.5">
              <div className="mb-1.5 flex items-center gap-1.5 text-[12.5px] font-semibold text-mist-100">
                <Tag className="h-3.5 w-3.5 text-signal" /> Códigos de entidad excluidos
              </div>
              <div className="mb-2 text-[10.5px] leading-relaxed text-mist-500">
                Uno por línea o separados por coma. Útil para ocultar una entidad puntual sin ocultar su tipo completo.
              </div>
              <textarea
                className="input min-h-[86px] resize-y font-mono text-[11.5px]"
                placeholder="Ej.: 26047"
                value={codesText}
                onChange={(event) => setCodesText(event.target.value)}
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-abyss-925/35 px-3 py-2 text-[10.5px] text-mist-500">
              <span>Cambio de listas locales sin guardar todavía.</span>
              <button type="button" className="btn btn-xs btn-ghost" onClick={clearLists}>
                Limpiar listas
              </button>
            </div>
          </div>
        </div>

        {saveError && (
          <div className="flex items-start gap-2 rounded-lg border border-rose-400/35 bg-rose-400/10 px-3 py-2 text-[11.5px] text-rose-200">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {saveError}
          </div>
        )}

        <div className="rounded-lg border border-line bg-abyss-925/35 p-3.5">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-[12.5px] font-semibold text-mist-100">Vista previa de entidades ocultas</div>
              <div className="mt-0.5 text-[10.5px] text-mist-500">
                Con la configuración guardada actualmente: {fmtInt(stats.hiddenEntities)} entidad(es) oculta(s).
              </div>
            </div>
            <span className="text-[10px] text-mist-500">Actualizado {data.config.updatedAt ? new Date(data.config.updatedAt).toLocaleString('es-VE') : '—'} · {data.config.updatedBy || 'sistema'}</span>
          </div>
          {stats.hiddenByType.length > 0 && (
            <div className="mb-3 flex flex-wrap gap-1.5">
              {stats.hiddenByType.map((row) => (
                <span key={row.tipo} className="rounded border border-amber-400/35 bg-amber-400/10 px-2 py-0.5 text-[10.5px] text-amber-200">
                  {row.tipo}: <span className="nums font-semibold">{fmtInt(row.count)}</span>
                </span>
              ))}
            </div>
          )}
          {hiddenSample.length > 0 ? (
            <div className="max-h-[220px] overflow-y-auto rounded-md border border-line bg-abyss-900/40">
              <table className="w-full text-left text-[11px]">
                <thead>
                  <tr className="border-b border-line text-[10px] uppercase tracking-wide text-mist-500">
                    <th className="px-3 py-2">Código</th>
                    <th className="px-2 py-2">Entidad</th>
                    <th className="px-2 py-2">Tipo</th>
                  </tr>
                </thead>
                <tbody>
                  {hiddenSample.map((row) => (
                    <tr key={row.cod_sicm} className="border-b border-line/60 last:border-0">
                      <td className="nums px-3 py-1.5 font-mono text-[10.5px] text-mist-400">{row.cod_sicm}</td>
                      <td className="px-2 py-1.5 text-mist-200">{row.razon_social}</td>
                      <td className="px-2 py-1.5 text-mist-500">{row.tipo}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="rounded-lg border border-dashed border-line px-3 py-4 text-center text-[11.5px] text-mist-500">
              No hay entidades ocultas con la configuración actual.
            </p>
          )}
        </div>
      </Panel>
    </div>
  );
}
