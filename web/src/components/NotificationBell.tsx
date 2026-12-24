import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, Bell, BellRing, CheckCheck, CheckCircle2, Info, RefreshCw, XCircle } from 'lucide-react';
import { api } from '../lib/api';
import { useClickOutside } from '../lib/hooks';
import { cn, errorMessage, timeAgo } from '../lib/format';
import type { NotificationKind, NotificationRecord } from '../lib/types';

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = window.atob(base64);
  const output = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) output[i] = raw.charCodeAt(i);
  return output;
}

const KIND_META: Record<NotificationKind, { icon: typeof Info; className: string }> = {
  info: { icon: Info, className: 'text-sky-300' },
  success: { icon: CheckCircle2, className: 'text-emerald-300' },
  warning: { icon: AlertTriangle, className: 'text-amber-300' },
  error: { icon: XCircle, className: 'text-rose-300' },
};

export function NotificationBell() {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<NotificationRecord[]>([]);
  const [unread, setUnread] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pushSupported, setPushSupported] = useState(false);
  const [pushSubscribed, setPushSubscribed] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [pushMessage, setPushMessage] = useState<string | null>(null);
  const ref = useClickOutside<HTMLDivElement>(() => setOpen(false));
  const loadedRef = useRef(false);

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await api.get<{ items: NotificationRecord[]; unread: number }>('/notifications', { limit: 30 });
      setItems(res.items);
      setUnread(res.unread);
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (loadedRef.current) return;
    loadedRef.current = true;
    void load(true);
    const timer = window.setInterval(() => void load(true), 60_000);
    return () => window.clearInterval(timer);
  }, [load]);

  useEffect(() => {
    if (!open) return;
    void load(true);
    const supported =
      typeof window !== 'undefined' &&
      'serviceWorker' in navigator &&
      'PushManager' in window &&
      'Notification' in window;
    setPushSupported(supported);
    if (supported) {
      void navigator.serviceWorker.ready
        .then((registration) => registration.pushManager.getSubscription())
        .then((subscription) => setPushSubscribed(Boolean(subscription)))
        .catch(() => setPushSubscribed(false));
    }
  }, [open, load]);

  const togglePush = async () => {
    setPushBusy(true);
    setPushMessage(null);
    try {
      const registration = await navigator.serviceWorker.ready;
      if (pushSubscribed) {
        const subscription = await registration.pushManager.getSubscription();
        if (subscription) {
          await api.post('/push/unsubscribe', { endpoint: subscription.endpoint }).catch(() => undefined);
          await subscription.unsubscribe();
        }
        setPushSubscribed(false);
        setPushMessage('Avisos push desactivados en este dispositivo.');
        return;
      }
      const permission = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
      if (permission !== 'granted') {
        setPushMessage('El navegador denegó el permiso de notificaciones.');
        return;
      }
      const cfg = await api.get<{ enabled: boolean; publicKey: string }>('/push/public-key');
      if (!cfg.enabled || !cfg.publicKey) {
        setPushMessage('El servidor no tiene claves VAPID configuradas.');
        return;
      }
      const existing = await registration.pushManager.getSubscription();
      const subscription =
        existing ??
        (await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(cfg.publicKey) as BufferSource,
        }));
      await api.post('/push/subscribe', { subscription: subscription.toJSON() });
      setPushSubscribed(true);
      setPushMessage('Avisos push activados.');
    } catch (err) {
      setPushMessage(errorMessage(err));
    } finally {
      setPushBusy(false);
    }
  };

  const markRead = async (item: NotificationRecord) => {
    if (!item.readAt) {
      try {
        const res = await api.post<{ item: NotificationRecord; unread: number }>(`/notifications/${item.id}/read`);
        setItems((prev) => prev.map((entry) => (entry.id === item.id ? res.item : entry)));
        setUnread(res.unread);
      } catch {
        // se mantiene la lista visible
      }
    }
    if (item.link) {
      setOpen(false);
      navigate(item.link);
    }
  };

  const markAll = async () => {
    try {
      await api.post('/notifications/read-all');
      setItems((prev) => prev.map((entry) => ({ ...entry, readAt: entry.readAt ?? new Date().toISOString() })));
      setUnread(0);
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-label={`Notificaciones${unread > 0 ? `: ${unread} sin leer` : ''}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        title={unread > 0 ? `${unread} notificación(es) sin leer` : 'Notificaciones'}
        className={cn(
          'relative flex h-8 w-8 items-center justify-center rounded-md border border-line bg-abyss-800/70 text-mist-300 transition-colors hover:border-line-bright hover:bg-abyss-750 hover:text-mist-100',
          open && 'border-line-bright bg-abyss-750 text-mist-100',
        )}
      >
        <Bell className="h-3.5 w-3.5" />
        {unread > 0 && (
          <span className="nums absolute -right-1.5 -top-1.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-rose-400 px-1 text-[9px] font-bold leading-none text-[#2b0606]">
            {unread > 99 ? '99+' : unread}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Notificaciones"
          className="animate-fade-up absolute right-0 top-[calc(100%+6px)] z-50 w-[min(360px,calc(100vw-20px))] overflow-hidden rounded-lg border border-line-strong bg-abyss-850/98 shadow-[var(--shadow-flyout)] backdrop-blur-xl"
        >
          <div className="flex items-center justify-between gap-2 border-b border-line px-3.5 py-2.5">
            <div>
              <div className="text-[12.5px] font-semibold text-mist-50">Notificaciones</div>
              <div className="text-[10px] text-mist-500">{unread > 0 ? `${unread} sin leer` : 'Al día'}</div>
            </div>
            <div className="flex items-center gap-1">
              <button type="button" className="btn btn-xs btn-ghost !px-1.5" onClick={() => void load()} disabled={loading} title="Actualizar">
                <RefreshCw className={cn('h-3.5 w-3.5', loading && 'animate-spin')} />
              </button>
              {unread > 0 && (
                <button type="button" className="btn btn-xs btn-ghost" onClick={() => void markAll()}>
                  <CheckCheck className="h-3.5 w-3.5" /> Leer todas
                </button>
              )}
            </div>
          </div>
          {error && (
            <div className="border-b border-line bg-rose-400/[0.07] px-3.5 py-2 text-[10.5px] text-rose-200">{error}</div>
          )}
          <div className="max-h-[min(420px,60dvh)] overflow-y-auto">
            {items.length === 0 ? (
              <div className="px-4 py-8 text-center text-[11.5px] text-mist-500">No tienes notificaciones por ahora.</div>
            ) : (
              items.map((item) => {
                const meta = KIND_META[item.kind] ?? KIND_META.info;
                const Icon = meta.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => void markRead(item)}
                    className={cn(
                      'flex w-full items-start gap-2.5 border-b border-line px-3.5 py-2.5 text-left transition-colors last:border-b-0 hover:bg-abyss-750/60',
                      !item.readAt && 'bg-signal/[0.045]',
                    )}
                  >
                    <Icon className={cn('mt-0.5 h-4 w-4 shrink-0', meta.className)} />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-start justify-between gap-2">
                        <span className={cn('text-[11.5px] leading-snug', item.readAt ? 'text-mist-300' : 'font-semibold text-mist-50')}>{item.title}</span>
                        {!item.readAt && <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-signal" />}
                      </span>
                      <span className="mt-0.5 block text-[10.5px] leading-snug text-mist-500">{item.message}</span>
                      <span className="mt-1 block text-[9.5px] text-mist-600">{timeAgo(item.createdAt)}</span>
                    </span>
                  </button>
                );
              })
            )}
          </div>
          {pushSupported && (
            <div className="border-t border-line px-3.5 py-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-[11px] font-medium text-mist-200">
                    <BellRing className="h-3 w-3 text-signal" /> Avisos push en este dispositivo
                  </div>
                  <div className="mt-0.5 text-[10px] leading-snug text-mist-500">
                    {pushMessage ?? (pushSubscribed ? 'Activados para esta cuenta' : 'Recibe alertas aunque la app esté cerrada')}
                  </div>
                </div>
                <button type="button" className="btn btn-xs shrink-0" onClick={() => void togglePush()} disabled={pushBusy}>
                  {pushBusy ? <RefreshCw className="h-3 w-3 animate-spin" /> : <BellRing className="h-3 w-3" />}
                  {pushSubscribed ? 'Desactivar' : 'Activar'}
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
