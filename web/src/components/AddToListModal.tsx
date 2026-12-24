import { useEffect, useState } from 'react';
import { ListPlus, Plus, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { cn } from '../lib/format';
import { Spinner } from './ui';

export function AddToListModal() {
  const {
    addToListState,
    closeAddToList,
    workspace,
    createList,
    addToList,
    toast,
  } = useApp();
  const { can } = useAuth();
  const { open, codes, label } = addToListState;
  const lists = workspace?.lists ?? [];
  const [selected, setSelected] = useState<string>('');
  const [newName, setNewName] = useState('');
  const [creating, setCreating] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setSelected(lists[0]?.id ?? '');
      setNewName('');
      setSaving(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const handler = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeAddToList();
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [open, closeAddToList]);

  if (!open || !can('crm.manage')) return null;

  const handleCreate = async () => {
    const name = newName.trim();
    if (!name) return;
    setCreating(true);
    const list = await createList(name);
    setCreating(false);
    if (list) {
      setSelected(list.id);
      setNewName('');
    }
  };

  const handleConfirm = async () => {
    if (!selected) {
      toast('Selecciona o crea una lista primero', 'warning');
      return;
    }
    setSaving(true);
    const ok = await addToList(selected, codes);
    setSaving(false);
    if (ok) {
      const listName = lists.find((l) => l.id === selected)?.name ?? 'la lista';
      toast(
        codes.length === 1
          ? `Empresa añadida a «${listName}»`
          : `${codes.length} empresas añadidas a «${listName}»`,
        'success',
      );
      closeAddToList();
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-start justify-center overflow-y-auto dialog-overlay px-4 py-[10vh] backdrop-blur-sm"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) closeAddToList();
      }}
    >
      <div className="animate-modal-in panel w-full max-w-lg overflow-hidden">
        <div className="panel-header">
          <div className="flex items-center gap-3">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-signal/30 bg-signal/10">
              <ListPlus className="h-4 w-4 text-signal" />
            </span>
            <div>
              <div className="label">CRM · Listas de prospección</div>
              <h2 className="mt-0.5 text-[14px] font-semibold text-mist-50">Añadir a lista</h2>
            </div>
          </div>
          <button type="button" className="btn btn-xs btn-ghost" onClick={closeAddToList} aria-label="Cerrar">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 p-4">
          <p className="text-[12.5px] leading-relaxed text-mist-400">
            {label ? (
              <>
                <span className="font-medium text-mist-100">{label}</span> — se añadirá a la lista seleccionada.
              </>
            ) : codes.length === 1 ? (
              <>
                Se añadirá <span className="font-mono text-mist-100">#{codes[0]}</span> a la lista seleccionada.
              </>
            ) : (
              <>
                Se añadirán <span className="nums font-mono text-mist-100">{codes.length}</span> empresas a la lista
                seleccionada.
              </>
            )}
          </p>

          <div className="space-y-1.5">
            <div className="label">Tus listas</div>
            {lists.length === 0 && (
              <div className="rounded-lg border border-dashed border-line-strong px-3 py-4 text-center text-[12px] text-mist-500">
                Aún no tienes listas. Crea la primera aquí abajo.
              </div>
            )}
            <div className="max-h-52 space-y-1 overflow-y-auto pr-1">
              {lists.map((list) => (
                <button
                  key={list.id}
                  type="button"
                  onClick={() => setSelected(list.id)}
                  className={cn(
                    'flex w-full items-center justify-between gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors',
                    selected === list.id
                      ? 'border-signal/45 bg-signal/[0.07]'
                      : 'border-line bg-abyss-925/60 hover:border-line-strong hover:bg-abyss-800',
                  )}
                >
                  <span className="min-w-0">
                    <span className="block truncate text-[12.5px] font-medium text-mist-100">{list.name}</span>
                    {list.description && (
                      <span className="mt-0.5 block truncate text-[11px] text-mist-500">{list.description}</span>
                    )}
                  </span>
                  <span className="flex shrink-0 items-center gap-2">
                    <span className="nums font-mono text-[10.5px] text-mist-500">{list.items.length} empresas</span>
                    <span
                      className={cn(
                        'flex h-4 w-4 items-center justify-center rounded-full border',
                        selected === list.id ? 'border-signal bg-signal' : 'border-line-strong',
                      )}
                    >
                      {selected === list.id && <span className="h-1.5 w-1.5 rounded-full bg-abyss-950" />}
                    </span>
                  </span>
                </button>
              ))}
            </div>
          </div>

          <div className="rounded-lg border border-line bg-abyss-925/50 p-3">
            <div className="label mb-2">Crear nueva lista</div>
            <div className="flex gap-2">
              <input
                className="input"
                placeholder="Ej.: Farmacias Aragua — Q4"
                value={newName}
                maxLength={80}
                onChange={(event) => setNewName(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    void handleCreate();
                  }
                }}
              />
              <button type="button" className="btn" disabled={!newName.trim() || creating} onClick={() => void handleCreate()}>
                {creating ? <Spinner /> : <Plus className="h-4 w-4" />} Crear
              </button>
            </div>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-line bg-abyss-925/40 px-4 py-3">
          <button type="button" className="btn btn-sm" onClick={closeAddToList}>
            Cancelar
          </button>
          <button
            type="button"
            className="btn btn-sm btn-primary"
            disabled={!selected || saving}
            onClick={() => void handleConfirm()}
          >
            {saving ? <Spinner className="text-white" /> : <ListPlus className="h-4 w-4" />}
            Añadir {codes.length > 1 ? `${codes.length} empresas` : ''}
          </button>
        </div>
      </div>
    </div>
  );
}
