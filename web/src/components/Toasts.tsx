import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';
import { useApp, type ToastKind } from '../context/AppContext';

const KIND_META: Record<ToastKind, { icon: typeof Info; className: string }> = {
  success: { icon: CheckCircle2, className: 'border-emerald-400/35 text-emerald-200' },
  error: { icon: XCircle, className: 'border-rose-400/40 text-rose-200' },
  warning: { icon: AlertTriangle, className: 'border-amber-400/40 text-amber-200' },
  info: { icon: Info, className: 'border-sky-400/35 text-sky-200' },
};

export function Toasts() {
  const { toasts, dismissToast } = useApp();
  return (
    <div className="pointer-events-none fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] right-3 z-[70] flex w-[min(360px,calc(100vw-1.5rem))] flex-col gap-2 lg:bottom-4 lg:right-4 lg:w-[min(360px,calc(100vw-2rem))]">
      {toasts.map((toast) => {
        const meta = KIND_META[toast.kind];
        const Icon = meta.icon;
        return (
          <div
            key={toast.id}
            className={`animate-modal-in pointer-events-auto flex items-start gap-2.5 rounded-lg border bg-abyss-850/95 px-3.5 py-3 text-[12.5px] leading-snug shadow-2xl backdrop-blur ${meta.className}`}
          >
            <Icon className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.9} />
            <div className="min-w-0 flex-1 break-words">{toast.message}</div>
            <button
              type="button"
              className="rounded p-0.5 text-mist-500 hover:text-mist-100"
              onClick={() => dismissToast(toast.id)}
              aria-label="Cerrar notificación"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
