import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './catalog.js';
import { registerStore, saveRegistered } from './persistence.js';

/* ------------------------------------------------------------------ */
/* Historial de conversaciones del asistente IA por usuario y tenant   */
/* ------------------------------------------------------------------ */

export interface AiChatEntry {
  role: 'user' | 'assistant';
  content: string;
  createdAt: string;
  provider?: 'openrouter' | 'local';
  model?: string;
}

interface ConversationRecord {
  tenantId: string;
  userId: string;
  messages: AiChatEntry[];
  updatedAt: string;
}

interface AiChatStore {
  conversations: Record<string, ConversationRecord>;
}

const CHATS_FILE = path.join(DATA_DIR, 'ai_chats.json');
const MAX_MESSAGES = 40;

function normalizeStore(input: unknown): AiChatStore {
  const parsed = input && typeof input === 'object' ? (input as Partial<AiChatStore>) : {};
  return { conversations: parsed.conversations && typeof parsed.conversations === 'object' ? parsed.conversations : {} };
}

function loadStore(): AiChatStore {
  try {
    if (fs.existsSync(CHATS_FILE)) {
      return normalizeStore(JSON.parse(fs.readFileSync(CHATS_FILE, 'utf8')));
    }
  } catch (error) {
    console.warn('[ai] no se pudo leer ai_chats.json:', (error as Error).message);
  }
  return { conversations: {} };
}

let store: AiChatStore = loadStore();

registerStore('ai_chats', {
  get: () => store,
  set: (data) => {
    store = normalizeStore(data);
  },
});

function persist(): void {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmp = `${CHATS_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(store, null, 2));
    fs.renameSync(tmp, CHATS_FILE);
    saveRegistered('ai_chats');
  } catch (error) {
    console.warn('[ai] no se pudo guardar ai_chats.json:', (error as Error).message);
  }
}

function conversationKey(tenantId: string, userId: string): string {
  return `${tenantId}:${userId}`;
}

export function getAiHistory(tenantId: string, userId: string): AiChatEntry[] {
  return store.conversations[conversationKey(tenantId, userId)]?.messages.slice(-MAX_MESSAGES) ?? [];
}

export function appendAiExchange(input: {
  tenantId: string;
  userId: string;
  question: string;
  answer: string;
  provider: 'openrouter' | 'local';
  model: string;
}): void {
  const key = conversationKey(input.tenantId, input.userId);
  const record = store.conversations[key] ?? {
    tenantId: input.tenantId,
    userId: input.userId,
    messages: [],
    updatedAt: new Date().toISOString(),
  };
  const now = new Date().toISOString();
  record.messages.push(
    { role: 'user', content: input.question.slice(0, 1500), createdAt: now },
    { role: 'assistant', content: input.answer.slice(0, 8000), createdAt: now, provider: input.provider, model: input.model },
  );
  record.messages = record.messages.slice(-MAX_MESSAGES);
  record.updatedAt = now;
  store.conversations[key] = record;
  persist();
}

export function clearAiHistory(tenantId: string, userId: string): void {
  const key = conversationKey(tenantId, userId);
  if (!store.conversations[key]) return;
  delete store.conversations[key];
  persist();
}
