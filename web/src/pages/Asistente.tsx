import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Bot,
  Coins,
  Cpu,
  Lightbulb,
  Loader2,
  RefreshCw,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  User,
} from 'lucide-react';
import { api } from '../lib/api';
import { useAsync } from '../lib/hooks';
import { useAuth } from '../context/AuthContext';
import { cn, errorMessage } from '../lib/format';
import type { AiChatResult, AiStatus } from '../lib/types';
import { ErrorBlock, LoadingBlock, Panel, StatCard } from '../components/ui';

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
  '¿Qué productos tienen stock bajo o están por vencer?',
  '¿Cuántos créditos nos quedan y cuánto cuesta revelar un contacto?',
  '¿A cuánto está el dólar y el euro BCV?',
];

const SUGGESTIONS_LIMITED = [
  '¿Cuántos créditos nos quedan?',
  '¿Cuánto cuesta revelar un contacto?',
  '¿A cuánto está el dólar y el euro BCV?',
  '¿Qué puedes responder con mi rol?',
];

function formatUsd(value: number): string {
  if (!Number.isFinite(value) || value === 0) return '$0,00000';
  if (value < 0.01) return `$${value.toFixed(5).replace('.', ',')}`;
  return `$${value.toFixed(4).replace('.', ',')}`;
}

export default function AsistentePage() {
  const { user, can } = useAuth();
  const statusState = useAsync<AiStatus>(() => api.get<AiStatus>('/ai/status'), []);
  const status = statusState.data;
  const canSeeErp = can('crm.view_all');
  const suggestions = canSeeErp ? SUGGESTIONS_FULL : SUGGESTIONS_LIMITED;

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const nextId = useRef(1);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, sending]);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const greeting = useMemo(() => {
    const firstName = user?.name?.split(/\s+/)[0] ?? '';
    const access = canSeeErp
      ? 'Puedo resumir ventas, cobranza, cartera vencida, farmacias en riesgo, inventario, créditos y tasas BCV.'
      : 'Con tu rol puedo ayudarte con créditos, plan y tasas BCV.';
    return `Hola${firstName ? `, ${firstName}` : ''}. Soy el asistente de Updata. ${access} Pregúntame en lenguaje natural.`;
  }, [user?.name, canSeeErp]);

  const ask = async (rawQuestion?: string) => {
    const question = (rawQuestion ?? input).trim();
    if (!question || sending) return;
    setError(null);
    setInput('');
    const history = messages
      .slice(-Math.max(0, status?.limits.maxHistoryMessages ?? 6))
      .map((message) => ({ role: message.role, content: message.content }));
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
      statusState.setData((prev) => (prev ? { ...prev, usage: res.today } : prev));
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

  if (statusState.loading && !status) return <LoadingBlock label="Cargando asistente" />;
  if (statusState.error && !status) return <ErrorBlock message={statusState.error} onRetry={statusState.reload} />;
  if (!status) return null;

  const maxChars = status.limits.maxQuestionChars;
  const remaining = status.usage.remaining.user;
  const demoMode = !status.openRouterConfigured || status.provider === 'local';

  return (
    <div className="animate-fade-up space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="label mb-1.5">IA económica · lenguaje natural</div>
          <h1 className="text-[24px] font-semibold tracking-[-0.01em] text-mist-50 lg:text-[27px]">Asistente IA</h1>
          <p className="mt-1 max-w-2xl text-[12.5px] leading-relaxed text-mist-500">
            Pregunta en español sobre tu operación y obtén respuestas con los datos de tu organización. Usa modelos económicos de
            OpenRouter o el modo local sin costo; nunca modelos de última generación.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={cn(
              'inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-[11px] font-semibold',
              status.provider === 'openrouter'
                ? 'border-emerald-400/35 bg-emerald-400/[0.08] text-emerald-300'
                : 'border-sky-400/35 bg-sky-400/[0.08] text-sky-300',
            )}
          >
            <Sparkles className="h-3.5 w-3.5" /> {status.modeLabel}
          </span>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => {
              statusState.reload();
              setError(null);
            }}
            disabled={statusState.loading}
          >
            <RefreshCw className={cn('h-3.5 w-3.5', statusState.loading && 'animate-spin')} /> Actualizar estado
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard
          label="Proveedor activo"
          value={status.provider === 'openrouter' ? 'OpenRouter' : 'Local'}
          sub={status.provider === 'openrouter' ? status.model : 'Sin costo por consulta'}
          icon={Cpu}
          tone={status.provider === 'openrouter' ? 'signal' : 'default'}
        />
        <StatCard
          label="Consultas hoy"
          value={`${status.usage.user.requests} / ${status.usage.limits.perUser}`}
          sub={`Te quedan ${remaining} consultas hoy`}
          icon={Bot}
          tone={remaining <= 5 ? 'amber' : 'default'}
        />
        <StatCard
          label="Costo estimado hoy"
          value={formatUsd(status.usage.user.estimatedCostUsd)}
          sub={`${status.usage.user.promptTokens + status.usage.user.completionTokens} tokens en total`}
          icon={Coins}
          tone="amber"
        />
        <StatCard
          label="Límite de salida"
          value={`${status.limits.maxOutputTokens} tokens`}
          sub={`Temperatura ${status.limits.temperature} · historial ${status.limits.maxHistoryMessages} mensajes`}
          icon={ShieldCheck}
          tone="default"
        />
      </div>

      {status.mode === 'openrouter' && !status.openRouterConfigured ? (
        <div className="flex items-start gap-2 rounded-lg border border-rose-400/35 bg-rose-400/[0.07] px-3.5 py-2.5 text-[11.5px] leading-relaxed text-rose-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            El asistente está en modo solo OpenRouter pero falta <code className="rounded bg-abyss-925 px-1 py-0.5 font-mono text-[10px]">OPENROUTER_API_KEY</code> en{' '}
            <code className="rounded bg-abyss-925 px-1 py-0.5 font-mono text-[10px]">server/.env</code>. Agrega la clave o usa{' '}
            <code className="rounded bg-abyss-925 px-1 py-0.5 font-mono text-[10px]">AI_MODE=auto</code> para respuestas locales sin costo.
          </span>
        </div>
      ) : !status.openRouterConfigured ? (
        <div className="flex items-start gap-2 rounded-lg border border-sky-400/30 bg-sky-400/[0.06] px-3.5 py-2.5 text-[11.5px] leading-relaxed text-sky-200">
          <Lightbulb className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            <strong>Modo local activo (costo $0):</strong> las respuestas se generan con reglas sobre tus datos, sin llamadas externas. Para IA generativa
            económica agrega <code className="rounded bg-abyss-925 px-1 py-0.5 font-mono text-[10px]">OPENROUTER_API_KEY</code> en{' '}
            <code className="rounded bg-abyss-925 px-1 py-0.5 font-mono text-[10px]">server/.env</code>; el modelo por defecto es{' '}
            <code className="rounded bg-abyss-925 px-1 py-0.5 font-mono text-[10px]">{status.defaultModel}</code> (barato y configurable con{' '}
            <code className="rounded bg-abyss-925 px-1 py-0.5 font-mono text-[10px]">OPENROUTER_MODEL</code>).
          </span>
        </div>
      ) : (
        <div className="flex items-start gap-2 rounded-lg border border-line bg-abyss-900/40 px-3.5 py-2.5 text-[11.5px] leading-relaxed text-mist-500">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-signal" />
          <span>
            Las consultas se envían a OpenRouter usando el modelo económico <strong className="text-mist-300">{status.model}</strong>. Solo se comparte un
            resumen compacto del contexto permitido de tu organización; nunca se envían credenciales, claves ni datos de contacto sin desbloquear.
          </span>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
        <Panel
          title="Conversación"
          eyebrow="Respuestas basadas en los datos de tu organización"
          icon={Sparkles}
          noPadding
          actions={
            messages.length > 0 ? (
              <button type="button" className="btn btn-xs btn-ghost" onClick={clearConversation}>
                <Trash2 className="h-3 w-3" /> Limpiar
              </button>
            ) : null
          }
        >
          <div ref={scrollRef} className="max-h-[min(56vh,560px)] min-h-[320px] space-y-3.5 overflow-y-auto px-4 py-4">
            <div className="flex items-start gap-2.5">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-signal/10 text-signal">
                <Sparkles className="h-3.5 w-3.5" />
              </span>
              <div className="max-w-[88%] rounded-xl rounded-tl-sm border border-line bg-abyss-900/50 px-3.5 py-2.5 text-[12.5px] leading-relaxed text-mist-200">
                {greeting}
              </div>
            </div>

            {messages.map((message) => {
              const isUser = message.role === 'user';
              return (
                <div key={message.id} className={cn('flex items-start gap-2.5', isUser && 'flex-row-reverse')}>
                  <span
                    className={cn(
                      'flex h-7 w-7 shrink-0 items-center justify-center rounded-lg',
                      isUser ? 'bg-abyss-800 text-mist-400' : 'bg-signal/10 text-signal',
                    )}
                  >
                    {isUser ? <User className="h-3.5 w-3.5" /> : <Bot className="h-3.5 w-3.5" />}
                  </span>
                  <div className={cn('min-w-0 max-w-[88%]', isUser && 'flex flex-col items-end')}>
                    <div
                      className={cn(
                        'whitespace-pre-wrap break-words rounded-xl px-3.5 py-2.5 text-[12.5px] leading-relaxed',
                        isUser
                          ? 'rounded-tr-sm bg-signal/15 text-mist-50'
                          : 'rounded-tl-sm border border-line bg-abyss-900/50 text-mist-200',
                      )}
                    >
                      {message.content}
                    </div>
                    {!isUser && message.meta && (
                      <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 px-1 text-[10px] text-mist-600">
                        <span>
                          {message.meta.provider === 'openrouter' ? `OpenRouter · ${message.meta.model}` : 'Modo local · sin costo'}
                        </span>
                        {message.meta.provider === 'openrouter' && (
                          <>
                            <span>{message.meta.totalTokens} tokens</span>
                            <span>{formatUsd(message.meta.costUsd)}</span>
                          </>
                        )}
                        {message.meta.note && (
                          <span className={cn(message.meta.usedFallback ? 'text-amber-300' : 'text-mist-600')}>{message.meta.note}</span>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}

            {sending && (
              <div className="flex items-start gap-2.5">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-signal/10 text-signal">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                </span>
                <div className="rounded-xl rounded-tl-sm border border-line bg-abyss-900/50 px-3.5 py-2.5 text-[12px] text-mist-500">
                  Analizando los datos de tu organización…
                </div>
              </div>
            )}

            {messages.length === 0 && !sending && (
              <div className="border-t border-line pt-3.5">
                <div className="label mb-2">Prueba con una pregunta</div>
                <div className="flex flex-wrap gap-1.5">
                  {suggestions.map((suggestion) => (
                    <button
                      key={suggestion}
                      type="button"
                      className="rounded-full border border-line bg-abyss-900/50 px-3 py-1.5 text-left text-[11.5px] text-mist-300 transition-colors hover:border-signal/40 hover:bg-signal/[0.06] hover:text-mist-100"
                      onClick={() => void ask(suggestion)}
                    >
                      {suggestion}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="border-t border-line px-4 py-3">
            {error && (
              <div role="alert" className="mb-2.5 flex items-start gap-2 rounded-lg border border-rose-400/35 bg-rose-400/[0.07] px-3 py-2 text-[11.5px] leading-snug text-rose-200">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {error}
              </div>
            )}
            <form onSubmit={submit} className="flex items-center gap-2">
              <input
                ref={inputRef}
                type="text"
                className="input flex-1"
                value={input}
                onChange={(event) => setInput(event.target.value)}
                placeholder="Escribe tu pregunta en lenguaje natural…"
                maxLength={maxChars}
                disabled={sending}
                aria-label="Pregunta para el asistente"
              />
              <button type="submit" className="btn btn-primary shrink-0 !px-3" disabled={sending || !input.trim()}>
                {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                <span className="hidden sm:inline">Enviar</span>
              </button>
            </form>
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-mist-600">
              <span>No escribas contraseñas, claves de API ni secretos. Respuestas orientativas sobre tus datos.</span>
              <span className={cn(input.length > maxChars * 0.9 && 'text-amber-300')}>
                {input.length}/{maxChars}
              </span>
            </div>
          </div>
        </Panel>

        <div className="space-y-4">
          <Panel title="Control de costos" eyebrow="Diseñado para gastar lo mínimo" icon={Coins} bodyClassName="space-y-3">
            <ul className="space-y-2 text-[11.5px] leading-relaxed text-mist-400">
              <li className="flex gap-2">
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-signal" />
                <span>Modelo económico configurable con <code className="font-mono text-[10px] text-mist-300">OPENROUTER_MODEL</code>; no se usan modelos premium de última generación.</span>
              </li>
              <li className="flex gap-2">
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-signal" />
                <span>Límite de salida de <strong className="text-mist-300">{status.limits.maxOutputTokens} tokens</strong>, temperatura {status.limits.temperature} e historial máximo de {status.limits.maxHistoryMessages} mensajes.</span>
              </li>
              <li className="flex gap-2">
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-signal" />
                <span>Cuota diaria: <strong className="text-mist-300">{status.limits.dailyRequestsPerUser} consultas por usuario</strong> y {status.limits.dailyRequestsPerTenant} por organización.</span>
              </li>
              <li className="flex gap-2">
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-signal" />
                <span>Sin clave de OpenRouter, responde en modo local con reglas y costo $0. Si OpenRouter falla, también usa el respaldo local (en modo auto).</span>
              </li>
            </ul>
            <div className="rounded-lg border border-line bg-abyss-925/50 px-3 py-2.5 text-[10.5px] leading-relaxed text-mist-500">
              Costo estimado configurable: ${status.pricing.inputPerMillion}/millón tokens entrada y ${status.pricing.outputPerMillion}/millón tokens salida.
              El costo real puede variar según el modelo elegido en OpenRouter.
            </div>
          </Panel>

          <Panel title="Modelos económicos" eyebrow="Opciones recomendadas para OpenRouter" icon={Cpu} bodyClassName="space-y-2">
            {status.cheapModels.map((model) => {
              const active = status.provider === 'openrouter' && status.model === model.id;
              return (
                <div
                  key={model.id}
                  className={cn(
                    'rounded-lg border px-3 py-2.5',
                    active ? 'border-signal/40 bg-signal/[0.06]' : 'border-line bg-abyss-900/40',
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11.5px] font-semibold text-mist-100">{model.label}</span>
                    {active && <span className="text-[10px] font-semibold text-signal">Activo</span>}
                  </div>
                  <div className="mt-0.5 break-all font-mono text-[9.5px] text-mist-500">{model.id}</div>
                  <p className="mt-1 text-[10.5px] leading-snug text-mist-500">{model.note}</p>
                </div>
              );
            })}
            <p className="text-[10.5px] leading-snug text-mist-500">
              Para cambiar de modelo, edita <code className="font-mono text-[10px] text-mist-300">OPENROUTER_MODEL</code> en <code className="font-mono text-[10px] text-mist-300">server/.env</code> y reinicia el servidor.
            </p>
          </Panel>
        </div>
      </div>

      {demoMode && (
        <div className="rounded-lg border border-line bg-abyss-900/40 px-3.5 py-2.5 text-[11px] leading-relaxed text-mist-500">
          <strong className="text-mist-300">Privacidad:</strong> el asistente solo usa datos de tu organización a los que tu rol tiene acceso. Los datos de contacto
          siguen protegidos por créditos. En modo local, ninguna pregunta sale de este servidor.
        </div>
      )}
    </div>
  );
}
