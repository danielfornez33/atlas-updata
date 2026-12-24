import { useEffect, useState, type FormEvent } from 'react';
import { ChevronDown, KeyRound, LockKeyhole, LogOut, ShieldCheck, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useApp } from '../context/AppContext';
import { useClickOutside } from '../lib/hooks';
import { cn, errorMessage } from '../lib/format';
import { Spinner } from './ui';

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  return `${parts[0][0] ?? ''}${parts.length > 1 ? parts[parts.length - 1][0] : ''}`.toUpperCase();
}

function roleTone(roleId: string): string {
  switch (roleId) {
    case 'superadmin':
      return 'border-violet-400/45 bg-violet-400/10 text-violet-300';
    case 'gerente':
      return 'border-signal/35 bg-signal/10 text-signal-bright';
    case 'supervisor':
      return 'border-sky-400/45 bg-sky-400/10 text-sky-300';
    default:
      return 'border-emerald-400/40 bg-emerald-400/10 text-emerald-300';
  }
}

export function UserMenu() {
  const { user, logout, changePassword } = useAuth();
  const { toast } = useApp();
  const [open, setOpen] = useState(false);
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const menuRef = useClickOutside<HTMLDivElement>(() => setOpen(false));

  if (!user) return null;

  const handleLogout = async () => {
    setLoggingOut(true);
    try {
      await logout();
    } finally {
      setLoggingOut(false);
    }
  };

  return (
    <div ref={menuRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-haspopup="menu"
        aria-expanded={open}
        className={cn(
          'flex h-8 items-center gap-2 rounded-md border border-transparent px-1.5 transition-colors hover:border-line hover:bg-abyss-750/70',
          open && 'border-line bg-abyss-750/70',
        )}
        title={`${user.name} · ${user.roleName}`}
      >
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-signal/15 text-[10px] font-semibold text-signal">
          {initials(user.name)}
        </span>
        <span className="hidden min-w-0 text-left lg:block">
          <span className="block max-w-[140px] truncate text-[12px] font-medium leading-tight text-mist-100">{user.name}</span>
          <span className="block max-w-[140px] truncate text-[10.5px] leading-tight text-mist-500">{user.roleName}</span>
        </span>
        <ChevronDown className={cn('hidden h-3.5 w-3.5 text-mist-500 transition-transform lg:block', open && 'rotate-180')} />
      </button>

      {open && (
        <div
          role="menu"
          className="animate-fade-up absolute right-0 top-[calc(100%+6px)] z-50 w-64 rounded-lg border border-line-strong bg-abyss-850/98 p-1.5 shadow-[var(--shadow-flyout)] backdrop-blur-xl"
        >
          <div className="px-2.5 pb-2.5 pt-2">
            <div className="truncate text-[13px] font-semibold text-mist-50">{user.name}</div>
            <div className="mt-0.5 truncate text-[11.5px] text-mist-500">{user.email}</div>
            <span className={cn('mt-2 inline-flex items-center gap-1.5 rounded border px-2 py-0.5 text-[10.5px] font-semibold', roleTone(user.roleId))}>
              <ShieldCheck className="h-3 w-3" /> {user.roleName}
            </span>
            <div className="mt-2 text-[10.5px] text-mist-500">
              {user.permissions.length} permisos activos
              {(user.overrides.allow.length > 0 || user.overrides.deny.length > 0) && (
                <span> · {user.overrides.allow.length} añadidos, {user.overrides.deny.length} revocados</span>
              )}
            </div>
          </div>
          <div className="my-1 h-px bg-line" />
          <button
            type="button"
            role="menuitem"
            className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-[12.5px] text-mist-200 transition-colors hover:bg-abyss-750"
            onClick={() => {
              setOpen(false);
              setPasswordOpen(true);
            }}
          >
            <KeyRound className="h-3.5 w-3.5 text-mist-500" /> Cambiar contraseña
          </button>
          <button
            type="button"
            role="menuitem"
            className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-[12.5px] text-rose-300 transition-colors hover:bg-rose-400/10"
            disabled={loggingOut}
            onClick={() => void handleLogout()}
          >
            {loggingOut ? <Spinner className="h-3.5 w-3.5" /> : <LogOut className="h-3.5 w-3.5" />} Cerrar sesión
          </button>
        </div>
      )}

      {passwordOpen && (
        <ChangePasswordModal
          onClose={() => setPasswordOpen(false)}
          onSubmit={async (current, next) => {
            await changePassword(current, next);
            toast('Contraseña actualizada correctamente', 'success');
            setPasswordOpen(false);
          }}
        />
      )}
    </div>
  );
}

function ChangePasswordModal({
  onClose,
  onSubmit,
}: {
  onClose: () => void;
  onSubmit: (current: string, next: string) => Promise<void>;
}) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [onClose]);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    if (!current || !next) {
      setError('Completa todos los campos.');
      return;
    }
    if (next.length < 8) {
      setError('La nueva contraseña debe tener al menos 8 caracteres.');
      return;
    }
    if (next !== confirm) {
      setError('La confirmación no coincide con la nueva contraseña.');
      return;
    }
    setSaving(true);
    try {
      await onSubmit(current, next);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="dialog-overlay fixed inset-0 z-[80] flex items-start justify-center overflow-y-auto px-4 py-[12vh] backdrop-blur-sm"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div role="dialog" aria-modal="true" aria-label="Cambiar contraseña" className="animate-modal-in panel w-full max-w-md overflow-hidden">
        <div className="panel-header">
          <div className="flex items-center gap-3">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-signal/10 text-signal">
              <LockKeyhole className="h-4 w-4" />
            </span>
            <div>
              <div className="text-[11.5px] font-semibold text-signal">Seguridad de la cuenta</div>
              <h2 className="mt-0.5 text-[14px] font-semibold text-mist-50">Cambiar contraseña</h2>
            </div>
          </div>
          <button type="button" className="btn btn-xs btn-ghost !px-1.5" onClick={onClose} aria-label="Cerrar">
            <X className="h-4 w-4" />
          </button>
        </div>
        <form onSubmit={(event) => void handleSubmit(event)} className="space-y-3.5 p-4">
          <div>
            <label className="label mb-1.5 block" htmlFor="pwd-current">Contraseña actual</label>
            <input id="pwd-current" type="password" className="input" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} autoFocus />
          </div>
          <div>
            <label className="label mb-1.5 block" htmlFor="pwd-new">Nueva contraseña</label>
            <input id="pwd-new" type="password" className="input" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} placeholder="Mínimo 8 caracteres" />
          </div>
          <div>
            <label className="label mb-1.5 block" htmlFor="pwd-confirm">Confirmar nueva contraseña</label>
            <input id="pwd-confirm" type="password" className="input" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
          </div>
          {error && (
            <div role="alert" className="rounded-md border border-rose-400/35 bg-rose-400/[0.08] px-3 py-2 text-[12px] text-rose-300">
              {error}
            </div>
          )}
          <div className="flex items-center justify-end gap-2 border-t border-line pt-3.5">
            <button type="button" className="btn btn-sm" onClick={onClose}>Cancelar</button>
            <button type="submit" className="btn btn-sm btn-primary" disabled={saving}>
              {saving ? <Spinner className="h-3.5 w-3.5 text-white" /> : <KeyRound className="h-3.5 w-3.5" />} Guardar contraseña
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
