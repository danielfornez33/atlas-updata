import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Save,
  ShieldCheck,
  ShoppingCart,
  UserCog,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import { cn, errorMessage, fmtDate, fmtInt } from '../lib/format';
import type { AdminTenant, Tenant, TenantLicense } from '../lib/types';
import { Badge, EmptyState, ErrorBlock, LoadingBlock, Panel, StatCard } from './ui';

interface OrgForm {
  name: string;
  slug: string;
  active: boolean;
  maxUsers: string;
  dailyCreditsPerUser: string;
  cartEnabled: boolean;
}

function defaultForm(suggested?: TenantLicense): OrgForm {
  return {
    name: '',
    slug: '',
    active: true,
    maxUsers: String(suggested?.maxUsers ?? 5),
    dailyCreditsPerUser: String(suggested?.dailyCreditsPerUser ?? 50),
    cartEnabled: false,
  };
}

function formFromTenant(tenant: AdminTenant): OrgForm {
  return {
    name: tenant.name,
    slug: tenant.slug,
    active: tenant.active,
    maxUsers: String(tenant.maxUsers),
    dailyCreditsPerUser: String(tenant.dailyCreditsPerUser),
    cartEnabled: tenant.cartEnabled,
  };
}

export function AdminOrganizations({
  tenants,
  loading,
  error,
  reload,
  suggestedLicense,
  toast,
  highlightedTenantId,
  onManageUsers,
}: {
  tenants: AdminTenant[];
  loading: boolean;
  error: string | null;
  reload: () => void;
  suggestedLicense?: TenantLicense;
  toast: (message: string, kind?: 'success' | 'error' | 'info' | 'warning') => void;
  highlightedTenantId?: string;
  onManageUsers: (tenantId: string, options?: { openNew?: boolean; roleId?: string }) => void;
}) {
  const [modal, setModal] = useState<{ mode: 'create' } | { mode: 'edit'; tenant: AdminTenant } | null>(null);
  const [form, setForm] = useState<OrgForm>(() => defaultForm(suggestedLicense));
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const totals = useMemo(() => {
    return {
      organizations: tenants.length,
      active: tenants.filter((tenant) => tenant.active).length,
      users: tenants.reduce((sum, tenant) => sum + (tenant.stats?.totalUsers ?? 0), 0),
      activeUsers: tenants.reduce((sum, tenant) => sum + (tenant.stats?.activeUsers ?? 0), 0),
    };
  }, [tenants]);

  useEffect(() => {
    if (!modal) return;
    const handler = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !saving) setModal(null);
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [modal, saving]);

  const openCreate = () => {
    setForm(defaultForm(suggestedLicense));
    setFormError(null);
    setModal({ mode: 'create' });
  };

  const openEdit = (tenant: AdminTenant) => {
    setForm(formFromTenant(tenant));
    setFormError(null);
    setModal({ mode: 'edit', tenant });
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);
    const name = form.name.trim();
    if (name.length < 2 || name.length > 80) {
      setFormError('El nombre de la organización debe tener entre 2 y 80 caracteres.');
      return;
    }
    const maxUsers = Number(form.maxUsers);
    if (!Number.isInteger(maxUsers) || maxUsers < 1 || maxUsers > 500) {
      setFormError('Los usuarios permitidos deben ser un entero entre 1 y 500.');
      return;
    }
    const dailyCreditsPerUser = Number(form.dailyCreditsPerUser);
    if (!Number.isInteger(dailyCreditsPerUser) || dailyCreditsPerUser < 1 || dailyCreditsPerUser > 10_000) {
      setFormError('Los créditos diarios por usuario deben ser un entero entre 1 y 10.000.');
      return;
    }
    const payload: Record<string, unknown> = {
      name,
      slug: form.slug.trim() || undefined,
      active: form.active,
      maxUsers,
      dailyCreditsPerUser,
      cartEnabled: form.cartEnabled,
    };
    setSaving(true);
    try {
      if (modal?.mode === 'edit') {
        await api.patch<{ tenant: Tenant }>(`/admin/tenants/${modal.tenant.id}`, payload);
        toast(`Organización «${name}» actualizada.`, 'success');
        setModal(null);
        await reload();
      } else {
        const response = await api.post<{ tenant: Tenant }>('/admin/tenants', payload);
        setModal(null);
        reload();
        if (response.tenant.active) {
          toast(`Organización «${response.tenant.name}» creada. Asigna ahora su primer gerente.`, 'success');
          onManageUsers(response.tenant.id, { openNew: true, roleId: 'gerente' });
        } else {
          toast(`Organización «${response.tenant.name}» creada inactiva. Actívala para asignar usuarios.`, 'info');
        }
      }
    } catch (err) {
      setFormError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  if (loading && tenants.length === 0) return <LoadingBlock label="Cargando organizaciones" />;
  if (error && tenants.length === 0) return <ErrorBlock message={error} onRetry={reload} />;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard label="Organizaciones" value={fmtInt(totals.organizations)} sub="empresas o droguerías creadas" icon={Building2} tone="signal" />
        <StatCard label="Organizaciones activas" value={fmtInt(totals.active)} sub={`${totals.organizations - totals.active} inactiva(s)`} icon={CheckCircle2} tone="default" />
        <StatCard label="Usuarios totales" value={fmtInt(totals.users)} sub="en todas las organizaciones" icon={Users} tone="violet" />
        <StatCard label="Usuarios activos" value={fmtInt(totals.activeUsers)} sub="con acceso vigente" icon={ShieldCheck} tone="amber" />
      </div>

      <Panel
        eyebrow="Jerarquía SaaS · Superadministrador → Organización → Gerente / Supervisor / Vendedores"
        title="Empresas y organizaciones"
        icon={Building2}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className="btn btn-xs btn-ghost" onClick={reload} disabled={loading}>
              <RefreshCw className={cn('h-3 w-3', loading && 'animate-spin')} /> Actualizar
            </button>
            <button type="button" className="btn btn-sm btn-primary" onClick={openCreate}>
              <Plus className="h-3.5 w-3.5" /> Nueva organización
            </button>
          </div>
        }
      >
        {error && (
          <div className="mb-3 rounded-lg border border-rose-400/35 bg-rose-400/10 px-3 py-2 text-[11.5px] text-rose-200">
            {error}
          </div>
        )}
        {tenants.length === 0 ? (
          <EmptyState
            icon={Building2}
            title="Aún no hay organizaciones"
            description="Crea la primera empresa o droguería para asignarle licencia, usuarios gerentes, supervisores y vendedores."
            action={
              <button type="button" className="btn btn-sm btn-primary" onClick={openCreate}>
                <Plus className="h-3.5 w-3.5" /> Nueva organización
              </button>
            }
          />
        ) : (
          <div className="grid gap-3 xl:grid-cols-2">
            {tenants.map((tenant) => {
              const stats = tenant.stats ?? { totalUsers: 0, activeUsers: 0, byRole: {} };
              const gerentes = stats.byRole.gerente ?? 0;
              const supervisores = stats.byRole.supervisor ?? 0;
              const vendedores = stats.byRole.vendedor ?? 0;
              const superadmins = stats.byRole.superadmin ?? 0;
              const isHighlighted = highlightedTenantId === tenant.id;
              return (
                <article
                  key={tenant.id}
                  className={cn(
                    'rounded-xl border bg-abyss-900/45 p-3.5',
                    isHighlighted ? 'border-signal/45 ring-1 ring-signal/20' : 'border-line',
                  )}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-signal/30 bg-signal/10 text-signal">
                          <Building2 className="h-4 w-4" />
                        </span>
                        <div className="min-w-0">
                          <h3 className="truncate text-[13.5px] font-semibold text-mist-50">{tenant.name}</h3>
                          <div className="mt-0.5 font-mono text-[10px] text-mist-500">
                            {tenant.slug} · {tenant.id}
                          </div>
                        </div>
                      </div>
                      <div className="mt-2 flex flex-wrap items-center gap-1.5">
                        <Badge
                          className={
                            tenant.active
                              ? 'border-emerald-400/40 bg-emerald-400/10 text-emerald-300'
                              : 'border-rose-400/40 bg-rose-400/10 text-rose-300'
                          }
                          dot={tenant.active ? 'var(--chart-green)' : 'var(--chart-red)'}
                        >
                          {tenant.active ? 'Activa' : 'Inactiva'}
                        </Badge>
                        <span className="chip">
                          <Users className="h-3 w-3 text-signal" /> {fmtInt(stats.activeUsers)} activo(s) de {fmtInt(stats.totalUsers)}
                        </span>
                        <span className="chip">
                          Licencia {fmtInt(tenant.maxUsers)} usuarios · {fmtInt(tenant.dailyCreditsPerUser)} créditos/día
                        </span>
                        <span className="chip">
                          <ShoppingCart className="h-3 w-3 text-amber" /> Carrito {tenant.cartEnabled ? 'activado' : 'desactivado'}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="mt-3 rounded-lg border border-line bg-abyss-925/50 p-2.5">
                    <div className="label mb-1.5 !text-[10px]">Jerarquía de la organización</div>
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                      <span className="rounded border border-violet-400/35 bg-violet-400/10 px-2 py-1 text-violet-200">
                        Superadmin {fmtInt(superadmins)}
                      </span>
                      <span className="text-mist-600">→</span>
                      <span className="rounded border border-signal/35 bg-signal/10 px-2 py-1 text-signal-bright">
                        Gerente {fmtInt(gerentes)}
                      </span>
                      <span className="text-mist-600">→</span>
                      <span className="rounded border border-sky-400/35 bg-sky-400/10 px-2 py-1 text-sky-200">
                        Supervisor {fmtInt(supervisores)}
                      </span>
                      <span className="text-mist-600">→</span>
                      <span className="rounded border border-emerald-400/35 bg-emerald-400/10 px-2 py-1 text-emerald-200">
                        Vendedores {fmtInt(vendedores)}
                      </span>
                    </div>
                    <div className="mt-1.5 text-[10px] text-mist-500">
                      Creada {fmtDate(tenant.createdAt)} · actualizada {fmtDate(tenant.updatedAt)}
                    </div>
                  </div>

                  <div className="mt-3 flex flex-wrap items-center gap-1.5">
                    <button type="button" className="btn btn-xs" onClick={() => openEdit(tenant)}>
                      <Pencil className="h-3 w-3" /> Editar organización
                    </button>
                    <button type="button" className="btn btn-xs" onClick={() => onManageUsers(tenant.id)}>
                      <UserCog className="h-3 w-3" /> Gestionar usuarios
                    </button>
                    <button
                      type="button"
                      className="btn btn-xs btn-ghost"
                      onClick={() => onManageUsers(tenant.id, { openNew: true, roleId: 'gerente' })}
                    >
                      <UserPlus className="h-3 w-3" /> Crear gerente
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
        <div className="mt-3 rounded-lg border border-line bg-abyss-925/40 px-3 py-2.5 text-[10.5px] leading-relaxed text-mist-500">
          El superadministrador crea la organización y define su licencia (usuarios permitidos y créditos diarios por usuario).
          Dentro de cada organización se crean las cuentas con rol <strong className="text-mist-300">Gerente</strong>,{' '}
          <strong className="text-mist-300">Supervisor</strong> o <strong className="text-mist-300">Vendedor</strong>. Los permisos
          finos se ajustan en «Roles y permisos» y la actividad queda auditada.
        </div>
      </Panel>

      {modal && (
        <div
          className="dialog-overlay fixed inset-0 z-[80] flex items-start justify-center overflow-y-auto px-4 py-[6vh] backdrop-blur-sm"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !saving) setModal(null);
          }}
        >
          <div role="dialog" aria-modal="true" aria-label={modal.mode === 'edit' ? 'Editar organización' : 'Nueva organización'} className="animate-modal-in panel w-full max-w-2xl overflow-hidden">
            <div className="panel-header">
              <div className="flex items-center gap-3">
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-signal/10 text-signal">
                  <Building2 className="h-4 w-4" />
                </span>
                <div>
                  <div className="text-[11.5px] font-semibold text-signal">Administración SaaS</div>
                  <h2 className="mt-0.5 text-[14.5px] font-semibold text-mist-50">
                    {modal.mode === 'edit' ? `Editar ${modal.tenant.name}` : 'Nueva organización'}
                  </h2>
                </div>
              </div>
              <button type="button" className="btn btn-xs btn-ghost !px-1.5" onClick={() => setModal(null)} disabled={saving} aria-label="Cerrar">
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={(event) => void submit(event)}>
              <div className="max-h-[68vh] space-y-4 overflow-y-auto p-4">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="label" htmlFor="org-name">Nombre de la empresa / organización</label>
                    <input
                      id="org-name"
                      className="input mt-1"
                      value={form.name}
                      onChange={(event) => setForm((prev) => ({ ...prev, name: event.target.value }))}
                      placeholder="Ej.: Droguería Andina, C.A."
                      autoFocus
                    />
                  </div>
                  <div>
                    <label className="label" htmlFor="org-slug">Identificador (slug)</label>
                    <input
                      id="org-slug"
                      className="input mt-1"
                      value={form.slug}
                      onChange={(event) => setForm((prev) => ({ ...prev, slug: event.target.value }))}
                      placeholder="Se genera desde el nombre si lo dejas vacío"
                    />
                    <div className="mt-1 text-[10.5px] text-mist-500">
                      Se usa en URLs, API y webhooks. Solo letras minúsculas, números y guiones.
                    </div>
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="label" htmlFor="org-max-users">Licencia · usuarios permitidos</label>
                    <input
                      id="org-max-users"
                      type="number"
                      min={1}
                      max={500}
                      step={1}
                      className="input mt-1"
                      value={form.maxUsers}
                      onChange={(event) => setForm((prev) => ({ ...prev, maxUsers: event.target.value }))}
                    />
                    <div className="mt-1 text-[10.5px] text-mist-500">
                      Incluye cuentas activas e invitaciones activas. Sugerido: {fmtInt(suggestedLicense?.maxUsers ?? 5)}.
                    </div>
                  </div>
                  <div>
                    <label className="label" htmlFor="org-daily-credits">Licencia · créditos diarios por usuario</label>
                    <input
                      id="org-daily-credits"
                      type="number"
                      min={1}
                      max={10000}
                      step={1}
                      className="input mt-1"
                      value={form.dailyCreditsPerUser}
                      onChange={(event) => setForm((prev) => ({ ...prev, dailyCreditsPerUser: event.target.value }))}
                    />
                    <div className="mt-1 text-[10.5px] text-mist-500">
                      Se renuevan cada día. Sugerido: {fmtInt(suggestedLicense?.dailyCreditsPerUser ?? 50)}.
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-abyss-925/50 px-3 py-2.5">
                  <div>
                    <div className="text-[12px] font-medium text-mist-100">Organización activa</div>
                    <div className="text-[10.5px] text-mist-500">Si se desactiva, sus usuarios no podrán iniciar sesión.</div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={form.active}
                    onClick={() => setForm((prev) => ({ ...prev, active: !prev.active }))}
                    className={cn(
                      'relative h-5 w-9 shrink-0 rounded-full border transition-colors',
                      form.active ? 'border-signal/50 bg-signal/30' : 'border-line-strong bg-abyss-900',
                    )}
                  >
                    <span
                      className={cn(
                        'absolute top-0.5 h-3.5 w-3.5 rounded-full transition-transform',
                        form.active ? 'translate-x-[17px] bg-signal' : 'translate-x-0.5 bg-mist-500',
                      )}
                    />
                  </button>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-abyss-925/50 px-3 py-2.5">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-[12px] font-medium text-mist-100">
                      <ShoppingCart className="h-3.5 w-3.5 text-amber" /> Carrito de pedidos y cotizaciones (opcional)
                    </div>
                    <div className="mt-0.5 text-[10.5px] leading-relaxed text-mist-500">
                      Si está desactivado, el módulo no se muestra ni se menciona para esta organización. Los documentos son
                      locales y no modifican el ERP.
                    </div>
                  </div>
                  <label className="flex shrink-0 cursor-pointer items-center gap-2 text-[11.5px] text-mist-200">
                    <input
                      type="checkbox"
                      className="h-4 w-4 accent-[var(--accent)]"
                      checked={form.cartEnabled}
                      onChange={(event) => setForm((prev) => ({ ...prev, cartEnabled: event.target.checked }))}
                    />
                    {form.cartEnabled ? 'Activado' : 'Desactivado'}
                  </label>
                </div>

                {modal.mode === 'create' && (
                  <div className="flex items-start gap-2 rounded-lg border border-signal/30 bg-signal/[0.06] px-3 py-2 text-[11px] leading-relaxed text-mist-300">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-signal" />
                    Al guardar, se abrirá automáticamente la creación del <strong>gerente inicial</strong> de esta organización.
                    Luego podrás agregar supervisores y vendedores desde la pestaña Usuarios.
                  </div>
                )}

                {formError && (
                  <div role="alert" className="rounded-md border border-rose-400/35 bg-rose-400/[0.08] px-3 py-2.5 text-[12px] text-rose-300">
                    {formError}
                  </div>
                )}
              </div>
              <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line bg-abyss-925/40 px-4 py-3">
                <button type="button" className="btn btn-sm" onClick={() => setModal(null)} disabled={saving}>
                  Cancelar
                </button>
                <button type="submit" className="btn btn-sm btn-primary" disabled={saving}>
                  {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                  {modal.mode === 'edit' ? 'Guardar cambios' : 'Crear organización'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
