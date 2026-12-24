import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { LockKeyhole } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { NAV_GROUPS } from '../lib/constants';
import { EmptyState } from './ui';

export function firstAllowedPath(can: (permission?: string | string[] | null) => boolean): string | null {
  for (const group of NAV_GROUPS) {
    for (const item of group.items) {
      if (can(item.permission)) return item.to;
    }
  }
  return null;
}

export function ForbiddenView({ permission }: { permission?: string | string[] }) {
  const { user, can, logout } = useAuth();
  const required = Array.isArray(permission) ? permission : permission ? [permission] : [];
  const allowed = NAV_GROUPS.flatMap((group) => group.items).filter((item) => can(item.permission));

  return (
    <div className="panel mt-6">
      <EmptyState
        icon={LockKeyhole}
        title="No tienes acceso a este módulo"
        description={
          <>
            Tu rol <strong className="text-mist-100">{user?.roleName ?? 'actual'}</strong> no incluye el permiso necesario
            {required.length > 0 && (
              <>
                {' '}
                (<code className="rounded bg-abyss-700 px-1.5 py-0.5 text-[11px] text-mist-300">{required.join(' · ')}</code>)
              </>
            )}
            . Solicita acceso a un administrador o continúa con un módulo habilitado para tu cuenta.
          </>
        }
        action={
          <div className="flex flex-wrap items-center justify-center gap-2">
            {allowed.slice(0, 5).map((item) => (
              <Link key={item.to} to={item.to} className="btn btn-sm">
                {item.label}
              </Link>
            ))}
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => void logout()}>
              Cerrar sesión
            </button>
          </div>
        }
        className="!py-20"
      />
    </div>
  );
}

export function RequirePermission({ permission, children }: { permission?: string | string[]; children: ReactNode }) {
  const { can } = useAuth();
  if (!can(permission)) return <ForbiddenView permission={permission} />;
  return <>{children}</>;
}
