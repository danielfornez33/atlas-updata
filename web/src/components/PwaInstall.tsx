import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, Share, Smartphone, X } from 'lucide-react';
import { getPwaPrompt, isIosDevice, isStandalonePwa, promptPwaInstall, subscribePwaPrompt } from '../lib/pwa';

/** Botón de instalación PWA para el pie del menú lateral. */
export function PwaInstallButton({ onNotice }: { onNotice?: (message: string, kind?: 'success' | 'error' | 'info' | 'warning') => void }) {
  const [hasPrompt, setHasPrompt] = useState(() => Boolean(getPwaPrompt()));
  const [installed, setInstalled] = useState(() => isStandalonePwa());
  const [helpOpen, setHelpOpen] = useState(false);

  useEffect(() => {
    const update = () => {
      setHasPrompt(Boolean(getPwaPrompt()));
      setInstalled(isStandalonePwa());
    };
    const unsubscribe = subscribePwaPrompt(update);
    const media = window.matchMedia?.('(display-mode: standalone)');
    media?.addEventListener?.('change', update);
    return () => {
      unsubscribe();
      media?.removeEventListener?.('change', update);
    };
  }, []);

  if (installed) return null;
  const ios = isIosDevice();
  if (!hasPrompt && !ios) return null;

  const handleClick = async () => {
    if (!hasPrompt) {
      setHelpOpen(true);
      return;
    }
    const result = await promptPwaInstall();
    if (result === 'accepted') {
      setInstalled(true);
      onNotice?.('Updata se instaló en tu dispositivo.', 'success');
    }
  };

  return (
    <>
      <button type="button" className="btn btn-sm mt-2.5 w-full !justify-center" onClick={() => void handleClick()}>
        <Download className="h-3.5 w-3.5" /> Instalar app en tu teléfono
      </button>
      {helpOpen && createPortal(
        <div className="dialog-overlay fixed inset-0 z-[80] flex items-end justify-center p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] sm:items-center sm:pb-3" role="dialog" aria-modal="true" aria-label="Cómo instalar Updata">
          <div className="animate-fade-up w-full max-w-sm rounded-xl border border-line-strong bg-abyss-850 p-4 shadow-[var(--shadow-flyout)]">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2">
                <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-signal/10 text-signal">
                  <Smartphone className="h-4.5 w-4.5" />
                </span>
                <div>
                  <div className="text-[13px] font-semibold text-mist-50">Instalar Updata en tu teléfono</div>
                  <div className="text-[10.5px] text-mist-500">Se abrirá como aplicación a pantalla completa</div>
                </div>
              </div>
              <button type="button" className="btn btn-xs btn-ghost !px-1.5" onClick={() => setHelpOpen(false)} aria-label="Cerrar">
                <X className="h-4 w-4" />
              </button>
            </div>
            <ol className="mt-4 space-y-2.5 text-[12px] leading-relaxed text-mist-300">
              <li className="flex gap-2">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-abyss-800 text-[10px] font-semibold text-mist-400">1</span>
                <span>Abre esta página en <strong className="text-mist-100">Safari</strong> en tu iPhone o iPad.</span>
              </li>
              <li className="flex gap-2">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-abyss-800 text-[10px] font-semibold text-mist-400">2</span>
                <span className="flex items-center gap-1.5">
                  Pulsa el botón <Share className="inline h-3.5 w-3.5 text-signal" /> <strong className="text-mist-100">Compartir</strong> de la barra de Safari.
                </span>
              </li>
              <li className="flex gap-2">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-abyss-800 text-[10px] font-semibold text-mist-400">3</span>
                <span>Elige <strong className="text-mist-100">Añadir a pantalla de inicio</strong> y confirma con «Añadir».</span>
              </li>
            </ol>
            <button type="button" className="btn btn-sm btn-primary mt-4 w-full !justify-center" onClick={() => setHelpOpen(false)}>
              Entendido
            </button>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
