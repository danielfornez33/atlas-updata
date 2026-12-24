import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  Landmark,
  Loader2,
  Receipt,
  RefreshCw,
  Send,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { api } from '../lib/api';
import { useAsync } from '../lib/hooks';
import { useAuth } from '../context/AuthContext';
import { cn, errorMessage, fmtDate, timeAgo } from '../lib/format';
import type { BillingInvoice, BillingPayment, BillingSummary } from '../lib/types';
import { EmptyState, ErrorBlock, LoadingBlock, Panel, StatCard } from './ui';

function usd(value: number): string {
  return `$${new Intl.NumberFormat('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(value) || 0)}`;
}

const METHOD_LABELS: Record<string, string> = {
  pago_movil: 'Pago Móvil',
  transferencia: 'Transferencia',
  zelle: 'Zelle',
  efectivo: 'Efectivo',
  otro: 'Otro',
};

const INVOICE_STATUS: Record<string, string> = {
  open: 'Por pagar',
  paid: 'Pagada',
  void: 'Anulada',
};

const PAYMENT_STATUS: Record<string, string> = {
  pending: 'En revisión',
  approved: 'Aprobado',
  rejected: 'Rechazado',
};

export function AdminBilling({
  canManage,
  toast,
}: {
  canManage: boolean;
  toast: (message: string, kind?: 'success' | 'error' | 'info' | 'warning') => void;
}) {
  const { user } = useAuth();
  const isSuperadmin = user?.roleId === 'superadmin';
  const [selectedTenantId, setSelectedTenantId] = useState('');
  const state = useAsync<BillingSummary>(
    () => api.get<BillingSummary>('/billing/summary', selectedTenantId ? { tenantId: selectedTenantId } : undefined),
    [selectedTenantId],
  );
  const data = state.data;
  const [busy, setBusy] = useState<string | null>(null);
  const [reportInvoiceId, setReportInvoiceId] = useState('');
  const [method, setMethod] = useState('pago_movil');
  const [reference, setReference] = useState('');
  const [notes, setNotes] = useState('');
  const [reviewNote, setReviewNote] = useState('');
  const [payments, setPayments] = useState<BillingPayment[]>([]);
  const [paymentsLoading, setPaymentsLoading] = useState(false);
  const [platformOpen, setPlatformOpen] = useState(false);

  const currentTenantId = data?.tenantId || selectedTenantId || user?.tenantId || '';
  const openInvoices = useMemo(() => (data?.invoices ?? []).filter((invoice) => invoice.status === 'open'), [data?.invoices]);
  const activeInvoice = openInvoices.find((invoice) => invoice.id === reportInvoiceId) ?? openInvoices[0] ?? null;

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const checkout = params.get('checkout');
    if (!checkout) return;
    if (checkout === 'success') toast('Pago recibido. Stripe confirmará la factura en unos segundos.', 'success');
    if (checkout === 'cancel') toast('Pago con tarjeta cancelado.', 'info');
    params.delete('checkout');
    params.delete('invoice');
    const query = params.toString();
    window.history.replaceState({}, '', `${window.location.pathname}${query ? `?${query}` : ''}`);
  }, [toast]);

  const loadPlatformPayments = async () => {
    setPaymentsLoading(true);
    try {
      const res = await api.get<{ payments: BillingPayment[] }>('/admin/billing/payments', { status: 'all' });
      setPayments(res.payments);
    } catch (error) {
      toast(errorMessage(error), 'error');
    } finally {
      setPaymentsLoading(false);
    }
  };

  const togglePlatform = () => {
    const next = !platformOpen;
    setPlatformOpen(next);
    if (next) void loadPlatformPayments();
  };

  const copy = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast(`${label} copiado`, 'success');
    } catch {
      toast('No se pudo copiar automáticamente.', 'error');
    }
  };

  const changePlan = async (planId: string) => {
    if (!canManage) return;
    setBusy(`plan-${planId}`);
    try {
      const res = await api.post<{ invoice: BillingInvoice; reused: boolean; summary: BillingSummary }>('/billing/change-plan', {
        ...(currentTenantId ? { tenantId: currentTenantId } : {}),
        planId,
      });
      state.setData({ ...res.summary, tenant: data?.tenant, tenants: data?.tenants, methods: data?.methods ?? [] });
      setReportInvoiceId(res.invoice.id);
      toast(
        res.reused
          ? `Ya existe la factura ${res.invoice.number} pendiente por pagar.`
          : `Factura ${res.invoice.number} creada por ${usd(res.invoice.amountUsd)}.`,
        res.reused ? 'info' : 'success',
      );
    } catch (error) {
      toast(errorMessage(error), 'error');
    } finally {
      setBusy(null);
    }
  };

  const reportPayment = async () => {
    if (!activeInvoice) return;
    if (reference.trim().length < 3) {
      toast('Indica la referencia o número de confirmación del pago.', 'error');
      return;
    }
    setBusy('report');
    try {
      const res = await api.post<{ payment: BillingPayment; summary: BillingSummary }>(
        `/billing/invoices/${activeInvoice.id}/payments`,
        {
          ...(currentTenantId ? { tenantId: currentTenantId } : {}),
          method,
          reference: reference.trim(),
          notes: notes.trim(),
        },
      );
      state.setData({ ...res.summary, tenant: data?.tenant, tenants: data?.tenants, methods: data?.methods ?? [] });
      setReference('');
      setNotes('');
      toast('Pago reportado. Queda pendiente de revisión por la plataforma.', 'success');
    } catch (error) {
      toast(errorMessage(error), 'error');
    } finally {
      setBusy(null);
    }
  };

  const payWithStripe = async () => {
    if (!activeInvoice) return;
    setBusy('stripe');
    try {
      const res = await api.post<{ id: string; url: string; invoiceId: string }>(
        `/billing/invoices/${activeInvoice.id}/checkout-session`,
        { ...(currentTenantId ? { tenantId: currentTenantId } : {}) },
      );
      if (res.url) window.location.href = res.url;
    } catch (error) {
      toast(errorMessage(error), 'error');
      setBusy(null);
    }
  };

  const voidInvoice = async (invoice: BillingInvoice) => {
    if (!window.confirm(`¿Anular la factura ${invoice.number} por ${usd(invoice.amountUsd)}?`)) return;
    setBusy(`void-${invoice.id}`);
    try {
      const res = await api.post<{ invoice: BillingInvoice; summary: BillingSummary }>(`/billing/invoices/${invoice.id}/void`, {
        ...(currentTenantId ? { tenantId: currentTenantId } : {}),
      });
      state.setData({ ...res.summary, tenant: data?.tenant, tenants: data?.tenants, methods: data?.methods ?? [] });
      toast(`Factura ${invoice.number} anulada.`, 'success');
    } catch (error) {
      toast(errorMessage(error), 'error');
    } finally {
      setBusy(null);
    }
  };

  const setAutoRenew = async (autoRenew: boolean) => {
    if (!canManage) return;
    setBusy('autorenew');
    try {
      const res = await api.patch<{ summary: BillingSummary }>('/billing/subscription', {
        ...(currentTenantId ? { tenantId: currentTenantId } : {}),
        autoRenew,
      });
      state.setData({ ...res.summary, tenant: data?.tenant, tenants: data?.tenants, methods: data?.methods ?? [] });
      toast(autoRenew ? 'Renovación automática activada.' : 'Renovación automática cancelada.', 'success');
    } catch (error) {
      toast(errorMessage(error), 'error');
    } finally {
      setBusy(null);
    }
  };

  const reviewPayment = async (payment: BillingPayment, approve: boolean) => {
    if (!approve && !reviewNote.trim()) {
      toast('Escribe el motivo del rechazo.', 'error');
      return;
    }
    if (approve && !window.confirm(`¿Aprobar el pago de ${usd(payment.amountUsd)} de ${payment.tenantName ?? payment.tenantId}? Se activará el plan pagado.`)) return;
    setBusy(`review-${payment.id}`);
    try {
      await api.post(`/admin/billing/payments/${payment.id}/${approve ? 'approve' : 'reject'}`, { note: reviewNote.trim() });
      toast(approve ? 'Pago aprobado y plan activado.' : 'Pago rechazado.', approve ? 'success' : 'info');
      setReviewNote('');
      await loadPlatformPayments();
      state.reload();
    } catch (error) {
      toast(errorMessage(error), 'error');
    } finally {
      setBusy(null);
    }
  };

  if (state.loading && !data) return <LoadingBlock label="Cargando facturación" />;
  if (state.error && !data) return <ErrorBlock message={state.error} onRetry={state.reload} />;
  if (!data) return null;

  const subscription = data.subscription;
  const currentPlan = subscription.plan;
  const pendingPayments = payments.filter((payment) => payment.status === 'pending');

  return (
    <div className="space-y-4">
      <Panel
        title="Organización"
        eyebrow="Suscripción, facturas y pagos"
        icon={CreditCard}
        actions={
          <button type="button" className="btn btn-xs btn-ghost" onClick={() => state.reload()} disabled={state.loading}>
            <RefreshCw className={cn('h-3 w-3', state.loading && 'animate-spin')} /> Actualizar
          </button>
        }
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-[13px] font-semibold text-mist-50">{data.tenant?.name ?? 'Organización actual'}</div>
            <div className="mt-0.5 text-[11px] text-mist-500">
              Plan vigente: <strong className="text-mist-200">{currentPlan.name}</strong> · {usd(currentPlan.priceUsd)}/mes
              {subscription.autoRenew ? ' · renovación automática' : ' · no renueva automáticamente'}
            </div>
          </div>
          {isSuperadmin && (data.tenants?.length ?? 0) > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor="billing-tenant-select" className="text-[10.5px] font-medium text-mist-500">
                Organización
              </label>
              <select
                id="billing-tenant-select"
                className="input !w-auto !py-1.5 text-[11.5px]"
                value={selectedTenantId || data.tenantId}
                onChange={(event) => {
                  setSelectedTenantId(event.target.value);
                  setReportInvoiceId('');
                }}
              >
                {(data.tenants ?? []).map((tenant) => (
                  <option key={tenant.id} value={tenant.id} disabled={!tenant.active}>
                    {tenant.name}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      </Panel>

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard label="Plan actual" value={currentPlan.name} sub={`${usd(currentPlan.priceUsd)}/mes · ${currentPlan.monthlyCredits} créditos`} icon={CreditCard} tone="signal" />
        <StatCard label="Período actual" value={fmtDate(subscription.period.end)} sub={`Desde ${fmtDate(subscription.period.start)}`} icon={Clock} tone="default" />
        <StatCard label="Facturas abiertas" value={String(openInvoices.length)} sub={openInvoices.length ? `Total ${usd(openInvoices.reduce((sum, inv) => sum + inv.amountUsd, 0))}` : 'Sin saldos pendientes'} icon={Receipt} tone={openInvoices.length ? 'amber' : 'default'} />
        <StatCard label="Pagos pendientes" value={String(data.payments.filter((payment) => payment.status === 'pending').length)} sub={`${data.payments.length} pago(s) reportados`} icon={ShieldCheck} tone="default" />
      </div>

      {openInvoices.length > 0 && (
        <Panel title="Pago pendiente" eyebrow="Reporta tu pago para activar o renovar el plan" icon={Landmark} bodyClassName="space-y-4">
          <div className="grid gap-3 lg:grid-cols-2">
            <div className="rounded-lg border border-line bg-abyss-900/50 p-3.5">
              <label htmlFor="billing-invoice-select" className="label mb-1.5 block">
                Factura por pagar
              </label>
              <select
                id="billing-invoice-select"
                className="input mb-3"
                value={activeInvoice?.id ?? ''}
                onChange={(event) => setReportInvoiceId(event.target.value)}
              >
                {openInvoices.map((invoice) => (
                  <option key={invoice.id} value={invoice.id}>
                    {invoice.number} · {invoice.description} · {usd(invoice.amountUsd)}
                  </option>
                ))}
              </select>
              {activeInvoice && (
                <div className="space-y-1 text-[11.5px] text-mist-400">
                  <div><strong className="text-mist-100">{usd(activeInvoice.amountUsd)}</strong> · vence {fmtDate(activeInvoice.dueAt, true)}</div>
                  <div>{activeInvoice.description}</div>
                  {canManage && activeInvoice.status === 'open' && (
                    <button type="button" className="btn btn-xs btn-ghost mt-2 text-rose-300" onClick={() => void voidInvoice(activeInvoice)} disabled={busy !== null}>
                      Anular factura
                    </button>
                  )}
                </div>
              )}
            </div>
            <div className="rounded-lg border border-line bg-abyss-900/50 p-3.5">
              <div className="label mb-2">Datos para transferir / pagar</div>
              <div className="space-y-2.5">
                {data.instructions.map((instruction) => (
                  <div key={instruction.method} className="text-[11px] leading-snug">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-mist-200">{instruction.label}</span>
                      <span className="text-[10px] text-mist-500">{instruction.currency}</span>
                    </div>
                    {instruction.details.map((line, index) => (
                      <div key={index} className="mt-0.5 flex items-start justify-between gap-2 text-mist-400">
                        <span>{line}</span>
                        <button type="button" className="shrink-0 text-mist-500 hover:text-signal" onClick={() => void copy(line, 'Dato')} title="Copiar">
                          <Copy className="h-3 w-3" />
                        </button>
                      </div>
                    ))}
                    {!instruction.configured && (
                      <div className="mt-1 text-[10px] text-amber-300">Configura los datos reales en server/.env.</div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>

          {canManage && activeInvoice && (
            <div className="grid gap-3 rounded-lg border border-line bg-abyss-925/50 p-3.5 md:grid-cols-2">
              <div>
                <label htmlFor="billing-method" className="label mb-1.5 block">Método de pago utilizado</label>
                <select id="billing-method" className="input" value={method} onChange={(event) => setMethod(event.target.value)}>
                  {data.methods.map((item) => (
                    <option key={item.id} value={item.id}>{item.label}</option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="billing-reference" className="label mb-1.5 block">Referencia / confirmación <span className="text-rose-300">*</span></label>
                <input id="billing-reference" className="input" value={reference} onChange={(event) => setReference(event.target.value)} placeholder="Ej. 00451298 o REF-8821" maxLength={100} />
              </div>
              <div className="md:col-span-2">
                <label htmlFor="billing-notes" className="label mb-1.5 block">Notas (opcional)</label>
                <input id="billing-notes" className="input" value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Banco emisor, titular, último dígito, etc." maxLength={600} />
              </div>
              <div className="flex flex-wrap justify-end gap-2 md:col-span-2">
                {data.stripeEnabled && (
                  <button type="button" className="btn btn-sm" onClick={() => void payWithStripe()} disabled={busy !== null}>
                    {busy === 'stripe' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CreditCard className="h-3.5 w-3.5" />} Pagar con tarjeta (Stripe)
                  </button>
                )}
                <button type="button" className="btn btn-sm btn-primary" onClick={() => void reportPayment()} disabled={busy !== null || reference.trim().length < 3}>
                  {busy === 'report' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />} Reportar pago
                </button>
              </div>
            </div>
          )}
        </Panel>
      )}

      <Panel title="Planes y renovación" eyebrow="Cambia de plan o genera una factura de renovación" icon={CreditCard}>
        <div className="grid gap-3 lg:grid-cols-3">
          {data.plans.map((plan) => {
            const active = plan.id === currentPlan.id;
            return (
              <div key={plan.id} className={cn('rounded-xl border p-3.5', active ? 'border-signal/45 bg-signal/[0.06]' : 'border-line bg-abyss-900/40')}>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-[13px] font-semibold text-mist-50">{plan.name}</div>
                    <div className="text-[11px] text-mist-500">{plan.tagline}</div>
                  </div>
                  {active && <span className="chip shrink-0"><CheckCircle2 className="h-3 w-3 text-signal" /> Actual</span>}
                </div>
                <div className="mt-3 flex items-baseline gap-1">
                  <span className="text-[22px] font-semibold text-mist-50">{usd(plan.priceUsd)}</span>
                  <span className="text-[11px] text-mist-500">/mes</span>
                </div>
                <ul className="mt-2.5 space-y-1 text-[11px] leading-snug text-mist-400">
                  {plan.features.slice(0, 4).map((feature) => <li key={feature}>• {feature}</li>)}
                </ul>
                {canManage && (
                  <button
                    type="button"
                    className={cn('btn btn-sm mt-3 w-full !justify-center', active ? '' : 'btn-primary')}
                    onClick={() => void changePlan(plan.id)}
                    disabled={busy !== null}
                  >
                    {busy === `plan-${plan.id}` ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Receipt className="h-3.5 w-3.5" />}
                    {active ? 'Generar factura de renovación' : 'Cambiar a este plan'}
                  </button>
                )}
              </div>
            );
          })}
        </div>
        {canManage && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-abyss-925/50 px-3.5 py-2.5 text-[11px] text-mist-500">
            <span>Renovación automática: <strong className="text-mist-200">{subscription.autoRenew ? 'activada' : 'desactivada'}</strong></span>
            <button type="button" className="btn btn-xs" onClick={() => void setAutoRenew(!subscription.autoRenew)} disabled={busy !== null}>
              {subscription.autoRenew ? 'Cancelar renovación' : 'Activar renovación'}
            </button>
          </div>
        )}
      </Panel>

      <div className="grid gap-4 xl:grid-cols-2">
        <Panel title="Facturas" eyebrow="Historial de facturación" icon={Receipt} noPadding>
          {data.invoices.length === 0 ? (
            <EmptyState icon={Receipt} title="Sin facturas" description="Genera una factura al cambiar o renovar el plan." />
          ) : (
            <div className="divide-y divide-line">
              {data.invoices.slice(0, 12).map((invoice) => (
                <div key={invoice.id} className="flex flex-wrap items-start justify-between gap-2 px-3.5 py-2.5 text-[11.5px]">
                  <div className="min-w-0">
                    <div className="font-medium text-mist-100">{invoice.number} · {usd(invoice.amountUsd)}</div>
                    <div className="mt-0.5 text-[10.5px] text-mist-500">{invoice.description}</div>
                    <div className="mt-0.5 text-[10px] text-mist-600">Emitida {fmtDate(invoice.issuedAt, true)}{invoice.paidAt ? ` · pagada ${fmtDate(invoice.paidAt, true)}` : ` · vence ${fmtDate(invoice.dueAt)}`}</div>
                  </div>
                  <span className={cn('chip', invoice.status === 'paid' && 'border-emerald-400/30 text-emerald-300', invoice.status === 'open' && 'border-amber/30 text-amber-300')}>
                    {INVOICE_STATUS[invoice.status] ?? invoice.status}
                  </span>
                </div>
              ))}
            </div>
          )}
        </Panel>

        <Panel title="Pagos reportados" eyebrow="Historial de pagos de la organización" icon={Landmark} noPadding>
          {data.payments.length === 0 ? (
            <EmptyState icon={Landmark} title="Sin pagos reportados" description="Cuando reportes un pago aparecerá aquí con su estado." />
          ) : (
            <div className="divide-y divide-line">
              {data.payments.slice(0, 12).map((payment) => (
                <div key={payment.id} className="flex flex-wrap items-start justify-between gap-2 px-3.5 py-2.5 text-[11.5px]">
                  <div className="min-w-0">
                    <div className="font-medium text-mist-100">{usd(payment.amountUsd)} · {METHOD_LABELS[payment.method] ?? payment.method}</div>
                    <div className="mt-0.5 text-[10.5px] text-mist-400">Factura {payment.invoiceNumber} · ref. {payment.reference}</div>
                    <div className="mt-0.5 text-[10px] text-mist-600">Reportado {timeAgo(payment.reportedAt)} por {payment.reportedByName}{payment.reviewedByName ? ` · revisado por ${payment.reviewedByName}` : ''}{payment.reviewNote ? ` · ${payment.reviewNote}` : ''}</div>
                  </div>
                  <span className={cn('chip', payment.status === 'approved' && 'border-emerald-400/30 text-emerald-300', payment.status === 'pending' && 'border-amber/30 text-amber-300', payment.status === 'rejected' && 'border-rose-400/30 text-rose-300')}>
                    {PAYMENT_STATUS[payment.status] ?? payment.status}
                  </span>
                </div>
              ))}
            </div>
          )}
        </Panel>
      </div>

      {isSuperadmin && (
        <Panel
          title="Plataforma · revisión de pagos"
          eyebrow="Solo superadministrador"
          icon={ShieldCheck}
          actions={
            <button type="button" className="btn btn-sm" onClick={togglePlatform}>
              {platformOpen ? 'Ocultar pagos' : `Ver pagos (${pendingPayments.length || '…'})`}
            </button>
          }
          bodyClassName="space-y-3"
        >
          {!platformOpen ? (
            <p className="text-[11.5px] text-mist-500">Abre esta sección para aprobar o rechazar los pagos reportados por las organizaciones.</p>
          ) : paymentsLoading ? (
            <LoadingBlock label="Cargando pagos" />
          ) : payments.length === 0 ? (
            <p className="text-[11.5px] text-mist-500">No hay pagos reportados.</p>
          ) : (
            <div className="space-y-2.5">
              <div className="grid gap-2 md:grid-cols-[minmax(0,1fr)_200px]">
                <div className="text-[11px] text-mist-500">
                  Pendientes: <strong className="text-amber-300">{pendingPayments.length}</strong> · Total: {payments.length}
                </div>
                <input className="input" placeholder="Nota para aprobar/rechazar (opcional)" value={reviewNote} onChange={(event) => setReviewNote(event.target.value)} maxLength={300} />
              </div>
              {payments.slice(0, 30).map((payment) => (
                <div key={payment.id} className="rounded-lg border border-line bg-abyss-900/40 px-3.5 py-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[12px] font-semibold text-mist-50">{payment.tenantName ?? payment.tenantId}</span>
                        <span className={cn('chip', payment.status === 'pending' && 'border-amber/30 text-amber-300', payment.status === 'approved' && 'border-emerald-400/30 text-emerald-300', payment.status === 'rejected' && 'border-rose-400/30 text-rose-300')}>
                          {PAYMENT_STATUS[payment.status] ?? payment.status}
                        </span>
                      </div>
                      <div className="mt-1 text-[11.5px] text-mist-300">{usd(payment.amountUsd)} · {METHOD_LABELS[payment.method] ?? payment.method} · ref. {payment.reference}</div>
                      <div className="mt-0.5 text-[10.5px] text-mist-500">Factura {payment.invoiceNumber} · reportado {timeAgo(payment.reportedAt)} por {payment.reportedByName}</div>
                      {payment.notes && <div className="mt-1 text-[10.5px] text-mist-400">Nota: {payment.notes}</div>}
                      {payment.reviewedByName && <div className="mt-0.5 text-[10px] text-mist-600">Revisado por {payment.reviewedByName}{payment.reviewNote ? ` · ${payment.reviewNote}` : ''}</div>}
                    </div>
                    {payment.status === 'pending' && (
                      <div className="flex shrink-0 gap-1.5">
                        <button type="button" className="btn btn-xs btn-primary" onClick={() => void reviewPayment(payment, true)} disabled={busy !== null}>
                          {busy === `review-${payment.id}` ? <Loader2 className="h-3 w-3 animate-spin" /> : <CheckCircle2 className="h-3 w-3" />} Aprobar
                        </button>
                        <button type="button" className="btn btn-xs btn-danger" onClick={() => void reviewPayment(payment, false)} disabled={busy !== null}>
                          <XCircle className="h-3 w-3" /> Rechazar
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Panel>
      )}
    </div>
  );
}
