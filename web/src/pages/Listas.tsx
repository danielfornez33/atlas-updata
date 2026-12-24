import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowUpRight,
  Building2,
  Check,
  Download,
  ExternalLink,
  ListChecks,
  LockKeyhole,
  MapPin,
  Pencil,
  Plus,
  Save,
  ShieldAlert,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import { useAsync } from '../lib/hooks';
import { useApp } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { STAGES, STAGE_META } from '../lib/constants';
import { cn, downloadCSV, errorMessage, fmtDate, fmtInt, monthLabel } from '../lib/format';
import type { EntitySummary, ListItem, ProspectList, Stage } from '../lib/types';
import { EntitySearchInput } from '../components/EntitySearchInput';
import {
  Badge,
  EmptyState,
  ErrorBlock,
  LoadingBlock,
  Panel,
  Skeleton,
  Spinner,
} from '../components/ui';

export default function ListasPage({ embedded = false }: { embedded?: boolean }) {
  const {
    workspace,
    workspaceLoading,
    workspaceError,
    refreshWorkspace,
    createList,
    deleteList,
    addToList,
    updateListItem,
    removeListItem,
    toast,
  } = useApp();
  const { can } = useAuth();
  const canManage = can('crm.manage');
  const canExport = can('crm.export');
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const lists = workspace?.lists ?? [];
  const selectedId = searchParams.get('id') ?? lists[0]?.id ?? '';
  const selectedList: ProspectList | undefined = lists.find((l) => l.id === selectedId) ?? lists[0];

  const [newListName, setNewListName] = useState('');
  const [creating, setCreating] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [stageFilter, setStageFilter] = useState<Stage | ''>('');
  const [expandedCod, setExpandedCod] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState('');
  const [savingNote, setSavingNote] = useState(false);
  const [adding, setAdding] = useState(false);

  useEffect(() => {
    setStageFilter('');
    setExpandedCod(null);
  }, [selectedList?.id]);

  const codeKey = (selectedList?.items ?? []).map((i) => i.cod_entidad).join(',');
  const lookupState = useAsync<{ items: EntitySummary[] }>(
    async () => {
      if (!codeKey) return { items: [] };
      return api.get<{ items: EntitySummary[] }>('/catalog/lookup', { codes: codeKey });
    },
    [codeKey],
  );
  const entitiesByCode = useMemo(() => {
    const map = new Map<string, EntitySummary>();
    for (const entity of lookupState.data?.items ?? []) map.set(entity.cod_entidad, entity);
    return map;
  }, [lookupState.data]);

  const handleCreate = async () => {
    const name = newListName.trim();
    if (!name) return;
    setCreating(true);
    const list = await createList(name);
    setCreating(false);
    if (list) {
      setNewListName('');
      setSearchParams({ id: list.id }, { replace: true });
    }
  };

  const handleSelect = (id: string) => {
    setConfirmDeleteId(null);
    setSearchParams({ id }, { replace: true });
  };

  const handleDelete = async (id: string) => {
    setConfirmDeleteId(null);
    await deleteList(id);
    if (id === selectedId) setSearchParams({}, { replace: true });
  };

  const handleAddEntity = async (entity: EntitySummary) => {
    if (!selectedList) return;
    setAdding(true);
    const ok = await addToList(selectedList.id, [entity.cod_entidad]);
    setAdding(false);
    if (ok) toast(`${entity.razon_social} añadida a «${selectedList.name}»`, 'success');
  };

  const handleStage = async (item: ListItem, stage: Stage) => {
    if (!selectedList) return;
    await updateListItem(selectedList.id, item.cod_entidad, { stage });
  };

  const openNote = (item: ListItem) => {
    if (expandedCod === item.cod_entidad) {
      setExpandedCod(null);
      return;
    }
    setExpandedCod(item.cod_entidad);
    setNoteDraft(item.note ?? '');
  };

  const saveNote = async (item: ListItem) => {
    if (!selectedList) return;
    setSavingNote(true);
    await updateListItem(selectedList.id, item.cod_entidad, { note: noteDraft });
    setSavingNote(false);
    setExpandedCod(null);
  };

  const stageCounts = useMemo(() => {
    const counts: Record<Stage, number> = { nuevo: 0, contactado: 0, calificado: 0, propuesta: 0, cliente: 0, descartado: 0 };
    for (const item of selectedList?.items ?? []) counts[item.stage] = (counts[item.stage] ?? 0) + 1;
    return counts;
  }, [selectedList]);

  const visibleItems = useMemo(() => {
    const items = selectedList?.items ?? [];
    if (!stageFilter) return items;
    return items.filter((item) => item.stage === stageFilter);
  }, [selectedList, stageFilter]);

  const handleExport = async () => {
    if (!selectedList) return;
    const rows = selectedList.items.slice(0, 200);
    if (!rows.length) return;
    try {
      const guard = await api.post<{ traceId: string }>('/security/export', { scope: 'crm', rows: rows.length });
      downloadCSV(
        `updata-lista-${selectedList.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.csv`,
        ['cod_entidad', 'razon_social', 'tipo', 'estado', 'ciudad', 'rif', 'contacto', 'email', 'telefonos', 'etapa', 'nota', 'agregado'],
        rows.map((item) => {
          const entity = entitiesByCode.get(item.cod_entidad);
          return [
            item.cod_entidad,
            entity?.razon_social ?? '',
            entity?.tipo ?? '',
            entity?.estado ?? '',
            entity?.ciudad ?? '',
            entity?.rif ?? '',
            entity?.contacto ?? '',
            entity?.email ?? '',
            entity?.telefonos ?? '',
            STAGE_META[item.stage]?.label ?? item.stage,
            item.note,
            item.addedAt,
          ];
        }),
        guard.traceId,
      );
      toast(`Exportadas ${rows.length} empresas · trazabilidad ${guard.traceId}`, 'success');
    } catch (error) {
      toast(errorMessage(error), 'error');
    }
  };

  if (workspaceLoading && !workspace) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-64" />
        <div className="grid gap-4 lg:grid-cols-[290px_1fr]">
          <Skeleton className="h-96" />
          <Skeleton className="h-96" />
        </div>
      </div>
    );
  }

  if (workspaceError && !workspace) {
    return <ErrorBlock message={workspaceError} onRetry={() => void refreshWorkspace()} className="mt-8" />;
  }

  return (
    <div className={cn(embedded ? 'space-y-4' : 'animate-fade-up space-y-4')}>
      {!embedded && (
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <div className="label mb-1.5">Operación · Pipeline comercial</div>
            <h1 className="text-[24px] font-semibold tracking-[-0.01em] text-mist-50 lg:text-[27px]">Listas &amp; CRM</h1>
            <p className="mt-1 max-w-2xl text-[12.5px] leading-relaxed text-mist-500">
              Guarda cuentas objetivo en listas de prospección, avanza su etapa en el pipeline y registra notas de seguimiento.
              Las listas se persisten en el servidor local.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span className="chip">
              <ListChecks className="h-3 w-3 text-signal" /> <span className="nums font-mono text-mist-200">{lists.length}</span> listas
            </span>
            <span className="chip">
              <UserPlus className="h-3 w-3 text-amber" />{' '}
              <span className="nums font-mono text-mist-200">{fmtInt(lists.reduce((acc, l) => acc + l.items.length, 0))}</span> cuentas guardadas
            </span>
          </div>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-[290px_minmax(0,1fr)]">
        {/* Panel de listas */}
        <div className="space-y-4">
          {canManage ? (
            <Panel eyebrow="Nueva lista" title="Crear lista de prospección" icon={Plus} bodyClassName="p-3.5">
              <div className="flex gap-2 lg:flex-col">
                <input
                  className="input"
                  placeholder="Ej.: Farmacias Aragua Q4"
                  value={newListName}
                  maxLength={80}
                  onChange={(event) => setNewListName(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') void handleCreate();
                  }}
                />
                <button type="button" className="btn btn-primary btn-sm" disabled={!newListName.trim() || creating} onClick={() => void handleCreate()}>
                  {creating ? <Spinner className="text-white" /> : <Plus className="h-3.5 w-3.5" />} Crear
                </button>
              </div>
            </Panel>
          ) : (
            <div className="rounded-lg border border-line bg-abyss-925/50 p-3.5 text-[11.5px] leading-relaxed text-mist-500">
              <span className="flex items-center gap-1.5 font-semibold text-mist-300">
                <ShieldAlert className="h-3.5 w-3.5" /> Modo solo lectura
              </span>
              <p className="mt-1.5">
                Tu rol puede consultar las listas y el pipeline, pero no crear listas ni editar etapas o notas. Solicita el
                permiso «Gestionar listas y CRM» si necesitas colaborar en la prospección.
              </p>
            </div>
          )}

          <div className="panel overflow-hidden">
            <div className="flex items-center justify-between border-b border-line px-4 py-3">
              <span className="label label-bright">Tus listas</span>
              <span className="nums font-mono text-[10px] text-mist-500">{lists.length}</span>
            </div>
            {lists.length === 0 ? (
              <div className="px-4 py-8 text-center text-[12px] text-mist-500">{canManage ? 'Aún no tienes listas. Crea la primera arriba.' : 'Aún no hay listas disponibles.'}</div>
            ) : (
              <div className="space-y-0.5 p-1.5">
                {lists.map((list) => {
                  const active = list.id === selectedList?.id;
                  return (
                    <div
                      key={list.id}
                      className={cn(
                        'group rounded-lg border transition-colors',
                        active ? 'border-signal/35 bg-signal/[0.06]' : 'border-transparent hover:bg-abyss-800',
                      )}
                    >
                      <button type="button" className="flex w-full items-start gap-2.5 px-2.5 py-2.5 text-left" onClick={() => handleSelect(list.id)}>
                        <span className={cn('mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md border', active ? 'border-signal/40 bg-signal/10' : 'border-line bg-abyss-925')}>
                          <ListChecks className={cn('h-3.5 w-3.5', active ? 'text-signal' : 'text-mist-500')} />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[12.5px] font-medium text-mist-50">{list.name}</span>
                          <span className="mt-0.5 block text-[10.5px] text-mist-500">
                            <span className="nums font-mono text-mist-400">{list.items.length}</span> empresas · {fmtDate(list.updatedAt)}
                          </span>
                        </span>
                      </button>
                      {canManage && (confirmDeleteId === list.id ? (
                        <div className="flex items-center justify-end gap-1.5 border-t border-line px-2.5 py-2">
                          <span className="mr-auto text-[10.5px] text-rose-300">¿Eliminar lista?</span>
                          <button type="button" className="btn btn-xs btn-ghost" onClick={() => setConfirmDeleteId(null)}>
                            Cancelar
                          </button>
                          <button type="button" className="btn btn-xs btn-danger" onClick={() => void handleDelete(list.id)}>
                            Eliminar
                          </button>
                        </div>
                      ) : (
                        <div className="flex justify-end px-2 pb-1.5">
                          <button
                            type="button"
                            className="btn btn-xs btn-ghost !px-1.5 opacity-60 hover:opacity-100"
                            title="Eliminar lista"
                            onClick={() => setConfirmDeleteId(list.id)}
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Detalle de lista */}
        {!selectedList ? (
          <EmptyState
            icon={ListChecks}
            title={canManage ? 'Crea tu primera lista de prospección' : 'Aún no hay listas de prospección'}
            description={
              canManage
                ? 'Agrupa empresas del directorio por zona, tipo o prioridad comercial, avanza su etapa en el pipeline y añade notas. Luego podrás añadir empresas desde el directorio, el screener, las oportunidades o la ficha 360.'
                : 'Cuando un usuario con permiso para gestionar el CRM cree una lista, podrás consultarla aquí en modo lectura.'
            }
            className="panel !py-20"
          />
        ) : (
          <div className="min-w-0 space-y-4">
            <Panel bodyClassName="p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="label mb-1">Lista de prospección</div>
                  <h2 className="text-[19px] font-semibold tracking-[-0.01em] text-mist-50">{selectedList.name}</h2>
                  <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-mist-500">
                    <span>
                      <span className="nums font-mono text-mist-300">{selectedList.items.length}</span> empresas
                    </span>
                    <span>· creada {fmtDate(selectedList.createdAt)}</span>
                    <span>· actualizada {fmtDate(selectedList.updatedAt)}</span>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {canExport && (
                    <button type="button" className="btn btn-sm" onClick={() => void handleExport()} disabled={!selectedList.items.length} title="Máximo 200 filas por exportación">
                      <Download className="h-3.5 w-3.5" /> Exportar CSV
                    </button>
                  )}
                  {canManage && (
                    <button type="button" className="btn btn-sm btn-danger" onClick={() => setConfirmDeleteId(selectedList.id)}>
                      <Trash2 className="h-3.5 w-3.5" /> Eliminar lista
                    </button>
                  )}
                </div>
              </div>
              {!canManage && (
                <div className="mt-3 flex items-start gap-2 rounded-lg border border-line bg-abyss-925/50 px-3 py-2.5 text-[11.5px] leading-relaxed text-mist-500">
                  <LockKeyhole className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  Modo solo lectura: puedes consultar y filtrar esta lista, pero no editar etapas, notas ni añadir empresas.
                </div>
              )}
              {canManage && confirmDeleteId === selectedList.id && (
                <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-rose-400/30 bg-rose-400/[0.07] px-3 py-2.5 text-[12px] text-rose-200">
                  ¿Seguro que quieres eliminar «{selectedList.name}» y sus {selectedList.items.length} empresas guardadas?
                  <button type="button" className="btn btn-xs btn-ghost ml-auto" onClick={() => setConfirmDeleteId(null)}>
                    Cancelar
                  </button>
                  <button type="button" className="btn btn-xs btn-danger" onClick={() => void handleDelete(selectedList.id)}>
                    Sí, eliminar
                  </button>
                </div>
              )}

              {/* Etapas pipeline */}
              <div className="mt-4 grid grid-cols-3 gap-2 sm:grid-cols-6">
                <button
                  type="button"
                  onClick={() => setStageFilter('')}
                  className={cn(
                    'rounded-lg border px-2.5 py-2 text-left transition-colors',
                    stageFilter === '' ? 'border-signal/45 bg-signal/[0.08]' : 'border-line bg-abyss-925/60 hover:border-line-strong',
                  )}
                >
                  <div className="label !text-[8.5px]">Todas</div>
                  <div className="nums mt-1 font-mono text-[16px] font-semibold text-mist-50">{selectedList.items.length}</div>
                </button>
                {STAGES.map((stage) => {
                  const meta = STAGE_META[stage];
                  const active = stageFilter === stage;
                  return (
                    <button
                      key={stage}
                      type="button"
                      onClick={() => setStageFilter(active ? '' : stage)}
                      className={cn(
                        'rounded-lg border bg-abyss-925/60 px-2.5 py-2 text-left transition-colors hover:border-line-strong',
                        active ? 'border-signal/50 bg-signal/[0.08]' : 'border-line',
                      )}
                    >
                      <div className="flex items-center gap-1.5">
                        <span className="h-1.5 w-1.5 rounded-full" style={{ background: meta.dot }} />
                        <span className="label !text-[8.5px] !tracking-[0.08em]">{meta.label}</span>
                      </div>
                      <div className="nums mt-1 font-mono text-[16px] font-semibold text-mist-50">{stageCounts[stage] ?? 0}</div>
                    </button>
                  );
                })}
              </div>

              {/* Añadir empresas */}
              {canManage && (
                <div className="mt-4 border-t border-line pt-3.5">
                  <div className="label mb-2">Añadir empresa a esta lista</div>
                  <EntitySearchInput
                    placeholder="Buscar empresa por nombre, RIF o código para añadir…"
                    onSelect={(entity) => void handleAddEntity(entity)}
                    clearOnSelect
                    excludeCodes={selectedList.items.map((item) => item.cod_entidad)}
                  />
                  {adding && (
                    <div className="mt-2 flex items-center gap-1.5 text-[11px] text-mist-500">
                      <Spinner className="h-3 w-3" /> Añadiendo…
                    </div>
                  )}
                </div>
              )}
            </Panel>

            <Panel noPadding>
              {selectedList.items.length === 0 ? (
                <EmptyState
                  icon={UserPlus}
                  title="Esta lista está vacía"
                  description={
                    canManage
                      ? 'Busca una empresa en el campo de arriba para añadirla, o selecciona varias desde el Directorio y usa «Añadir a lista».'
                      : 'Esta lista aún no tiene empresas. Un usuario con permiso de gestión puede añadirlas desde el directorio o la ficha 360.'
                  }
                  action={
                    <button type="button" className="btn btn-sm" onClick={() => navigate('/empresas')}>
                      <Building2 className="h-3.5 w-3.5" /> Ir al directorio
                    </button>
                  }
                />
              ) : visibleItems.length === 0 ? (
                <EmptyState
                  icon={ListChecks}
                  title={`Sin empresas en etapa «${stageFilter ? STAGE_META[stageFilter].label : ''}»`}
                  description="Cambia el filtro de etapa o selecciona «Todas» para ver la lista completa."
                  action={
                    <button type="button" className="btn btn-sm" onClick={() => setStageFilter('')}>
                      Ver todas
                    </button>
                  }
                />
              ) : (
                <div className="overflow-x-auto">
                  <table className="table-shell">
                    <thead>
                      <tr>
                        <th>Empresa</th>
                        <th className="hidden lg:table-cell">Ubicación</th>
                        <th>Etapa</th>
                        <th className="hidden md:table-cell">Nota</th>
                        <th>Agregado</th>
                        <th className="w-[108px] text-right">Acciones</th>
                      </tr>
                    </thead>
                    <tbody>
                      {visibleItems.map((item) => {
                        const entity = entitiesByCode.get(item.cod_entidad);
                        const meta = STAGE_META[item.stage] ?? STAGE_META.nuevo;
                        const expanded = expandedCod === item.cod_entidad;
                        return (
                          <FragmentRow
                            key={item.cod_entidad}
                            item={item}
                            entity={entity}
                            expanded={expanded}
                            noteDraft={noteDraft}
                            savingNote={savingNote}
                            onNoteDraft={setNoteDraft}
                            meta={meta}
                            canManage={canManage}
                            onStage={(stage) => void handleStage(item, stage)}
                            onOpenNote={() => openNote(item)}
                            onSaveNote={() => void saveNote(item)}
                            onCloseNote={() => setExpandedCod(null)}
                            onRemove={() => {
                              if (selectedList) void removeListItem(selectedList.id, item.cod_entidad);
                            }}
                            onOpenProfile={() => navigate(`/empresas/${item.cod_entidad}`)}
                          />
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-4 py-3 text-[10.5px] leading-relaxed text-mist-500">
                <span>
                  {selectedList.description ? `${selectedList.description} · ` : ''}
                  Etapas del pipeline: Nuevo → Contactado → Calificado → Propuesta → Cliente (o Descartado).
                </span>
                {lookupState.loading && (
                  <span className="inline-flex items-center gap-1.5">
                    <Spinner className="h-3 w-3" /> Enriqueciendo datos…
                  </span>
                )}
              </div>
            </Panel>
          </div>
        )}
      </div>
    </div>
  );
}

function FragmentRow({
  item,
  entity,
  expanded,
  noteDraft,
  savingNote,
  meta,
  canManage,
  onNoteDraft,
  onStage,
  onOpenNote,
  onSaveNote,
  onCloseNote,
  onRemove,
  onOpenProfile,
}: {
  item: ListItem;
  entity: EntitySummary | undefined;
  expanded: boolean;
  noteDraft: string;
  savingNote: boolean;
  meta: { label: string; dot: string };
  canManage: boolean;
  onNoteDraft: (value: string) => void;
  onStage: (stage: Stage) => void;
  onOpenNote: () => void;
  onSaveNote: () => void;
  onCloseNote: () => void;
  onRemove: () => void;
  onOpenProfile: () => void;
}) {
  return (
    <>
      <tr className={cn(expanded && 'bg-signal/[0.04]')}>
        <td className="max-w-[300px]">
          <button type="button" className="group block text-left" onClick={onOpenProfile}>
            <span className="line-clamp-1 text-[12.5px] font-medium text-mist-50 group-hover:text-signal-bright">
              {entity?.razon_social ?? `Entidad #${item.cod_entidad}`}
            </span>
            <span className="mt-0.5 flex flex-wrap items-center gap-x-2 font-mono text-[10px] text-mist-500">
              #{item.cod_entidad}
              {entity?.tipo ? <span className="font-sans">· {entity.tipo}</span> : null}
            </span>
          </button>
        </td>
        <td className="hidden lg:table-cell">
          {entity?.estado || entity?.ciudad ? (
            <span className="flex items-start gap-1.5 text-[11.5px] text-mist-300">
              <MapPin className="mt-0.5 h-3 w-3 shrink-0 text-mist-600" />
              <span>
                {entity?.estado}
                {entity?.ciudad ? <span className="block text-[10px] text-mist-500">{entity.ciudad}</span> : null}
              </span>
            </span>
          ) : (
            <span className="text-mist-600">—</span>
          )}
        </td>
        <td>
          {canManage ? (
            <select
              className="cursor-pointer rounded-md border bg-abyss-900 px-2 py-1.5 font-mono text-[10px] font-medium uppercase tracking-wider outline-none transition-colors focus:border-signal/60"
              style={{ color: meta.dot, borderColor: 'var(--stroke-default)' }}
              value={item.stage}
              onChange={(event) => onStage(event.target.value as Stage)}
              aria-label={`Etapa de ${entity?.razon_social ?? item.cod_entidad}`}
            >
              {STAGES.map((stage) => (
                <option key={stage} value={stage} className="bg-abyss-900 text-mist-100">
                  {STAGE_META[stage].label}
                </option>
              ))}
            </select>
          ) : (
            <Badge className={STAGE_META[item.stage]?.className ?? STAGE_META.nuevo.className} dot={meta.dot}>
              {meta.label}
            </Badge>
          )}
        </td>
        <td className="hidden max-w-[260px] md:table-cell">
          {item.note ? (
            <div className="flex items-start gap-1.5">
              <span className="line-clamp-2 text-[11.5px] leading-snug text-mist-300">{item.note}</span>
            </div>
          ) : (
            <span className="text-[11px] text-mist-600">Sin nota</span>
          )}
        </td>
        <td className="whitespace-nowrap font-mono text-[10.5px] text-mist-500">{fmtDate(item.addedAt)}</td>
        <td>
          <div className="flex items-center justify-end gap-0.5">
            {canManage && (
              <button
                type="button"
                className={cn('btn btn-xs btn-ghost !px-1.5', expanded && 'text-signal')}
                title="Editar nota"
                onClick={onOpenNote}
              >
                <Pencil className="h-3.5 w-3.5" />
              </button>
            )}
            <button type="button" className="btn btn-xs btn-ghost !px-1.5" title="Abrir ficha 360" onClick={onOpenProfile}>
              <ArrowUpRight className="h-3.5 w-3.5" />
            </button>
            {canManage && (
              <button type="button" className="btn btn-xs btn-ghost !px-1.5 hover:text-rose-300" title="Quitar de la lista" onClick={onRemove}>
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </td>
      </tr>
      {expanded && canManage && (
        <tr>
          <td colSpan={6} className="!bg-abyss-925/70 !px-4 !py-3.5">
            <div className="flex items-start gap-2">
              <div className="label mt-2.5 shrink-0">Nota</div>
              <div className="flex-1 space-y-2">
                <textarea
                  className="input min-h-[88px] resize-y text-[12.5px] leading-relaxed"
                  placeholder="Contexto de la cuenta, próximos pasos, decisor, objeciones…"
                  value={noteDraft}
                  maxLength={2000}
                  onChange={(event) => onNoteDraft(event.target.value)}
                  autoFocus
                />
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[10px] text-mist-600">{noteDraft.length}/2000</span>
                  <div className="flex items-center gap-2">
                    <button type="button" className="btn btn-xs btn-ghost" onClick={onCloseNote}>
                      Cancelar
                    </button>
                    <button type="button" className="btn btn-xs btn-primary" onClick={onSaveNote} disabled={savingNote}>
                      {savingNote ? <Spinner className="h-3 w-3 text-white" /> : <Save className="h-3 w-3" />} Guardar nota
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </td>
        </tr>
      )}
    </>
  );
}
