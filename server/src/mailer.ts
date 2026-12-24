import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import nodemailer from 'nodemailer';
import { DATA_DIR } from './catalog.js';
import { registerStore, saveRegistered } from './persistence.js';

/* ------------------------------------------------------------------ */
/* Envío de correo transaccional: SMTP o bandeja local (outbox)         */
/* ------------------------------------------------------------------ */

export interface MailMessage {
  id: string;
  to: string;
  subject: string;
  text: string;
  html: string;
  createdAt: string;
  status: 'sent' | 'queued' | 'error';
  provider: 'smtp' | 'outbox';
  error?: string | null;
}

interface MailStore {
  outbox: MailMessage[];
}

const OUTBOX_FILE = path.join(DATA_DIR, 'mail_outbox.json');

function loadStore(): MailStore {
  try {
    if (fs.existsSync(OUTBOX_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(OUTBOX_FILE, 'utf8')) as Partial<MailStore>;
      return { outbox: Array.isArray(parsed.outbox) ? parsed.outbox : [] };
    }
  } catch (error) {
    console.warn('[mailer] no se pudo leer mail_outbox.json:', (error as Error).message);
  }
  return { outbox: [] };
}

let store: MailStore = loadStore();

registerStore('mail_outbox', {
  get: () => store,
  set: (data) => {
    const parsed = data && typeof data === 'object' ? (data as Partial<MailStore>) : {};
    store = { outbox: Array.isArray(parsed.outbox) ? parsed.outbox : [] };
  },
});

function persist(): void {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    store.outbox = store.outbox.slice(0, 150);
    const tmp = `${OUTBOX_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(store, null, 2));
    fs.renameSync(tmp, OUTBOX_FILE);
    saveRegistered('mail_outbox');
  } catch (error) {
    console.warn('[mailer] no se pudo guardar mail_outbox.json:', (error as Error).message);
  }
}

function smtpConfig() {
  const host = (process.env.SMTP_HOST || '').trim();
  if (!host) return null;
  const port = Number(process.env.SMTP_PORT || '587');
  const secure = process.env.SMTP_SECURE === 'true' || port === 465;
  const user = (process.env.SMTP_USER || '').trim();
  const pass = (process.env.SMTP_PASS || '').trim();
  return {
    host,
    port: Number.isFinite(port) && port > 0 ? port : 587,
    secure,
    auth: user ? { user, pass } : undefined,
  };
}

export function isMailConfigured(): boolean {
  return Boolean(smtpConfig());
}

export function mailFrom(): string {
  return (process.env.MAIL_FROM || 'Updata <no-reply@updata.local>').trim();
}

export function publicAppUrl(): string {
  const configured = (process.env.APP_PUBLIC_URL || process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (configured) return configured;
  const port = Number(process.env.PORT || 8787);
  return `http://localhost:${port}`;
}

function wrapHtml(subject: string, body: string): string {
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>${subject}</title></head>
<body style="margin:0;background:#f4f4f1;color:#242322;font-family:Segoe UI,Arial,sans-serif">
<div style="max-width:560px;margin:0 auto;padding:28px 16px">
<div style="font-size:20px;font-weight:800;color:#158007;margin-bottom:14px">Updata</div>
<div style="background:#ffffff;border:1px solid #e5e3e1;border-radius:10px;padding:22px;line-height:1.55;font-size:14px">${body}</div>
<p style="color:#85827e;font-size:11px;margin-top:16px">Updata · Datos, análisis y asesoría. Si no solicitaste este correo, puedes ignorarlo.</p>
</div></body></html>`;
}

export async function sendMail(input: { to: string; subject: string; text: string; html?: string }): Promise<MailMessage> {
  const now = new Date().toISOString();
  const html = input.html ?? wrapHtml(input.subject, `<p>${input.text.replace(/\n/g, '<br>')}</p>`);
  const message: MailMessage = {
    id: `mail_${crypto.randomBytes(6).toString('hex')}`,
    to: input.to.trim().toLowerCase().slice(0, 200),
    subject: input.subject.slice(0, 180),
    text: input.text.slice(0, 8000),
    html: html.slice(0, 20000),
    createdAt: now,
    status: 'queued',
    provider: 'outbox',
    error: null,
  };
  const cfg = smtpConfig();
  if (cfg) {
    try {
      const transporter = nodemailer.createTransport(cfg);
      await transporter.sendMail({ from: mailFrom(), to: message.to, subject: message.subject, text: message.text, html: message.html });
      message.status = 'sent';
      message.provider = 'smtp';
    } catch (error) {
      message.status = 'error';
      message.provider = 'smtp';
      message.error = (error instanceof Error ? error.message : 'Error SMTP').slice(0, 300);
      console.warn('[mailer] error SMTP:', message.error);
    }
  } else {
    console.log(`[mailer] correo en bandeja local (${message.to}): ${message.subject}`);
  }
  store.outbox.unshift(message);
  persist();
  return message;
}

export function listOutbox(limit = 50): Array<Omit<MailMessage, 'html' | 'text'> & { preview: string }> {
  return store.outbox.slice(0, Math.min(Math.max(1, limit), 150)).map(({ html: _html, text, ...rest }) => ({
    ...rest,
    preview: text.slice(0, 120),
  }));
}

export function mailStatus() {
  return {
    configured: isMailConfigured(),
    provider: isMailConfigured() ? 'smtp' : 'outbox',
    from: mailFrom(),
    appUrl: publicAppUrl(),
    outboxCount: store.outbox.length,
  };
}
