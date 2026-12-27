import { useEffect, useRef, useState } from 'react';
import { Camera, Loader2, ScanLine, X } from 'lucide-react';

interface BarcodeDetectorLike {
  detect: (source: CanvasImageSource) => Promise<Array<{ rawValue?: string }>>;
}

type BarcodeDetectorCtor = new (options?: { formats?: string[] }) => BarcodeDetectorLike;

export function CodeScanner({
  onDetected,
  onClose,
  title = 'Escanear código',
}: {
  onDetected: (value: string) => void;
  onClose: () => void;
  title?: string;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const onDetectedRef = useRef(onDetected);
  onDetectedRef.current = onDetected;
  const [manual, setManual] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(true);
  const [supported, setSupported] = useState(true);

  useEffect(() => {
    let cancelled = false;
    let raf = 0;
    const cleanup = () => {
      cancelAnimationFrame(raf);
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    };
    const start = async () => {
      const Detector = (window as unknown as { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector;
      if (!Detector) {
        setSupported(false);
        setStarting(false);
        return;
      }
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('Cámara no disponible en este dispositivo.');
        let detector: BarcodeDetectorLike;
        try {
          detector = new Detector({ formats: ['qr_code', 'code_128', 'ean_13', 'ean_8', 'code_39'] });
        } catch {
          detector = new Detector();
        }
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        streamRef.current = stream;
        const video = videoRef.current;
        if (video) {
          video.srcObject = stream;
          await video.play().catch(() => undefined);
        }
        setStarting(false);
        const scan = async () => {
          if (cancelled) return;
          const current = videoRef.current;
          if (current && current.readyState >= 2) {
            try {
              const found = await detector.detect(current);
              const value = found.map((item) => item.rawValue ?? '').find((item) => item.trim());
              if (value) {
                cleanup();
                onDetectedRef.current(value.trim());
                return;
              }
            } catch {
              // fotograma no legible; reintentar
            }
          }
          raf = requestAnimationFrame(() => void scan());
        };
        void scan();
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'No se pudo iniciar la cámara.');
          setStarting(false);
        }
      }
    };
    void start();
    return () => {
      cancelled = true;
      cleanup();
    };
  }, []);

  const submitManual = () => {
    const value = manual.trim();
    if (!value) return;
    onDetected(value);
  };

  return (
    <div role="dialog" aria-modal="true" aria-label={title} className="fixed inset-0 z-[70] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div className="panel w-full max-w-md overflow-hidden">
        <div className="flex items-center justify-between border-b border-line px-4 py-3">
          <div className="flex items-center gap-2 text-[13px] font-semibold text-mist-50">
            <ScanLine className="h-4 w-4 text-signal" /> {title}
          </div>
          <button type="button" className="btn btn-xs btn-ghost !px-1.5" onClick={onClose} aria-label="Cerrar escáner">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="space-y-3 p-4">
          {supported && (
            <div className="relative overflow-hidden rounded-lg border border-line bg-black">
              <video ref={videoRef} muted playsInline className="h-56 w-full object-cover" />
              {starting && (
                <div className="absolute inset-0 flex items-center justify-center gap-2 bg-black/60 text-[12px] text-mist-100">
                  <Loader2 className="h-4 w-4 animate-spin" /> Abriendo cámara…
                </div>
              )}
              <div className="pointer-events-none absolute inset-x-8 inset-y-14 rounded-lg border-2 border-signal/70" />
            </div>
          )}
          {error && (
            <div className="flex items-start gap-2 rounded-lg border border-amber-400/35 bg-amber-400/10 px-3 py-2 text-[11.5px] text-amber-200">
              <Camera className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {error}
            </div>
          )}
          {!supported && (
            <p className="text-[11.5px] text-mist-400">
              Este navegador no soporta lectura por cámara. Escribe o pega el código manualmente.
            </p>
          )}
          <div className="flex gap-2">
            <input
              className="input flex-1"
              placeholder="Código de barras, SKU o RIF…"
              value={manual}
              onChange={(event) => setManual(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') submitManual();
              }}
              autoFocus
            />
            <button type="button" className="btn btn-sm" onClick={submitManual}>
              Usar
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
