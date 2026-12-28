import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Activity,
  Building2,
  Check,
  Coins,
  EyeOff,
  Lock,
  Pencil,
  Plug,
  Power,
  RefreshCw,
  Save,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
  Webhook,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import { useAsync } from '../lib/hooks';
import { useAuth } from '../context/AuthContext';
import { useApp } from '../context/AppContext';
import { cn, errorMessage, fmtDate, timeAgo } from '../lib/format';
import type { AdminTenant, AdminUser, AuditEntry, PermissionDef, RoleDef, RolesResponse, TenantLicense } from '../lib/types';
import { AdminCredits } from '../components/AdminCredits';
import { AdminOrganizations } from '../components/AdminOrganizations';
import { AdminCatalogFilter } from '../components/AdminCatalogFilter';
import { AdminIntegrations } from '../components/AdminIntegrations';
import { AdminApi } from '../components/AdminApi';
import {
  Badge,
  EmptyState,
  ErrorBlock,
  LoadingBlock,
  Panel,
  Skeleton,
  Spinner,
  StatCard,
} from '../components/ui';

type AdminTab = 'organizations' | 'users' | 'roles' | 'audit' | 'catalog' | 'credits' | 'integrations' | 'api';

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  return `${parts[0][0] ?? ''}${parts.length > 1 ? parts[parts.length - 1][0] : ''}`.toUpperCase();
}

function roleBadgeClass(roleId: string): string {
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

const AUDIT_LABELS: Record<string, string> = {
  'auth.login': 'Inicio de sesión',
  'auth.logout': 'Cierre de sesión',
  'auth.login_failed': 'Intento fallido',
  'auth.login_blocked': 'Cuenta bloqueada',
  'auth.password_change': 'Cambio de contraseña',
  'user.create': 'Usuario creado',
  'user.invite': 'Invitación enviada',
  'user.accepted_invite': 'Invitación aceptada',
  'user.update': 'Usuario actualizado',
  'user.delete': 'Usuario eliminado',
  'role.update': 'Rol actualizado',
  'auth.password_reset_requested': 'Recuperación de contraseña',
  'auth.password_reset': 'Contraseña restablecida',
  'auth.2fa_enabled': '2FA activado',
  'auth.2fa_disabled': '2FA desactivado',
  'auth.2fa_failed': 'Código 2FA inválido',
  'webhook.create': 'Webhook creado',
  'webhook.update': 'Webhook actualizado',
  'webhook.delete': 'Webhook eliminado',
  'webhook.rotate': 'Secreto de webhook rotado',
  'webhook.test': 'Prueba de webhook',
  'credits.reveal': 'Datos revelados',
  'credits.plan': 'Plan anterior',
  'credits.grant': 'Bonificación anterior',
  'credits.reset': 'Consumo diario reiniciado',
  'credits.costs': 'Tarifas de datos',
  'export.guard': 'Exportación CSV',
  'security.rate_limit': 'Límite de peticiones',
  'crm.deal_create': 'Oportunidad creada',
  'crm.deal_stage': 'Etapa de oportunidad',
  'crm.deal_delete': 'Oportunidad eliminada',
  'integration.origin': 'Droguería configurada',
  'integration.key': 'Clave de integración ERP',
  'integration.demo': 'Datos demo del ERP',
  'integration.pull': 'Sincronización ERP (pull)',
  'integration.sync_ok': 'Snapshot ERP recibido',
  'integration.sync_denied': 'Intento de sync ERP rechazado',
  'integration.connector_save': 'Conector ERP guardado',
  'integration.connector_delete': 'Conector ERP eliminado',
  'integration.connector_test': 'Prueba de conector ERP',
  'integration.connector_sync': 'Sincronización de conector ERP',
  'integration.connector_sync_error': 'Error de conector ERP',
  'tenant.create': 'Organización creada',
  'tenant.update': 'Organización actualizada',
  'tenant.license_update': 'Licencia actualizada',
  'tenant.features_update': 'Módulos de organización actualizados',
  'catalog_filter.update': 'Filtro maestro de catálogo actualizado',
  'api_key.create': 'Clave de API creada',
  'api_key.update': 'Clave de API actualizada',
  'api_key.rotate': 'Clave de API rotada',
  'api_key.delete': 'Clave de API eliminada',
  'api_key.reveal': 'Contacto revelado vía API',
  'api_key.erp_sync': 'Snapshot ERP enviado vía API',
};

function auditTone(action: string): string {
  if (action.includes('failed') || action.includes('blocked') || action === 'user.delete') {
    return 'border-rose-400/40 bg-rose-400/10 text-rose-300';
  }
  if (action === 'user.create' || action === 'auth.login') {
    return 'border-emerald-400/40 bg-emerald-400/10 text-emerald-300';
  }
  if (action === 'role.update') return 'border-violet-400/40 bg-violet-400/10 text-violet-300';
  return 'border-sky-400/40 bg-sky-400/10 text-sky-300';
}

/* ------------------------------------------------------------------ */
/* Página                                                              */
/* ------------------------------------------------------------------ */

export default function AdminPage() {
  const { user: me, can, refresh } = useAuth();
  const { toast } = useApp();

  const canUsers = can(['admin.users.view', 'admin.users.manage']);
  const canManageUsers = can('admin.users.manage');
  const canViewRoles = can(['admin.users.view', 'admin.users.manage', 'admin.roles.manage']);
  const canManageRoles = can('admin.roles.manage');
  const canAudit = can('admin.audit.view');
  const canViewCredits = can(['admin.credits.view', 'admin.credits.manage']);
  const canManageCredits = can('admin.credits.manage');
  const canViewIntegrations = can(['admin.integrations.view', 'admin.integrations.manage']);
  const canManageIntegrations = can('admin.integrations.manage');
  const canViewApiKeys = can(['admin.integrations.view', 'admin.integrations.manage']);
  const canManageApiKeys = can('admin.integrations.manage');
  const [searchParams] = useSearchParams();
  const isSuperadmin = me?.roleId === 'superadmin';
  const [selectedOrgId, setSelectedOrgId] = useState(() => me?.tenantId ?? '');
  const [editorInitialRole, setEditorInitialRole] = useState<string | undefined>(undefined);

  useEffect(() => {
    if (!selectedOrgId && me?.tenantId) setSelectedOrgId(me.tenantId);
  }, [selectedOrgId, me?.tenantId]);

  const tabs = useMemo(() => {
    const list: Array<{ id: AdminTab; label: string; icon: typeof Users }> = [];
    if (isSuperadmin) list.push({ id: 'organizations', label: 'Organizaciones', icon: Building2 });
    if (isSuperadmin) list.push({ id: 'catalog', label: 'Filtro maestro', icon: EyeOff });
    if (canUsers) list.push({ id: 'users', label: 'Usuarios', icon: Users });
    if (canViewRoles) list.push({ id: 'roles', label: 'Roles y permisos', icon: ShieldCheck });
    if (canAudit) list.push({ id: 'audit', label: 'Actividad', icon: Activity });
    if (canViewCredits) list.push({ id: 'credits', label: 'Licencias y créditos', icon: Coins });
    if (canViewIntegrations) list.push({ id: 'integrations', label: 'Integraciones ERP', icon: Plug });
    if (canViewApiKeys) list.push({ id: 'api', label: 'API para apps', icon: Webhook });
    return list;
  }, [isSuperadmin, canUsers, canViewRoles, canAudit, canViewCredits, canViewIntegrations, canViewApiKeys]);

  const initialTab = (() => {
    const value = searchParams.get('tab');
    return value === 'organizations' || value === 'users' || value === 'roles' || value === 'audit' || value === 'catalog' || value === 'credits' || value === 'integrations' || value === 'api' ? (value as AdminTab) : null;
  })();
  const [tabChoice, setTabChoice] = useState<AdminTab | null>(initialTab);
  const activeTab: AdminTab = tabChoice && tabs.some((t) => t.id === tabChoice) ? tabChoice : (tabs[0]?.id ?? 'audit');

  const tenantsState = useAsync<{ tenants: AdminTenant[]; canCreate: boolean; suggestedLicense?: TenantLicense }>(
    () =>
      canUsers || isSuperadmin
        ? api.get<{ tenants: AdminTenant[]; canCreate: boolean; suggestedLicense?: TenantLicense }>('/admin/tenants')
        : Promise.resolve({ tenants: [], canCreate: false }),
    [canUsers, isSuperadmin],
    { keepPrevious: true },
  );
  const orgTenants = tenantsState.data?.tenants ?? [];
  const selectedOrg = orgTenants.find((tenant) => tenant.id === selectedOrgId) ?? null;
  const usersState = useAsync<{ users: AdminUser[] }>(
    () =>
      canUsers
        ? api.get<{ users: AdminUser[] }>(
            '/admin/users',
            isSuperadmin && selectedOrgId ? { tenantId: selectedOrgId } : undefined,
          )
        : Promise.resolve({ users: [] }),
    [canUsers, isSuperadmin, selectedOrgId],
    { keepPrevious: true },
  );
  const rolesState = useAsync<RolesResponse | null>(
    () => (canViewRoles ? api.get<RolesResponse>('/admin/roles') : Promise.resolve(null)),
    [canViewRoles],
    { keepPrevious: true },
  );
  const auditState = useAsync<{ items: AuditEntry[] }>(
    () => (canAudit ? api.get<{ items: AuditEntry[] }>('/admin/audit') : Promise.resolve({ items: [] })),
    [canAudit],
    { keepPrevious: true },
  );

  const [editorOpen, setEditorOpen] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [editorUser, setEditorUser] = useState<AdminUser | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const reloadAll = () => {
    tenantsState.reload();
    usersState.reload();
    rolesState.reload();
    auditState.reload();
    void refresh();
  };

  const handleSaved = () => {
    reloadAll();
  };

  const handleManageUsers = (tenantId: string, options?: { openNew?: boolean; roleId?: string }) => {
    setSelectedOrgId(tenantId);
    setTabChoice('users');
    if (options?.openNew) {
      setEditorUser(null);
      setEditorInitialRole(options.roleId ?? 'vendedor');
      setEditorOpen(true);
    }
  };

  const handleToggleActive = async (user: AdminUser) => {
    try {
      await api.patch(`/admin/users/${user.id}`, { active: !user.active });
      toast(user.active ? `${user.name} fue desactivado` : `${user.name} fue activado`, 'success');
      reloadAll();
    } catch (error) {
      toast(errorMessage(error), 'error');
    }
  };

  const handleDelete = async (user: AdminUser) => {
    setConfirmDeleteId(null);
    try {
      await api.delete(`/admin/users/${user.id}`);
      toast(`Usuario ${user.name} eliminado`, 'success');
      reloadAll();
    } catch (error) {
      toast(errorMessage(error), 'error');
    }
  };

  const users = usersState.data?.users ?? [];
  const rolesData = rolesState.data ?? null;

  return (
    <div className="animate-fade-up space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="label mb-1.5">Administración · Seguridad e integraciones</div>
          <h1 className="text-[24px] font-semibold tracking-[-0.01em] text-mist-50 lg:text-[27px]">Administración</h1>
          <p className="mt-1 max-w-2xl text-[12.5px] leading-relaxed text-mist-500">
            {isSuperadmin
              ? 'Crea y administra las organizaciones (empresas) de la plataforma, su licencia y los usuarios de cada una con jerarquía Gerente → Supervisor → Vendedores. Los cambios quedan auditados.'
              : 'Gestiona las cuentas de tu organización, el esquema de roles, los permisos granulares, la licencia con sus créditos diarios y la conexión con el ERP de la droguería. Los cambios quedan registrados en la actividad del sistema.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {isSuperadmin && orgTenants.length > 0 && (
            <div className="flex items-center gap-1.5 rounded-lg border border-line bg-abyss-925/60 px-2 py-1">
              <Building2 className="h-3.5 w-3.5 text-signal" />
              <label htmlFor="admin-org-select" className="text-[10.5px] font-medium text-mist-500">
                Organización
              </label>
              <select
                id="admin-org-select"
                className="input !w-auto !border-0 !bg-transparent !py-1 text-[11.5px]"
                value={selectedOrgId}
                onChange={(event) => setSelectedOrgId(event.target.value)}
              >
                {orgTenants.map((tenant) => (
                  <option key={tenant.id} value={tenant.id} disabled={!tenant.active && tenant.id !== selectedOrgId}>
                    {tenant.name}
                    {tenant.active ? '' : ' (inactiva)'}
                  </option>
                ))}
              </select>
            </div>
          )}
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => {
              tenantsState.reload();
              usersState.reload();
              rolesState.reload();
              auditState.reload();
            }}
          >
            <RefreshCw className={cn('h-3.5 w-3.5', (usersState.loading || rolesState.loading) && 'animate-spin')} /> Actualizar
          </button>
          {canManageUsers && activeTab === 'users' && (
            <>
              <button type="button" className="btn btn-sm" disabled={!rolesData} onClick={() => setInviteOpen(true)}>
                <UserPlus className="h-3.5 w-3.5" /> Invitar usuario
              </button>
              <button
                type="button"
                className="btn btn-sm btn-primary"
                disabled={!rolesData}
                onClick={() => {
                  setEditorUser(null);
                  setEditorInitialRole('vendedor');
                  setEditorOpen(true);
                }}
              >
                <UserPlus className="h-3.5 w-3.5" /> Nuevo usuario
              </button>
            </>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1 border-b border-line">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setTabChoice(tab.id)}
              className={cn(
                '-mb-px flex items-center gap-2 border-b-2 px-3.5 py-2.5 text-[13px] font-medium transition-colors',
                active ? 'border-signal text-mist-50' : 'border-transparent text-mist-500 hover:text-mist-200',
              )}
            >
              <Icon className={cn('h-3.5 w-3.5', active ? 'text-signal' : 'text-mist-600')} strokeWidth={1.8} />
              {tab.label}
              {tab.id === 'users' && canUsers && <span className="nums text-[11px] text-mist-500">({users.length})</span>}
            </button>
          );
        })}
      </div>

      {activeTab === 'organizations' && isSuperadmin && (
        <AdminOrganizations
          tenants={orgTenants}
          loading={tenantsState.loading}
          error={tenantsState.error}
          reload={tenantsState.reload}
          suggestedLicense={tenantsState.data?.suggestedLicense}
          toast={toast}
          highlightedTenantId={selectedOrgId}
          onManageUsers={handleManageUsers}
        />
      )}

      {activeTab === 'users' && isSuperadmin && selectedOrg && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-signal/30 bg-signal/[0.06] px-3 py-2 text-[11.5px] text-mist-300">
          <Building2 className="h-3.5 w-3.5 text-signal" />
          Mostrando usuarios de <strong className="text-mist-50">{selectedOrg.name}</strong>
          {!selectedOrg.active && <span className="text-rose-300">· organización inactiva</span>}
          <span className="text-mist-500">· jerarquía: Gerente → Supervisor → Vendedores</span>
        </div>
      )}

      {activeTab === 'users' && (
        <UsersSection
          users={users}
          loading={usersState.loading}
          error={usersState.error}
          reload={usersState.reload}
          canManage={canManageUsers}
          currentUserId={me?.id ?? ''}
          confirmDeleteId={confirmDeleteId}
          setConfirmDeleteId={setConfirmDeleteId}
          onCreate={() => {
            setEditorUser(null);
            setEditorInitialRole('vendedor');
            setEditorOpen(true);
          }}
          onEdit={(user) => {
            setEditorUser(user);
            setEditorInitialRole(undefined);
            setEditorOpen(true);
          }}
          onToggleActive={(user) => void handleToggleActive(user)}
          onDelete={(user) => void handleDelete(user)}
          roleCount={rolesData?.roles.length ?? 0}
        />
      )}

      {activeTab === 'roles' && (
        <RolesSection
          data={rolesData}
          loading={rolesState.loading}
          error={rolesState.error}
          reload={rolesState.reload}
          canManage={canManageRoles}
          users={users}
          onSaved={(roles) => {
            rolesState.setData((prev) => (prev ? { ...prev, roles } : prev));
            auditState.reload();
            void refresh();
          }}
          toast={toast}
        />
      )}

      {activeTab === 'audit' && (
        <AuditSection items={auditState.data?.items ?? []} loading={auditState.loading} error={auditState.error} reload={auditState.reload} />
      )}

      {activeTab === 'catalog' && isSuperadmin && <AdminCatalogFilter toast={toast} />}
      {activeTab === 'credits' && <AdminCredits canManage={canManageCredits} toast={toast} />}
      {activeTab === 'integrations' && <AdminIntegrations canManage={canManageIntegrations} toast={toast} />}
      {activeTab === 'api' && <AdminApi canManage={canManageApiKeys} toast={toast} />}

      {inviteOpen && rolesData && (
        <InviteUserModal
          roles={rolesData.roles}
          tenantId={isSuperadmin ? selectedOrgId : undefined}
          onClose={() => setInviteOpen(false)}
          onSaved={() => {
            reloadAll();
            toast('Invitación enviada.', 'success');
          }}
          toast={toast}
        />
      )}

      {editorOpen && rolesData && (
        <UserEditorModal
          user={editorUser}
          roles={rolesData.roles}
          modules={rolesData.modules}
          currentUserId={me?.id ?? ''}
          tenantId={isSuperadmin ? selectedOrgId : undefined}
          initialRoleId={editorInitialRole}
          onClose={() => {
            setEditorOpen(false);
            setEditorInitialRole(undefined);
          }}
          onSaved={(saved) => {
            toast(editorUser ? `Usuario ${saved.name} actualizado` : `Usuario ${saved.name} creado`, 'success');
            setEditorOpen(false);
            handleSaved();
          }}
        />
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Usuarios                                                            */
/* ------------------------------------------------------------------ */

function InviteUserModal({
  roles,
  tenantId,
  onClose,
  onSaved,
  toast,
}: {
  roles: RoleDef[];
  tenantId?: string;
  onClose: () => void;
  onSaved: () => void;
  toast: (message: string, kind?: 'success' | 'error' | 'info' | 'warning') => void;
}) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [roleId, setRoleId] = useState(roles.find((role) => role.id === 'vendedor')?.id ?? roles[0]?.id ?? 'vendedor');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [inviteUrl, setInviteUrl] = useState<string | null>(null);

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [onClose]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    if (name.trim().length < 2 || !email.trim()) {
      setError('Nombre y email son obligatorios.');
      return;
    }
    setSaving(true);
    try {
      const res = await api.post<{ user: AdminUser; devInviteUrl?: string }>('/admin/users/invite', {
        name: name.trim(),
        email: email.trim().toLowerCase(),
        roleId,
        ...(tenantId ? { tenantId } : {}),
      });
      onSaved();
      if (res.devInviteUrl) {
        setInviteUrl(res.devInviteUrl);
      } else {
        onClose();
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="dialog-overlay fixed inset-0 z-[75] flex items-start justify-center overflow-y-auto px-4 py-[10vh] backdrop-blur-sm" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div role="dialog" aria-modal="true" aria-label="Invitar usuario" className="animate-modal-in panel w-full max-w-md overflow-hidden">
        <div className="panel-header">
          <div className="flex items-center gap-3">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-signal/10 text-signal"><UserPlus className="h-4 w-4" /></span>
            <div>
              <div className="text-[11.5px] font-semibold text-signal">Administración de usuarios</div>
              <h2 className="mt-0.5 text-[14px] font-semibold text-mist-50">Invitar usuario</h2>
            </div>
          </div>
          <button type="button" className="btn btn-xs btn-ghost !px-1.5" onClick={onClose} aria-label="Cerrar"><X className="h-4 w-4" /></button>
        </div>
        {inviteUrl ? (
          <div className="space-y-3 p-4">
            <div className="rounded-lg border border-emerald-400/35 bg-emerald-400/[0.07] p-3 text-[11.5px] leading-relaxed text-emerald-200">
              Invitación creada. Como el correo SMTP no está configurado en este entorno, comparte este enlace de activación con el usuario:
            </div>
            <code className="block break-all rounded-md border border-line bg-abyss-925 px-3 py-2 font-mono text-[10.5px] text-mist-100">{inviteUrl}</code>
            <button type="button" className="btn btn-sm btn-primary w-full" onClick={() => { void navigator.clipboard.writeText(inviteUrl); toast('Enlace copiado', 'success'); }}>
              Copiar enlace de activación
            </button>
            <button type="button" className="btn btn-sm w-full" onClick={onClose}>Cerrar</button>
          </div>
        ) : (
          <form onSubmit={(event) => void submit(event)} className="space-y-3.5 p-4">
            <div>
              <label htmlFor="invite-name" className="label mb-1.5 block">Nombre completo</label>
              <input id="invite-name" className="input" value={name} onChange={(event) => setName(event.target.value)} placeholder="Ej.: Ana Torres" autoFocus />
            </div>
            <div>
              <label htmlFor="invite-email" className="label mb-1.5 block">Email</label>
              <input id="invite-email" type="email" className="input" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="ana@empresa.com" />
            </div>
            <div>
              <label htmlFor="invite-role" className="label mb-1.5 block">Rol</label>
              <select id="invite-role" className="input" value={roleId} onChange={(event) => setRoleId(event.target.value)}>
                {roles.map((role) => <option key={role.id} value={role.id}>{role.name}</option>)}
              </select>
            </div>
            {error && <div role="alert" className="rounded-md border border-rose-400/35 bg-rose-400/[0.08] px-3 py-2 text-[11.5px] text-rose-300">{error}</div>}
            <div className="flex justify-end gap-2 border-t border-line pt-3">
              <button type="button" className="btn btn-sm" onClick={onClose}>Cancelar</button>
              <button type="submit" className="btn btn-sm btn-primary" disabled={saving}>
                {saving ? <Spinner className="h-3.5 w-3.5" /> : <UserPlus className="h-3.5 w-3.5" />} Enviar invitación
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

function UsersSection({
  users,
  loading,
  error,
  reload,
  canManage,
  currentUserId,
  confirmDeleteId,
  setConfirmDeleteId,
  onCreate,
  onEdit,
  onToggleActive,
  onDelete,
  roleCount,
}: {
  users: AdminUser[];
  loading: boolean;
  error: string | null;
  reload: () => void;
  canManage: boolean;
  currentUserId: string;
  confirmDeleteId: string | null;
  setConfirmDeleteId: (id: string | null) => void;
  onCreate: () => void;
  onEdit: (user: AdminUser) => void;
  onToggleActive: (user: AdminUser) => void;
  onDelete: (user: AdminUser) => void;
  roleCount: number;
}) {
  if (loading && users.length === 0) return <LoadingBlock label="Cargando usuarios" />;
  if (error && users.length === 0) return <ErrorBlock message={error} onRetry={reload} />;

  const activeCount = users.filter((u) => u.active).length;
  const customCount = users.filter((u) => u.overrides.allow.length > 0 || u.overrides.deny.length > 0).length;

  return (
    <div className="space-y-4">
      {!canManage && (
        <div className="flex items-start gap-2 rounded-lg border border-line bg-abyss-925/50 px-3.5 py-2.5 text-[12px] text-mist-500">
          <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          Tu cuenta puede consultar usuarios y roles, pero no modificarlos. Solicita el permiso «Gestionar usuarios» a un
          administrador.
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard label="Usuarios totales" value={users.length} sub="cuentas registradas en la organización" icon={Users} tone="signal" />
        <StatCard label="Usuarios activos" value={activeCount} sub={`${users.length - activeCount} inactivos`} icon={Power} tone="default" />
        <StatCard label="Con permisos individuales" value={customCount} sub="overrides sobre el rol asignado" icon={ShieldCheck} tone="violet" />
        <StatCard label="Roles del sistema" value={roleCount || '—'} sub="esquema de acceso por rol" icon={Lock} tone="amber" />
      </div>

      <Panel noPadding>
        {error && users.length > 0 && (
          <div className="border-b border-line px-4 py-2 text-[11.5px] text-amber-soft">No se pudo refrescar: {error}</div>
        )}
        {users.length === 0 ? (
          <EmptyState
            icon={Users}
            title="Aún no hay usuarios"
            description="Crea la primera cuenta y asígnale un rol para que pueda acceder a la plataforma."
            action={
              canManage ? (
                <button type="button" className="btn btn-sm btn-primary" onClick={onCreate}>
                  <UserPlus className="h-3.5 w-3.5" /> Nuevo usuario
                </button>
              ) : undefined
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="table-shell">
              <thead>
                <tr>
                  <th>Usuario</th>
                  <th>Rol</th>
                  <th className="hidden md:table-cell">Permisos</th>
                  <th>Estado</th>
                  <th className="hidden lg:table-cell">Último acceso</th>
                  <th className="w-[140px] text-right">Acciones</th>
                </tr>
              </thead>
              <tbody>
                {users.map((user) => {
                  const isSelf = user.id === currentUserId;
                  const overrideCount = user.overrides.allow.length + user.overrides.deny.length;
                  return (
                    <tr key={user.id}>
                      <td className="max-w-[320px]">
                        <div className="flex items-center gap-2.5">
                          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-signal/12 text-[11px] font-semibold text-signal">
                            {initials(user.name)}
                          </span>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="truncate text-[12.5px] font-medium text-mist-50">{user.name}</span>
                              {isSelf && <Badge className="border-line-strong bg-abyss-700 text-mist-400">Tú</Badge>}
                            </div>
                            <div className="truncate text-[11px] text-mist-500">{user.email}</div>
                          </div>
                        </div>
                      </td>
                      <td>
                        <Badge className={roleBadgeClass(user.roleId)}>{user.roleName}</Badge>
                      </td>
                      <td className="hidden md:table-cell">
                        <div className="text-[11.5px] text-mist-300">
                          <span className="nums font-semibold text-mist-100">{user.permissions.length}</span> activos
                        </div>
                        {overrideCount > 0 && (
                          <div className="mt-0.5 text-[10.5px] text-mist-500">
                            {user.overrides.allow.length > 0 && `+${user.overrides.allow.length} añadidos`}
                            {user.overrides.allow.length > 0 && user.overrides.deny.length > 0 && ' · '}
                            {user.overrides.deny.length > 0 && `−${user.overrides.deny.length} revocados`}
                          </div>
                        )}
                      </td>
                      <td>
                        <Badge
                          className={
                            user.active
                              ? 'border-emerald-400/40 bg-emerald-400/10 text-emerald-300'
                              : 'border-rose-400/40 bg-rose-400/10 text-rose-300'
                          }
                          dot={user.active ? 'var(--chart-green)' : 'var(--chart-red)'}
                        >
                          {user.active ? 'Activo' : 'Inactivo'}
                        </Badge>
                      </td>
                      <td className="hidden whitespace-nowrap text-[11px] text-mist-400 lg:table-cell">
                        {user.lastLoginAt ? (
                          <span title={fmtDate(user.lastLoginAt, true)}>{timeAgo(user.lastLoginAt)}</span>
                        ) : (
                          <span className="text-mist-600">Nunca</span>
                        )}
                      </td>
                      <td>
                        <div className="flex items-center justify-end gap-0.5">
                          {canManage && (
                            <>
                              <button
                                type="button"
                                className="btn btn-xs btn-ghost !px-1.5"
                                title="Editar usuario y permisos"
                                onClick={() => onEdit(user)}
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                className="btn btn-xs btn-ghost !px-1.5"
                                title={user.active ? 'Desactivar usuario' : 'Activar usuario'}
                                disabled={isSelf && user.active}
                                onClick={() => onToggleActive(user)}
                              >
                                <Power className={cn('h-3.5 w-3.5', user.active ? 'text-pos' : 'text-mist-500')} />
                              </button>
                              {confirmDeleteId === user.id ? (
                                <>
                                  <button type="button" className="btn btn-xs btn-ghost" onClick={() => setConfirmDeleteId(null)}>
                                    No
                                  </button>
                                  <button type="button" className="btn btn-xs btn-danger" onClick={() => onDelete(user)}>
                                    Sí
                                  </button>
                                </>
                              ) : (
                                <button
                                  type="button"
                                  className="btn btn-xs btn-ghost !px-1.5 hover:text-rose-300"
                                  title={isSelf ? 'No puedes eliminar tu propia cuenta' : 'Eliminar usuario'}
                                  disabled={isSelf}
                                  onClick={() => setConfirmDeleteId(user.id)}
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <div className="border-t border-line px-4 py-3 text-[10.5px] leading-relaxed text-mist-500">
          Los permisos efectivos combinan el rol asignado con los ajustes individuales. El sistema impide eliminar o desactivar
          al último superadministrador activo y protege el rol Superadministrador.
        </div>
      </Panel>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Roles y permisos                                                    */
/* ------------------------------------------------------------------ */

function RolesSection({
  data,
  loading,
  error,
  reload,
  canManage,
  users,
  onSaved,
  toast,
}: {
  data: RolesResponse | null;
  loading: boolean;
  error: string | null;
  reload: () => void;
  canManage: boolean;
  users: AdminUser[];
  onSaved: (roles: RoleDef[]) => void;
  toast: (message: string, kind?: 'success' | 'error' | 'info' | 'warning') => void;
}) {
  const [selectedId, setSelectedId] = useState<string>('gerente');
  const [draft, setDraft] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);

  const roles = data?.roles ?? [];
  const modules = data?.modules ?? [];
  const selectedRole = roles.find((r) => r.id === selectedId) ?? roles[0] ?? null;
  const savedKey = selectedRole ? [...selectedRole.permissions].sort().join(',') : '';
  const draftKey = selectedRole ? [...draft].sort().join(',') : '';
  const dirty = Boolean(selectedRole) && savedKey !== draftKey;
  const locked = !selectedRole || Boolean(selectedRole.locked) || selectedRole.id === 'superadmin' || !canManage;

  useEffect(() => {
    if (selectedRole) setDraft(new Set(selectedRole.permissions));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedRole?.id, savedKey]);

  if (loading && !data) return <LoadingBlock label="Cargando roles y permisos" />;
  if (error && !data) return <ErrorBlock message={error} onRetry={reload} />;
  if (!data || !selectedRole) return <EmptyState icon={ShieldCheck} title="Sin datos de roles" />;

  const togglePermission = (key: string) => {
    if (locked) return;
    setDraft((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const setModulePermissions = (permissions: PermissionDef[], checked: boolean) => {
    if (locked) return;
    setDraft((prev) => {
      const next = new Set(prev);
      for (const permission of permissions) {
        if (checked) next.add(permission.key);
        else next.delete(permission.key);
      }
      return next;
    });
  };

  const handleSave = async () => {
    if (!selectedRole || locked) return;
    setSaving(true);
    try {
      const res = await api.patch<{ roles: RoleDef[] }>(`/admin/roles/${selectedRole.id}`, {
        permissions: [...draft],
      });
      toast(`Permisos del rol ${selectedRole.name} actualizados`, 'success');
      onSaved(res.roles);
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="grid gap-4 lg:grid-cols-[290px_minmax(0,1fr)]">
      <div className="space-y-2">
        {roles.map((role) => {
          const active = role.id === selectedRole.id;
          const userCount = users.filter((u) => u.roleId === role.id).length;
          return (
            <button
              key={role.id}
              type="button"
              onClick={() => setSelectedId(role.id)}
              className={cn(
                'block w-full rounded-lg border p-3.5 text-left transition-colors',
                active
                  ? 'border-signal/45 bg-signal/[0.07] shadow-[var(--shadow-card)]'
                  : 'border-line bg-abyss-800 hover:border-line-strong hover:bg-abyss-750/70',
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[13px] font-semibold text-mist-50">{role.name}</span>
                {role.locked ? (
                  <Badge className="border-line-strong bg-abyss-700 text-mist-400">
                    <Lock className="h-2.5 w-2.5" /> Fijo
                  </Badge>
                ) : (
                  <span className="nums text-[11px] text-mist-500">{role.permissions.length} permisos</span>
                )}
              </div>
              <p className="mt-1.5 text-[11.5px] leading-relaxed text-mist-500">{role.description}</p>
              <div className="mt-2 flex items-center justify-between text-[10.5px] text-mist-600">
                <span>
                  <span className="nums font-semibold text-mist-400">{userCount}</span> usuario(s) con este rol
                </span>
                {active && <span className="font-medium text-signal">Seleccionado</span>}
              </div>
            </button>
          );
        })}
        <div className="rounded-lg border border-line bg-abyss-925/50 p-3 text-[11px] leading-relaxed text-mist-500">
          Los permisos de un rol se aplican a todos sus usuarios, salvo que un administrador defina ajustes individuales
          (permitir o denegar) al editar un usuario.
        </div>
      </div>

      <Panel
        eyebrow="Matriz de permisos"
        title={`Rol: ${selectedRole.name}`}
        icon={ShieldCheck}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <span className="nums hidden text-[11px] text-mist-500 sm:inline">
              {draft.size} / {data.permissions.length} permisos
            </span>
            {!locked && (
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                disabled={!dirty || saving}
                onClick={() => setDraft(new Set(selectedRole.permissions))}
              >
                Descartar
              </button>
            )}
            <button
              type="button"
              className="btn btn-sm btn-primary"
              disabled={locked || !dirty || saving}
              onClick={() => void handleSave()}
            >
              {saving ? <Spinner className="h-3.5 w-3.5 text-white" /> : <Save className="h-3.5 w-3.5" />} Guardar cambios
            </button>
          </div>
        }
      >
        {selectedRole.locked && (
          <div className="mb-4 flex items-start gap-2 rounded-md border border-line bg-abyss-925/60 px-3 py-2.5 text-[11.5px] leading-relaxed text-mist-500">
            <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            El rol Superadministrador siempre conserva los {data.permissions.length} permisos y no puede modificarse. Los ajustes
            individuales tampoco pueden quitarle acceso.
          </div>
        )}
        {!canManage && !selectedRole.locked && (
          <div className="mb-4 flex items-start gap-2 rounded-md border border-line bg-abyss-925/60 px-3 py-2.5 text-[11.5px] leading-relaxed text-mist-500">
            <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            Tu cuenta puede consultar la matriz de permisos en modo lectura. Necesitas el permiso «Gestionar roles» para editarla.
          </div>
        )}

        <div className="space-y-5">
          {modules.map((group) => {
            const allChecked = group.permissions.every((p) => draft.has(p.key));
            const someChecked = group.permissions.some((p) => draft.has(p.key));
            return (
              <div key={group.module}>
                <div className="mb-2 flex items-center justify-between gap-2 border-b border-line pb-1.5">
                  <div className="flex items-center gap-2">
                    <span className="text-[12px] font-semibold text-mist-100">{group.module}</span>
                    <span className="nums text-[10.5px] text-mist-500">
                      {group.permissions.filter((p) => draft.has(p.key)).length}/{group.permissions.length}
                    </span>
                  </div>
                  {!locked && (
                    <button
                      type="button"
                      className="btn btn-xs btn-ghost"
                      onClick={() => setModulePermissions(group.permissions, !allChecked)}
                    >
                      {allChecked ? 'Quitar todos' : someChecked ? 'Marcar todos' : 'Marcar todos'}
                    </button>
                  )}
                </div>
                <div className="space-y-1">
                  {group.permissions.map((permission) => {
                    const checked = draft.has(permission.key);
                    return (
                      <label
                        key={permission.key}
                        className={cn(
                          'flex items-start gap-3 rounded-md border border-transparent px-2 py-2 transition-colors',
                          locked ? 'cursor-default' : 'cursor-pointer hover:bg-abyss-750/60',
                          checked && 'bg-signal/[0.035]',
                        )}
                      >
                        <input
                          type="checkbox"
                          className="mt-0.5 h-3.5 w-3.5 shrink-0 cursor-pointer accent-[var(--brand-bg)] disabled:cursor-not-allowed"
                          checked={checked}
                          disabled={locked}
                          onChange={() => togglePermission(permission.key)}
                        />
                        <span className="min-w-0 flex-1">
                          <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <span className="text-[12.5px] font-medium text-mist-100">{permission.label}</span>
                            <code className="rounded bg-abyss-925 px-1.5 py-0.5 text-[10px] text-mist-500">{permission.key}</code>
                          </span>
                          <span className="mt-0.5 block text-[11.5px] leading-snug text-mist-500">{permission.description}</span>
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </Panel>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Actividad / auditoría                                               */
/* ------------------------------------------------------------------ */

function AuditSection({
  items,
  loading,
  error,
  reload,
}: {
  items: AuditEntry[];
  loading: boolean;
  error: string | null;
  reload: () => void;
}) {
  if (loading && items.length === 0) return <LoadingBlock label="Cargando actividad" />;
  if (error && items.length === 0) return <ErrorBlock message={error} onRetry={reload} />;

  return (
    <Panel eyebrow="Auditoría" title="Registro de actividad" icon={Activity} noPadding>
      {items.length === 0 ? (
        <EmptyState icon={Activity} title="Sin actividad registrada" description="Los inicios de sesión y cambios de usuarios, roles y contraseñas aparecerán aquí." />
      ) : (
        <div className="max-h-[620px] overflow-auto">
          <table className="table-shell">
            <thead>
              <tr>
                <th className="w-[170px]">Fecha</th>
                <th className="w-[220px]">Usuario</th>
                <th className="w-[190px]">Acción</th>
                <th>Detalle</th>
              </tr>
            </thead>
            <tbody>
              {items.map((entry) => (
                <tr key={entry.id}>
                  <td className="whitespace-nowrap text-[11.5px] text-mist-400">
                    <span title={timeAgo(entry.at)}>{fmtDate(entry.at, true)}</span>
                  </td>
                  <td>
                    <div className="text-[12px] font-medium text-mist-100">{entry.userName}</div>
                    <div className="text-[10.5px] text-mist-500">{entry.userEmail}</div>
                  </td>
                  <td>
                    <Badge className={auditTone(entry.action)} title={entry.action}>
                      {AUDIT_LABELS[entry.action] ?? entry.action}
                    </Badge>
                  </td>
                  <td className="max-w-[460px] text-[12px] leading-snug text-mist-300">{entry.detail}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="border-t border-line px-4 py-3 text-[10.5px] leading-relaxed text-mist-500">
        Se conservan los últimos 500 eventos: accesos, intentos fallidos, cambios de contraseña, altas/bajas de usuarios y
        modificaciones de permisos de roles.
      </div>
    </Panel>
  );
}

/* ------------------------------------------------------------------ */
/* Modal de usuario (crear / editar)                                   */
/* ------------------------------------------------------------------ */

function UserEditorModal({
  user,
  roles,
  modules,
  currentUserId,
  tenantId,
  initialRoleId,
  onClose,
  onSaved,
}: {
  user: AdminUser | null;
  roles: RoleDef[];
  modules: Array<{ module: string; permissions: PermissionDef[] }>;
  currentUserId: string;
  tenantId?: string;
  initialRoleId?: string;
  onClose: () => void;
  onSaved: (user: AdminUser) => void;
}) {
  const isEdit = Boolean(user);
  const isSelf = Boolean(user && user.id === currentUserId);

  const [name, setName] = useState(user?.name ?? '');
  const [email, setEmail] = useState(user?.email ?? '');
  const [password, setPassword] = useState('');
  const [roleId, setRoleId] = useState(
    user?.roleId ??
      (initialRoleId && roles.some((role) => role.id === initialRoleId) ? initialRoleId : undefined) ??
      roles.find((r) => r.id === 'vendedor')?.id ??
      roles[0]?.id ??
      '',
  );
  const [active, setActive] = useState(user?.active ?? true);
  const [allow, setAllow] = useState<Set<string>>(new Set(user?.overrides.allow ?? []));
  const [deny, setDeny] = useState<Set<string>>(new Set(user?.overrides.deny ?? []));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const selectedRole = roles.find((r) => r.id === roleId) ?? null;
  const isSuperadmin = roleId === 'superadmin';
  const allPermissions = useMemo(() => modules.flatMap((m) => m.permissions.map((p) => p.key)), [modules]);
  const basePermissions = useMemo(() => {
    if (!selectedRole) return new Set<string>();
    return new Set(selectedRole.id === 'superadmin' ? allPermissions : selectedRole.permissions);
  }, [selectedRole, allPermissions]);

  const effectiveHas = (key: string) => {
    if (isSuperadmin) return true;
    if (deny.has(key)) return false;
    return basePermissions.has(key) || allow.has(key);
  };

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [onClose]);

  const setOverride = (key: string, state: 'inherit' | 'allow' | 'deny') => {
    if (isSuperadmin) return;
    setAllow((prev) => {
      const next = new Set(prev);
      if (state === 'allow') next.add(key);
      else next.delete(key);
      return next;
    });
    setDeny((prev) => {
      const next = new Set(prev);
      if (state === 'deny') next.add(key);
      else next.delete(key);
      return next;
    });
  };

  const handleRoleChange = (nextRoleId: string) => {
    setRoleId(nextRoleId);
    if (nextRoleId === 'superadmin') {
      setAllow(new Set());
      setDeny(new Set());
    }
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    if (name.trim().length < 2) {
      setError('Ingresa el nombre completo (mínimo 2 caracteres).');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError('Ingresa un email válido.');
      return;
    }
    if (!isEdit && password.length < 8) {
      setError('La contraseña debe tener al menos 8 caracteres.');
      return;
    }
    if (isEdit && password !== '' && password.length < 8) {
      setError('La nueva contraseña debe tener al menos 8 caracteres.');
      return;
    }
    if (isSelf && !active) {
      setError('No puedes desactivar tu propia cuenta mientras la estás usando.');
      return;
    }

    const payload: Record<string, unknown> = {
      name: name.trim(),
      email: email.trim().toLowerCase(),
      roleId,
      active,
      ...(!isEdit && tenantId ? { tenantId } : {}),
      overrides: isSuperadmin
        ? { allow: [], deny: [] }
        : { allow: [...allow], deny: [...deny].filter((k) => !allow.has(k)) },
    };
    if (password.trim() !== '') payload.password = password;

    setSaving(true);
    try {
      const res = isEdit && user
        ? await api.patch<{ user: AdminUser }>(`/admin/users/${user.id}`, payload)
        : await api.post<{ user: AdminUser }>('/admin/users', payload);
      onSaved(res.user);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="dialog-overlay fixed inset-0 z-[75] flex items-start justify-center overflow-y-auto px-4 py-[5vh] backdrop-blur-sm"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div role="dialog" aria-modal="true" aria-label={isEdit ? 'Editar usuario' : 'Nuevo usuario'} className="animate-modal-in panel w-full max-w-3xl overflow-hidden">
        <div className="panel-header">
          <div className="flex items-center gap-3">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-signal/10 text-signal">
              <UserPlus className="h-4 w-4" />
            </span>
            <div>
              <div className="text-[11.5px] font-semibold text-signal">Administración de usuarios</div>
              <h2 className="mt-0.5 text-[14.5px] font-semibold text-mist-50">{isEdit ? `Editar a ${user?.name}` : 'Nuevo usuario'}</h2>
            </div>
          </div>
          <button type="button" className="btn btn-xs btn-ghost !px-1.5" onClick={onClose} aria-label="Cerrar">
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={(event) => void handleSubmit(event)}>
          <div className="max-h-[68vh] space-y-5 overflow-y-auto p-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="label mb-1.5 block" htmlFor="user-name">Nombre completo</label>
                <input id="user-name" className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Ej.: Ana Torres" autoFocus />
              </div>
              <div>
                <label className="label mb-1.5 block" htmlFor="user-email">Email de acceso</label>
                <input id="user-email" type="email" className="input" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="ana@empresa.com" autoComplete="off" />
              </div>
              <div>
                <label className="label mb-1.5 block" htmlFor="user-password">{isEdit ? 'Nueva contraseña (opcional)' : 'Contraseña'}</label>
                <input
                  id="user-password"
                  type="password"
                  className="input"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={isEdit ? 'Dejar en blanco para mantener la actual' : 'Mínimo 8 caracteres'}
                  autoComplete="new-password"
                />
              </div>
              <div>
                <label className="label mb-1.5 block" htmlFor="user-role">Rol</label>
                <select id="user-role" className="input" value={roleId} onChange={(e) => handleRoleChange(e.target.value)}>
                  {roles.map((role) => (
                    <option key={role.id} value={role.id}>
                      {role.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-abyss-925/50 px-3.5 py-3">
              <div>
                <div className="text-[12.5px] font-medium text-mist-100">Estado de la cuenta</div>
                <div className="mt-0.5 text-[11.5px] text-mist-500">
                  {active ? 'La cuenta está activa y puede iniciar sesión.' : 'La cuenta está inactiva y no podrá iniciar sesión.'}
                  {isSelf && ' No puedes desactivar tu propia cuenta.'}
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={active}
                disabled={isSelf}
                onClick={() => setActive((prev) => !prev)}
                className={cn(
                  'relative h-5 w-9 shrink-0 rounded-full border transition-colors disabled:cursor-not-allowed disabled:opacity-50',
                  active ? 'border-signal/50 bg-signal/30' : 'border-line-strong bg-abyss-900',
                )}
                title={active ? 'Desactivar cuenta' : 'Activar cuenta'}
              >
                <span
                  className={cn(
                    'absolute top-0.5 h-3.5 w-3.5 rounded-full transition-transform',
                    active ? 'translate-x-[17px] bg-signal' : 'translate-x-0.5 bg-mist-500',
                  )}
                />
              </button>
            </div>

            <div>
              <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-[12.5px] font-semibold text-mist-100">Permisos individuales (overrides)</div>
                  <div className="mt-0.5 text-[11.5px] text-mist-500">
                    Hereda los permisos del rol «{selectedRole?.name ?? roleId}» y puedes añadir o revocar permisos concretos.
                  </div>
                </div>
                <div className="flex items-center gap-2 text-[10.5px] text-mist-500">
                  <span className="chip"><span className="h-1.5 w-1.5 rounded-full bg-pos" /> +{allow.size} añadidos</span>
                  <span className="chip"><span className="h-1.5 w-1.5 rounded-full bg-neg" /> −{deny.size} revocados</span>
                </div>
              </div>

              {isSuperadmin ? (
                <div className="flex items-start gap-2 rounded-md border border-line bg-abyss-925/60 px-3 py-2.5 text-[11.5px] leading-relaxed text-mist-500">
                  <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  El rol Superadministrador siempre dispone de todos los permisos; no admite overrides individuales.
                </div>
              ) : (
                <div className="max-h-[300px] space-y-3 overflow-y-auto rounded-lg border border-line bg-abyss-925/40 p-3">
                  {modules.map((group) => (
                    <div key={group.module}>
                      <div className="mb-1.5 text-[11px] font-semibold text-mist-400">{group.module}</div>
                      <div className="space-y-1">
                        {group.permissions.map((permission) => {
                          const state = deny.has(permission.key) ? 'deny' : allow.has(permission.key) ? 'allow' : 'inherit';
                          const effective = effectiveHas(permission.key);
                          return (
                            <div
                              key={permission.key}
                              className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-transparent px-1.5 py-1.5 hover:border-line hover:bg-abyss-800/60"
                            >
                              <div className="min-w-0 flex-1 basis-[260px]">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="text-[12px] text-mist-100">{permission.label}</span>
                                  <code className="rounded bg-abyss-900 px-1 py-0.5 text-[9.5px] text-mist-500">{permission.key}</code>
                                  <span
                                    className={cn(
                                      'rounded px-1.5 py-0.5 text-[9.5px] font-semibold',
                                      effective ? 'bg-emerald-400/10 text-emerald-300' : 'bg-abyss-700 text-mist-500',
                                    )}
                                  >
                                    {effective ? 'Permitido' : 'Denegado'}
                                  </span>
                                </div>
                              </div>
                              <div className="flex shrink-0 items-center overflow-hidden rounded-md border border-line bg-abyss-900">
                                {(
                                  [
                                    ['inherit', 'Rol'],
                                    ['allow', 'Permitir'],
                                    ['deny', 'Denegar'],
                                  ] as Array<['inherit' | 'allow' | 'deny', string]>
                                ).map(([value, label]) => (
                                  <button
                                    key={value}
                                    type="button"
                                    onClick={() => setOverride(permission.key, value)}
                                    className={cn(
                                      'px-2 py-1 text-[10.5px] font-medium transition-colors',
                                      state === value
                                        ? value === 'allow'
                                          ? 'bg-emerald-400/15 text-emerald-300'
                                          : value === 'deny'
                                            ? 'bg-rose-400/15 text-rose-300'
                                            : 'bg-abyss-700 text-mist-100'
                                        : 'text-mist-500 hover:bg-abyss-750 hover:text-mist-200',
                                    )}
                                  >
                                    {value !== 'inherit' && state === value && <Check className="mr-0.5 inline h-2.5 w-2.5" />}
                                    {label}
                                  </button>
                                ))}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {error && (
              <div role="alert" className="rounded-md border border-rose-400/35 bg-rose-400/[0.08] px-3 py-2.5 text-[12px] leading-relaxed text-rose-300">
                {error}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line bg-abyss-925/40 px-4 py-3">
            <button type="button" className="btn btn-sm" onClick={onClose}>Cancelar</button>
            <button type="submit" className="btn btn-sm btn-primary" disabled={saving}>
              {saving ? <Spinner className="h-3.5 w-3.5 text-white" /> : isEdit ? <Save className="h-3.5 w-3.5" /> : <UserPlus className="h-3.5 w-3.5" />}
              {isEdit ? 'Guardar cambios' : 'Crear usuario'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
