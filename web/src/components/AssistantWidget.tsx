import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { useLocation } from 'react-router-dom';
import {
  AlertTriangle,
  Bot,
  Coins,
  Lightbulb,
  Loader2,
  RefreshCw,
  Send,
  Sparkles,
  Trash2,
  User,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { cn, errorMessage } from '../lib/format';
import type { AiChatResult, AiStatus } from '../lib/types';
import { MarkdownLite } from './MarkdownLite';

interface ChatMessage {
  id: number;
  role: 'user' | 'assistant';
  content: string;
  meta?: {
    provider: 'openrouter' | 'local';
    model: string;
    usedFallback: boolean;
    note: string | null;
    costUsd: number;
    totalTokens: number;
  };
}

const SUGGESTIONS_FULL = [
  '¿Cómo van las ventas este mes?',
  '¿Qué farmacias tienen más cartera vencida?',
  '¿Qué productos tienen stock bajo?',
  '¿Cuántos créditos quedan?',
];

const SUGGESTIONS_LIMITED = [
  '¿Cuántos créditos quedan?',
  '¿Cuánto cuesta revelar un contacto?',
  '¿A cuánto está el dólar BCV?',
];

function formatUsd(value: number): string {
  if (!Number.isFinite(value) || value === 0) return '$0';
  if (value < 0.01) return `$${value.toFixed(5).replace('.', ',')}`;
  return `$${value.toFixed(4).replace('.', ',')}`;
}

/**
 * Botón flotante del asistente IA en la esquina inferior derecha del panel.
 * Abre un chat superpuesto sin salir de la pantalla actual.
 */
export function AssistantWidget() {
  const { user, can } = useAuth();
  const location = useLocation();
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<AiStatus | null>(null);
  const [statusLoading, setStatusLoading] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const nextId = useRef(1);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const allowed = can('dashboard.view');
  const canSeeErp = can('crm.view_all');
  const suggestions = canSeeErp ? SUGGESTIONS_FULL : SUGGESTIONS_LIMITED;

  const loadStatus = useCallback(async () => {
    setStatusLoading(true);
    try {
      const next = await api.get<AiStatus>('/ai/status');
      setStatus(next);
      setStatusError(null);
    } catch (err) {
      setStatusError(errorMessage(err));
    } finally {
      setStatusLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open && !status && !statusLoading) void loadStatus();
  }, [open, status, statusLoading, loadStatus]);

  useEffect(() => {
    setOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!open) return;
    const handler = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => inputRef.current?.focus(), 120);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, sending]);

  const greeting = (() => {
    const firstName = user?.name?.split(/\s+/)[0] ?? '';
    return `Hola${firstName ? `, ${firstName}` : ''}. Soy el asistente de Updata. ${
      canSeeErp
        ? 'Puedo resumir ventas, cartera vencida, farmacias en riesgo, inventario, créditos y tasas BCV.'
        : 'Con tu rol puedo ayudarte con créditos, plan y tasas BCV.'
    } Pregúntame en lenguaje natural.`;
  })();

  const ask = async (rawQuestion?: string) => {
    const question = (rawQuestion ?? input).trim();
    if (!question || sending) return;
    setError(null);
    setInput('');
    const history = messages.slice(-6).map((message) => ({ role: message.role, content: message.content }));
    const userMessage: ChatMessage = { id: nextId.current++, role: 'user', content: question };
    setMessages((prev) => [...prev, userMessage]);
    setSending(true);
    try {
      const res = await api.post<AiChatResult>('/ai/chat', { question, history });
      setMessages((prev) => [
        ...prev,
        {
          id: nextId.current++,
          role: 'assistant',
          content: res.answer,
          meta: {
            provider: res.provider,
            model: res.model,
            usedFallback: res.usedFallback,
            note: res.note,
            costUsd: res.usage.estimatedCostUsd,
            totalTokens: res.usage.totalTokens,
          },
        },
      ]);
      setStatus((prev) => (prev ? { ...prev, usage: res.today } : prev));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSending(false);
    }
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void ask();
  };

  const clearConversation = () => {
    setMessages([]);
    setError(null);
    inputRef.current?.focus();
  };

  if (!allowed) return null;

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Abrir asistente IA"
        title="Asistente IA"
        className="fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] right-3 z-[44] flex h-12 w-12 items-center justify-center gap-2 rounded-full border border-signal/45 bg-abyss-900/95 text-mist-50 shadow-[var(--shadow-flyout)] backdrop-blur-xl transition-all hover:border-signal hover:bg-abyss-850 active:scale-95 sm:w-auto sm:justify-start sm:px-3.5 lg:bottom-5 lg:right-5"
      >
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-signal text-[#062004] shadow-[0_0_14px_rgba(76,232,41,0.35)]">
          <Sparkles className="h-4 w-4" strokeWidth={2} />
        </span>
        <span className="hidden text-[12px] font-semibold sm:inline">Asistente IA</span>
      </button>
    );
  }

  const maxChars = status?.limits.maxQuestionChars ?? 1200;
  const remaining = status?.usage.remaining.user ?? 0;
  const quotaExhausted = Boolean(status && status.usage.remaining.user <= 0);
  const localMode = Boolean(status && status.provider === 'local');

  return (
    <div
      role="dialog"
      aria-label="Asistente IA"
      className="fixed inset-x-2 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-[44] flex h-[min(72dvh,620px)] flex-col overflow-hidden rounded-2xl border border-line-strong bg-abyss-900/97 shadow-[var(--shadow-flyout)] backdrop-blur-xl lg:inset-x-auto lg:bottom-5 lg:right-5 lg:h-[min(660px,calc(100dvh-2.5rem))] lg:w-[420px]"
    >
      <header className="flex items-center justify-between gap-2 border-b border-line px-3.5 py-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-signal/12 text-signal">
            <Sparkles className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <div className="text-[13px] font-semibold tracking-[-0.01em] text-mist-50">Asistente IA</div>
            <div className="flex items-center gap-1.5 truncate text-[10px] text-mist-500">
              <span
                className={cn(
                  'inline-block h-1.5 w-1.5 shrink-0 rounded-full',
                  status?.provider === 'openrouter' ? 'bg-pos' : 'bg-sky-400',
                )}
              />
              <span className="truncate">{status?.modeLabel ?? 'Cargando estado…'}</span>
            </div>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {messages.length > 0 && (
            <button
              type="button"
              className="btn btn-xs btn-ghost !px-2"
              onClick={clearConversation}
              title="Limpiar conversación"
              aria-label="Limpiar conversación"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            className="btn btn-xs btn-ghost !px-2"
            onClick={() => setOpen(false)}
            aria-label="Cerrar asistente IA"
            title="Cerrar"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </header>

      {statusLoading && !status ? (
        <div className="flex flex-1 items-center justify-center gap-2 text-[12px] text-mist-500">
          <Loader2 className="h-4 w-4 animate-spin text-signal" /> Cargando asistente…
        </div>
      ) : statusError && !status ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 px-4 text-center">
          <AlertTriangle className="h-5 w-5 text-amber-300" />
          <div className="text-[12px] text-mist-300">{statusError}</div>
          <button type="button" className="btn btn-sm" onClick={() => void loadStatus()}>
            <RefreshCw className="h-3.5 w-3.5" /> Reintentar
          </button>
        </div>
      ) : (
        <>
          {localMode && (
            <div className="flex items-start gap-2 border-b border-line bg-sky-400/[0.05] px-3.5 py-2 text-[10.5px] leading-snug text-sky-200">
              <Lightbulb className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>
                Modo local sin costo. Para IA generativa económica agrega <code className="font-mono">OPENROUTER_API_KEY</code> en server/.env.
              </span>
            </div>
          )}

          <div ref={scrollRef} className="flex-1 space-y-3 overflow-y-auto px-3.5 py-3.5">
            <div className="flex items-start gap-2">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-signal/10 text-signal">
                <Sparkles className="h-3 w-3" />
              </span>
              <div className="max-w-[88%] rounded-xl rounded-tl-sm border border-line bg-abyss-925/70 px-3 py-2 text-[12px] leading-relaxed text-mist-200">
                {greeting}
              </div>
            </div>

            {messages.map((message) => {
              const isUser = message.role === 'user';
              return (
                <div key={message.id} className={cn('flex items-start gap-2', isUser && 'flex-row-reverse')}>
                  <span
                    className={cn(
                      'flex h-6 w-6 shrink-0 items-center justify-center rounded-md',
                      isUser ? 'bg-abyss-800 text-mist-400' : 'bg-signal/10 text-signal',
                    )}
                  >
                    {isUser ? <User className="h-3 w-3" /> : <Bot className="h-3 w-3" />}
                  </span>
                  <div className={cn('min-w-0 max-w-[88%]', isUser && 'flex flex-col items-end')}>
                    <div
                      className={cn(
                        'rounded-xl px-3 py-2 text-[12px] leading-relaxed',
                        isUser
                          ? 'whitespace-pre-wrap break-words rounded-tr-sm bg-signal/15 text-mist-50'
                          : 'rounded-tl-sm border border-line bg-abyss-925/70 text-mist-200',
                      )}
                    >
                      {isUser ? message.content : <MarkdownLite text={message.content} />}
                    </div>
                    {!isUser && message.meta && (
                      <div className="mt-1 px-1 text-[9.5px] leading-snug text-mist-600">
                        <span>
                          {message.meta.provider === 'openrouter'
                            ? `OpenRouter · ${message.meta.model} · ${message.meta.totalTokens} tokens · ${formatUsd(message.meta.costUsd)}`
                            : 'Modo local · sin costo'}
                        </span>
                        {message.meta.usedFallback && message.meta.note && (
                          <span className="mt-0.5 block text-amber-300/90">{message.meta.note}</span>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}

            {sending && (
              <div className="flex items-start gap-2">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-signal/10 text-signal">
                  <Loader2 className="h-3 w-3 animate-spin" />
                </span>
                <div className="rounded-xl rounded-tl-sm border border-line bg-abyss-925/70 px-3 py-2 text-[11.5px] text-mist-500">
                  Analizando los datos de tu organización…
                </div>
              </div>
            )}

            {messages.length === 0 && !sending && (
              <div className="border-t border-line pt-3">
                <div className="label mb-2">Prueba con una pregunta</div>
                <div className="flex flex-wrap gap-1.5">
                  {suggestions.map((suggestion) => (
                    <button
                      key={suggestion}
                      type="button"
                      className="rounded-full border border-line bg-abyss-925/60 px-2.5 py-1.5 text-left text-[11px] text-mist-300 transition-colors hover:border-signal/40 hover:bg-signal/[0.06] hover:text-mist-100"
                      onClick={() => void ask(suggestion)}
                    >
                      {suggestion}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="border-t border-line px-3 py-2.5">
            {error && (
              <div role="alert" className="mb-2 flex items-start gap-1.5 rounded-md border border-rose-400/35 bg-rose-400/[0.07] px-2.5 py-1.5 text-[10.5px] leading-snug text-rose-200">
                <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" /> {error}
              </div>
            )}
            <form onSubmit={submit} className="flex items-center gap-1.5">
              <input
                ref={inputRef}
                type="text"
                className="input flex-1 !min-h-10"
                value={input}
                onChange={(event) => setInput(event.target.value)}
                placeholder={quotaExhausted ? 'Límite diario alcanzado' : 'Pregunta sobre tus datos…'}
                maxLength={maxChars}
                disabled={sending || quotaExhausted}
                aria-label="Pregunta para el asistente"
              />
              <button
                type="submit"
                className="btn btn-primary shrink-0 !min-h-10 !px-3"
                disabled={sending || quotaExhausted || !input.trim()}
                aria-label="Enviar pregunta"
                title="Enviar"
              >
                {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              </button>
            </form>
            <div className="mt-1.5 flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[9.5px] text-mist-600">
              <span className="inline-flex items-center gap-1">
                <Coins className="h-2.5 w-2.5" />
                {status ? `${status.usage.user.requests}/${status.usage.limits.perUser} consultas hoy · ${formatUsd(status.usage.user.estimatedCostUsd)}` : '—'}
              </span>
              <span className={cn(quotaExhausted && 'text-amber-300')}>
                {quotaExhausted ? 'Se renueva mañana' : remaining <= 5 && status ? `Quedan ${remaining} hoy` : 'Datos protegidos'}
              </span>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
