import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DATA_DIR } from './catalog.js';

/* ------------------------------------------------------------------ */
/* Cifrado en reposo de credenciales de conectores ERP                  */
/* ------------------------------------------------------------------ */

const SECRET_FILE = path.join(DATA_DIR, '.integration-secret');
let cachedKey: Buffer | null = null;

function getKey(): Buffer {
  if (cachedKey) return cachedKey;
  const envSecret = process.env.INTEGRATION_SECRET?.trim();
  if (envSecret) {
    cachedKey = crypto.createHash('sha256').update(envSecret).digest();
    return cachedKey;
  }
  try {
    if (fs.existsSync(SECRET_FILE)) {
      const raw = fs.readFileSync(SECRET_FILE, 'utf8').trim();
      const parsed = Buffer.from(raw, 'base64');
      if (parsed.length === 32) {
        cachedKey = parsed;
        return cachedKey;
      }
    }
  } catch {
    // se regenera
  }
  const generated = crypto.randomBytes(32);
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(SECRET_FILE, generated.toString('base64'), { mode: 0o600 });
  cachedKey = generated;
  return cachedKey;
}

export function encryptSecrets(secrets: Record<string, string>): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getKey(), iv);
  const plain = Buffer.from(JSON.stringify(secrets), 'utf8');
  const encrypted = Buffer.concat([cipher.update(plain), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1.${iv.toString('base64')}.${tag.toString('base64')}.${encrypted.toString('base64')}`;
}

export function decryptSecrets(payload: string | null | undefined): Record<string, string> {
  if (!payload) return {};
  try {
    const [version, ivB64, tagB64, dataB64] = payload.split('.');
    if (version !== 'v1' || !ivB64 || !tagB64 || !dataB64) return {};
    const decipher = crypto.createDecipheriv('aes-256-gcm', getKey(), Buffer.from(ivB64, 'base64'));
    decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
    const plain = Buffer.concat([decipher.update(Buffer.from(dataB64, 'base64')), decipher.final()]).toString('utf8');
    const parsed = JSON.parse(plain) as Record<string, unknown>;
    const result: Record<string, string> = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (typeof value === 'string') result[key] = value;
    }
    return result;
  } catch {
    return {};
  }
}
