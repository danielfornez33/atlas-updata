import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DATA_DIR } from './catalog.js';
import { HttpError } from './workspace.js';
import * as commerce from './commerce.js';
import { registerStore, saveRegistered } from './persistence.js';

/* ------------------------------------------------------------------ */
/* Facturación SaaS: suscripción, facturas y pagos manuales             */
/* ------------------------------------------------------------------ */

export type BillingMethod = 'pago_movil' | 'transferencia' | 'zelle' | 'efectivo' | 'otro';

export const BILLING_METHODS: Array<{ id: BillingMethod; label: string }> = [
  { id: 'pago_movil', label: 'Pago Móvil' },
  { id: 'transferencia', label: 'Transferencia bancaria' },
  { id: 'zelle', label: 'Zelle' },
  { id: 'efectivo', label: 'Efectivo' },
  { id: 'otro', label: 'Otro' },
];

const METHOD_IDS = new Set(BILLING_METHODS.map((method) => method.id));

export interface BillingSubscription {
  tenantId: string;
  planId: string;
  status: 'active' | 'trialing' | 'past_due' | 'canceled';
  autoRenew: boolean;
  startedAt: string;
  trialEndsAt: string | null;
  canceledAt: string | null;
  updatedAt: string;
}

export interface BillingInvoice {
  id: string;
  tenantId: string;
  number: string;
  planId: string;
  description: string;
  amountUsd: number;
  currency: 'USD';
  status: 'open' | 'paid' | 'void';
  issuedAt: string;
  dueAt: string;
  paidAt: string | null;
  paymentId: string | null;
  createdAt: string;
}

export interface BillingPayment {
  id: string;
  tenantId: string;
  invoiceId: string;
  invoiceNumber: string;
  planId: string;
  amountUsd: number;
  method: BillingMethod;
  reference: string;
  notes: string;
  status: 'pending' | 'approved' | 'rejected';
  reportedBy: string;
  reportedByName: string;
  reportedAt: string;
  reviewedBy: string | null;
  reviewedByName: string | null;
  reviewedAt: string | null;
  reviewNote: string;
}

interface TenantBilling {
  subscription: BillingSubscription;
  invoices: BillingInvoice[];
  payments: BillingPayment[];
}

interface BillingStore {
  tenants: Record<string, TenantBilling>;
}

const BILLING_FILE = path.join(DATA_DIR, 'billing.json');
const DUE_DAYS = 7;

function loadStore(): BillingStore {
  try {
    if (fs.existsSync(BILLING_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(BILLING_FILE, 'utf8')) as Partial<BillingStore>;
      return { tenants: parsed.tenants && typeof parsed.tenants === 'object' ? parsed.tenants : {} };
    }
  } catch (error) {
    console.warn('[billing] no se pudo leer billing.json:', (error as Error).message);
  }
  return { tenants: {} };
}

function normalizeStore(input: unknown): BillingStore {
  const parsed = input && typeof input === 'object' ? (input as Partial<BillingStore>) : {};
  return { tenants: parsed.tenants && typeof parsed.tenants === 'object' ? parsed.tenants : {} };
}

let store: BillingStore = loadStore();

registerStore('billing', {
  get: () => store,
  set: (data) => {
    store = normalizeStore(data);
  },
});

function persist(): void {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmp = `${BILLING_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(store, null, 2));
    fs.renameSync(tmp, BILLING_FILE);
    saveRegistered('billing');
  } catch (error) {
    console.warn('[billing] no se pudo guardar billing.json:', (error as Error).message);
  }
}

function nowIso(): string {
  return new Date().toISOString();
}

function addDays(days: number): string {
  return new Date(Date.now() + days * 86_400_000).toISOString();
}

function newId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
}

function freshSubscription(tenantId: string, planId: string): BillingSubscription {
  const now = nowIso();
  return {
    tenantId,
    planId,
    status: 'active',
    autoRenew: true,
    startedAt: now,
    trialEndsAt: null,
    canceledAt: null,
    updatedAt: now,
  };
}

function ensureTenant(tenantId: string): TenantBilling {
  let tenant = store.tenants[tenantId];
  if (!tenant) {
    const wallet = commerce.getWalletSummary('company', undefined, tenantId);
    tenant = {
      subscription: freshSubscription(tenantId, wallet.plan.id),
      invoices: [],
      payments: [],
    };
    store.tenants[tenantId] = tenant;
    persist();
  }
  return tenant;
}

function nextInvoiceNumber(tenantId: string, existing: BillingInvoice[]): string {
  const month = new Date().toISOString().slice(0, 7).replace('-', '');
  const seq = existing.filter((invoice) => invoice.tenantId === tenantId).length + 1;
  return `INV-${month}-${String(seq).padStart(4, '0')}`;
}

export interface PaymentInstruction {
  method: BillingMethod;
  label: string;
  currency: 'USD' | 'VES';
  configured: boolean;
  details: string[];
}

export function getPaymentInstructions(): PaymentInstruction[] {
  return [
    {
      method: 'pago_movil',
      label: 'Pago Móvil',
      currency: 'VES',
      configured: Boolean(process.env.BILLING_PAGO_MOVIL),
      details: (process.env.BILLING_PAGO_MOVIL || 'Configura BILLING_PAGO_MOVIL con banco, teléfono, RIF y titular.')
        .split('|')
        .map((line) => line.trim())
        .filter(Boolean),
    },
    {
      method: 'transferencia',
      label: 'Transferencia bancaria',
      currency: 'VES',
      configured: Boolean(process.env.BILLING_TRANSFERENCIA),
      details: (process.env.BILLING_TRANSFERENCIA || 'Configura BILLING_TRANSFERENCIA con banco, cuenta, RIF y titular.')
        .split('|')
        .map((line) => line.trim())
        .filter(Boolean),
    },
    {
      method: 'zelle',
      label: 'Zelle (USD)',
      currency: 'USD',
      configured: Boolean(process.env.BILLING_ZELLE),
      details: (process.env.BILLING_ZELLE || 'Configura BILLING_ZELLE con correo, titular y referencia requerida.')
        .split('|')
        .map((line) => line.trim())
        .filter(Boolean),
    },
  ];
}

export function getBillingSummary(tenantId: string) {
  const tenant = ensureTenant(tenantId);
  const wallet = commerce.getWalletSummary('company', undefined, tenantId);
  if (tenant.subscription.planId !== wallet.plan.id) {
    tenant.subscription.planId = wallet.plan.id;
    tenant.subscription.status = 'active';
    tenant.subscription.canceledAt = null;
    tenant.subscription.updatedAt = nowIso();
    persist();
  }
  return {
    tenantId,
    subscription: {
      ...tenant.subscription,
      plan: wallet.plan,
      period: wallet.period,
    },
    plans: commerce.getPlans(),
    invoices: tenant.invoices.slice().sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    payments: tenant.payments.slice().sort((a, b) => b.reportedAt.localeCompare(a.reportedAt)),
    instructions: getPaymentInstructions(),
    currency: 'USD' as const,
    stripeEnabled: Boolean((process.env.STRIPE_SECRET_KEY || '').trim()),
  };
}

export function requestPlanChange(
  tenantId: string,
  rawPlanId: unknown,
  actor: { name: string },
): { invoice: BillingInvoice; reused: boolean } {
  const planId = String(rawPlanId ?? '').trim();
  const plan = commerce.getPlan(planId);
  if (!plan) throw new HttpError(422, 'Plan inválido.');
  const tenant = ensureTenant(tenantId);
  const wallet = commerce.getWalletSummary('company', undefined, tenantId);
  const existingOpen = tenant.invoices.find((invoice) => invoice.status === 'open' && invoice.planId === plan.id);
  if (existingOpen) return { invoice: existingOpen, reused: true };
  const now = nowIso();
  const samePlan = wallet.plan.id === plan.id;
  const invoice: BillingInvoice = {
    id: newId('inv'),
    tenantId,
    number: nextInvoiceNumber(tenantId, tenant.invoices),
    planId: plan.id,
    description: samePlan
      ? `Renovación mensual · ${plan.name}`
      : `Cambio de plan a ${plan.name} (desde ${wallet.plan.name})`,
    amountUsd: plan.priceUsd,
    currency: 'USD',
    status: 'open',
    issuedAt: now,
    dueAt: addDays(DUE_DAYS),
    paidAt: null,
    paymentId: null,
    createdAt: now,
  };
  tenant.invoices.unshift(invoice);
  persist();
  void actor;
  return { invoice, reused: false };
}

export function reportPayment(
  tenantId: string,
  rawInvoiceId: unknown,
  input: Record<string, unknown>,
  actor: { id: string; name: string },
): { payment: BillingPayment; invoice: BillingInvoice } {
  const tenant = ensureTenant(tenantId);
  const invoiceId = String(rawInvoiceId ?? '').trim();
  const invoice = tenant.invoices.find((item) => item.id === invoiceId || item.number === invoiceId);
  if (!invoice) throw new HttpError(404, 'Factura no encontrada.');
  if (invoice.status !== 'open') throw new HttpError(409, 'La factura ya está pagada o anulada.');
  const method = String(input.method ?? '').trim() as BillingMethod;
  if (!METHOD_IDS.has(method)) throw new HttpError(422, 'Método de pago inválido.');
  const reference = String(input.reference ?? '').trim().slice(0, 100);
  if (reference.length < 3) throw new HttpError(422, 'Indica la referencia o número de confirmación del pago.');
  const notes = String(input.notes ?? '').trim().slice(0, 600);
  const pending = tenant.payments.find(
    (payment) => payment.invoiceId === invoice.id && payment.status === 'pending',
  );
  if (pending) throw new HttpError(409, 'Ya existe un pago pendiente de revisión para esta factura.');
  const now = nowIso();
  const payment: BillingPayment = {
    id: newId('pay'),
    tenantId,
    invoiceId: invoice.id,
    invoiceNumber: invoice.number,
    planId: invoice.planId,
    amountUsd: invoice.amountUsd,
    method,
    reference,
    notes,
    status: 'pending',
    reportedBy: actor.id,
    reportedByName: actor.name,
    reportedAt: now,
    reviewedBy: null,
    reviewedByName: null,
    reviewedAt: null,
    reviewNote: '',
  };
  tenant.payments.unshift(payment);
  persist();
  return { payment, invoice };
}

export function listPlatformPayments(filters: { tenantId?: string; status?: string } = {}) {
  const items: BillingPayment[] = [];
  for (const [tenantId, tenant] of Object.entries(store.tenants)) {
    if (filters.tenantId && tenantId !== filters.tenantId) continue;
    for (const payment of tenant.payments) {
      if (filters.status && filters.status !== 'all' && payment.status !== filters.status) continue;
      items.push(payment);
    }
  }
  return items.sort((a, b) => b.reportedAt.localeCompare(a.reportedAt));
}

export function approvePayment(paymentId: string, actor: { name: string }, note = '') {
  let found: { tenantId: string; tenant: TenantBilling; payment: BillingPayment } | null = null;
  for (const [tenantId, tenant] of Object.entries(store.tenants)) {
    const payment = tenant.payments.find((item) => item.id === paymentId);
    if (payment) {
      found = { tenantId, tenant, payment };
      break;
    }
  }
  if (!found) throw new HttpError(404, 'Pago no encontrado.');
  const { tenantId, tenant, payment } = found;
  if (payment.status !== 'pending') throw new HttpError(409, 'El pago ya fue revisado.');
  const invoice = tenant.invoices.find((item) => item.id === payment.invoiceId);
  if (!invoice) throw new HttpError(404, 'Factura asociada no encontrada.');
  const plan = commerce.getPlan(invoice.planId);
  if (!plan) throw new HttpError(422, 'El plan de la factura ya no existe.');
  const now = nowIso();
  payment.status = 'approved';
  payment.reviewedBy = 'platform';
  payment.reviewedByName = actor.name;
  payment.reviewedAt = now;
  payment.reviewNote = note.slice(0, 300);
  invoice.status = 'paid';
  invoice.paidAt = now;
  invoice.paymentId = payment.id;
  commerce.setWalletPlan('company', undefined, plan.id, actor.name, 'billing', tenantId);
  tenant.subscription.planId = plan.id;
  tenant.subscription.status = 'active';
  tenant.subscription.autoRenew = true;
  tenant.subscription.canceledAt = null;
  tenant.subscription.updatedAt = now;
  persist();
  const wallet = commerce.getWalletSummary('company', undefined, tenantId);
  return { payment, invoice, subscription: { ...tenant.subscription, plan: wallet.plan, period: wallet.period } };
}

export function rejectPayment(paymentId: string, actor: { name: string }, note = '') {
  let found: { tenant: TenantBilling; payment: BillingPayment } | null = null;
  for (const tenant of Object.values(store.tenants)) {
    const payment = tenant.payments.find((item) => item.id === paymentId);
    if (payment) {
      found = { tenant, payment };
      break;
    }
  }
  if (!found) throw new HttpError(404, 'Pago no encontrado.');
  if (found.payment.status !== 'pending') throw new HttpError(409, 'El pago ya fue revisado.');
  const now = nowIso();
  found.payment.status = 'rejected';
  found.payment.reviewedBy = 'platform';
  found.payment.reviewedByName = actor.name;
  found.payment.reviewedAt = now;
  found.payment.reviewNote = note.slice(0, 300);
  persist();
  return found.payment;
}

export function setAutoRenew(tenantId: string, enabled: boolean): BillingSubscription {
  const tenant = ensureTenant(tenantId);
  tenant.subscription.autoRenew = enabled;
  if (!enabled) {
    tenant.subscription.status = 'canceled';
    tenant.subscription.canceledAt = nowIso();
  } else {
    tenant.subscription.status = 'active';
    tenant.subscription.canceledAt = null;
  }
  tenant.subscription.updatedAt = nowIso();
  persist();
  return tenant.subscription;
}

export function voidInvoice(tenantId: string, invoiceId: string): BillingInvoice {
  const tenant = ensureTenant(tenantId);
  const invoice = tenant.invoices.find((item) => item.id === invoiceId || item.number === invoiceId);
  if (!invoice) throw new HttpError(404, 'Factura no encontrada.');
  if (invoice.status === 'paid') throw new HttpError(409, 'No se puede anular una factura pagada.');
  invoice.status = 'void';
  persist();
  return invoice;
}

export function markInvoicePaidExternally(
  tenantId: string,
  invoiceId: string,
  input: { method?: BillingMethod; reference: string; actorName: string; notes?: string },
) {
  const tenant = ensureTenant(tenantId);
  const invoice = tenant.invoices.find((item) => item.id === invoiceId || item.number === invoiceId);
  if (!invoice) throw new HttpError(404, 'Factura no encontrada.');
  if (invoice.status === 'paid') {
    const plan = commerce.getPlan(invoice.planId);
    return {
      alreadyPaid: true,
      payment: tenant.payments.find((item) => item.id === invoice.paymentId) ?? null,
      invoice,
      subscription: tenant.subscription,
      planName: plan?.name ?? invoice.planId,
    };
  }
  if (invoice.status === 'void') throw new HttpError(409, 'La factura está anulada.');
  const plan = commerce.getPlan(invoice.planId);
  if (!plan) throw new HttpError(422, 'El plan de la factura ya no existe.');
  const now = nowIso();
  const payment: BillingPayment = {
    id: newId('pay'),
    tenantId,
    invoiceId: invoice.id,
    invoiceNumber: invoice.number,
    planId: invoice.planId,
    amountUsd: invoice.amountUsd,
    method: input.method ?? 'otro',
    reference: input.reference.slice(0, 100),
    notes: (input.notes ?? '').slice(0, 600),
    status: 'approved',
    reportedBy: 'stripe',
    reportedByName: 'Stripe Checkout',
    reportedAt: now,
    reviewedBy: 'platform',
    reviewedByName: input.actorName,
    reviewedAt: now,
    reviewNote: 'Pago confirmado automáticamente por Stripe',
  };
  tenant.payments.unshift(payment);
  invoice.status = 'paid';
  invoice.paidAt = now;
  invoice.paymentId = payment.id;
  commerce.setWalletPlan('company', undefined, plan.id, input.actorName, 'billing', tenantId);
  tenant.subscription.planId = plan.id;
  tenant.subscription.status = 'active';
  tenant.subscription.autoRenew = true;
  tenant.subscription.canceledAt = null;
  tenant.subscription.updatedAt = now;
  persist();
  const wallet = commerce.getWalletSummary('company', undefined, tenantId);
  return {
    alreadyPaid: false,
    payment,
    invoice,
    subscription: { ...tenant.subscription, plan: wallet.plan, period: wallet.period },
    planName: plan.name,
  };
}
