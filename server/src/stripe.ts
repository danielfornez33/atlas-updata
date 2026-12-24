import crypto from 'node:crypto';
import { HttpError } from './workspace.js';
import type { BillingInvoice } from './billing.js';

/* ------------------------------------------------------------------ */
/* Pagos con tarjeta vía Stripe Checkout (opcional por variables .env)  */
/* ------------------------------------------------------------------ */

export function isStripeConfigured(): boolean {
  return Boolean((process.env.STRIPE_SECRET_KEY || '').trim());
}

function stripeBaseUrl(): string {
  return ((process.env.STRIPE_API_BASE || '').trim() || 'https://api.stripe.com').replace(/\/+$/, '');
}

function appUrl(): string {
  return ((process.env.APP_PUBLIC_URL || process.env.APP_URL || '').trim() || 'http://localhost:8787').replace(/\/+$/, '');
}

export async function createStripeCheckoutSession(input: {
  tenantId: string;
  tenantName: string;
  invoice: BillingInvoice;
}): Promise<{ id: string; url: string }> {
  const secret = (process.env.STRIPE_SECRET_KEY || '').trim();
  if (!secret) throw new HttpError(503, 'Stripe no está configurado. Define STRIPE_SECRET_KEY en server/.env.');
  if (input.invoice.status !== 'open') throw new HttpError(409, 'La factura no está pendiente de pago.');
  const amountCents = Math.round(input.invoice.amountUsd * 100);
  if (amountCents <= 0) throw new HttpError(422, 'La factura no tiene un monto válido.');

  const successUrl = `${appUrl()}/admin?tab=billing&checkout=success&invoice=${encodeURIComponent(input.invoice.id)}`;
  const cancelUrl = `${appUrl()}/admin?tab=billing&checkout=cancel`;
  const form = new URLSearchParams();
  form.set('mode', 'payment');
  form.set('success_url', successUrl);
  form.set('cancel_url', cancelUrl);
  form.set('client_reference_id', input.invoice.id);
  form.set('line_items[0][quantity]', '1');
  form.set('line_items[0][price_data][currency]', 'usd');
  form.set('line_items[0][price_data][unit_amount]', String(amountCents));
  form.set('line_items[0][price_data][product_data][name]', `Updata · ${input.invoice.description}`.slice(0, 120));
  form.set('metadata[tenantId]', input.tenantId);
  form.set('metadata[tenantName]', input.tenantName.slice(0, 120));
  form.set('metadata[invoiceId]', input.invoice.id);
  form.set('metadata[planId]', input.invoice.planId);

  let response: Response;
  try {
    response = await fetch(`${stripeBaseUrl()}/v1/checkout/sessions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${secret}`,
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
      },
      body: form.toString(),
      signal: AbortSignal.timeout(20_000),
    });
  } catch (error) {
    throw new HttpError(502, `No se pudo conectar con Stripe: ${error instanceof Error ? error.message : 'error de red'}`);
  }
  const raw = await response.text();
  let body: Record<string, unknown> = {};
  try {
    body = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
  } catch {
    body = {};
  }
  if (!response.ok) {
    const err = body.error && typeof body.error === 'object' ? (body.error as Record<string, unknown>) : {};
    const message = typeof err.message === 'string' ? err.message : raw.slice(0, 200) || `HTTP ${response.status}`;
    throw new HttpError(502, `Stripe rechazó la sesión de pago: ${message.slice(0, 240)}`);
  }
  const id = typeof body.id === 'string' ? body.id : '';
  const url = typeof body.url === 'string' ? body.url : '';
  if (!id || !url) throw new HttpError(502, 'Stripe no devolvió la URL de pago.');
  return { id, url };
}

export function verifyStripeSignature(rawBody: string, signatureHeader: string, secret: string, toleranceSec = 300): boolean {
  if (!secret || !signatureHeader) return false;
  const parts = signatureHeader.split(',').map((part) => part.trim());
  const timestamp = parts.find((part) => part.startsWith('t='))?.slice(2);
  const signatures = parts.filter((part) => part.startsWith('v1=')).map((part) => part.slice(3));
  if (!timestamp || !signatures.length) return false;
  const ts = Number(timestamp);
  if (!Number.isFinite(ts)) return false;
  if (Math.abs(Date.now() / 1000 - ts) > toleranceSec) return false;
  const expected = crypto.createHmac('sha256', secret).update(`${timestamp}.${rawBody}`).digest('hex');
  for (const signature of signatures) {
    try {
      const expectedBuf = Buffer.from(expected, 'hex');
      const providedBuf = Buffer.from(signature, 'hex');
      if (expectedBuf.length === providedBuf.length && crypto.timingSafeEqual(expectedBuf, providedBuf)) return true;
    } catch {
      // firma inválida
    }
  }
  return false;
}
