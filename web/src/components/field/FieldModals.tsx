import { useEffect, useMemo, useRef, useState, type ChangeEvent, type ReactNode } from 'react';
import {
  AlertTriangle,
  Banknote,
  Camera,
  CheckCircle2,
  CreditCard,
  FileImage,
  Info,
  Loader2,
  MapPin,
  Mic,
  Package,
  Phone,
  ShieldAlert,
  Sparkles,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '../../lib/api';
import { useApp } from '../../context/AppContext';
import { cn, errorMessage, fmtInt, timeAgo } from '../../lib/format';
import {
  blobToDataUrl,
  compressImage,
  deviceSummary,
  getCurrentPosition,
  haversineMeters,
  newLocalId,
  type FieldEngine,
} from '../../lib/fieldOffline';
import {
  creditBalancePreview,
  creditMeta,
  currencyLabel,
  fmtFieldBs,
  fmtFieldUsd,
  waPhoneUrl,
  zoneOfClient,
} from '../../lib/fieldUi';
import { DictationButton } from '../DictationButton';
import { SignaturePad } from '../SignaturePad';
import type {
  CreditStatus,
  FieldClient,
  FieldOutcome,
  FieldOutcomeReason,
  FieldProspect,
  FieldRoute,
  FieldRouteStop,
  PaymentCurrency,
  PaymentMethodDef,
} from '../../lib/types';

/* ------------------------------------------------------------------ */
/* Contenedor de modal                                                  */
/* ------------------------------------------------------------------ */

export function ModalShell({
  title,
  subtitle,
  onClose,
  children,
  footer,
  maxWidth = 'max-w-2xl',
  icon,
}: {
  title: string;
  subtitle?: ReactNode;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  maxWidth?: string;
  icon?: ReactNode;
}) {
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [onClose]);

  return (
    <div className="dialog-overlay fixed inset-0 z-[85] flex items-start justify-center overflow-y-auto px-3 py-4 backdrop-blur-sm sm:px-4 sm:py-[4vh]">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={cn('animate-modal-in panel my-auto w-full overflow-hidden', maxWidth)}
      >
        <header className="panel-header">
          <div className="flex min-w-0 items-center gap-2.5">
            {icon && <span className="text-signal">{icon}</span>}
            <div className="min-w-0">
              <h2 className="truncate text-[14px] font-semibold tracking-[-0.01em] text-mist-50">{title}</h2>
              {subtitle && <div className="mt-0.5 truncate text-[11.5px] text-mist-500">{subtitle}</div>}
            </div>
          </div>
          <button type="button" className="btn btn-xs btn-ghost !px-1.5" onClick={onClose} aria-label="Cerrar">
            <X className="h-4 w-4" />
          </button>
        </header>
        <div className="max-h-[74vh] overflow-y-auto">{children}</div>
        {footer && (
          <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-line bg-abyss-925/50 px-4 py-3">
            {footer}
          </footer>
        )}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Cobranza multimoneda                                                 */
/* ------------------------------------------------------------------ */

export interface PaymentDraft {
  clientCod: string;
  method: string;
  amountUsd: string;
  amountVes: string;
  rate: string;
  reference: string;
  notes: string;
  appliesToCredit: boolean;
}

export function emptyPaymentDraft(methods: PaymentMethodDef[], lastRate: number, clientCod = ''): PaymentDraft {
  const defaultMethod = methods.find((method) => method.currency === 'USD')?.id ?? methods[0]?.id ?? 'efectivo_usd';
  return {
    clientCod,
    method: defaultMethod,
    amountUsd: '',
    amountVes: '',
    rate: lastRate > 0 ? String(lastRate) : '',
    reference: '',
    notes: '',
    appliesToCredit: false,
  };
}

export type PaymentValidation =
  | {
      ok: true;
      methodDef: PaymentMethodDef;
      amountUsd: number;
      amountVes: number;
      rate: number;
      totalUsd: number;
      currency: PaymentCurrency;
    }
  | { ok: false; error: string };

function parseAmount(raw: string | number | undefined): number {
  return Number(String(raw ?? '').replace(',', '.')) || 0;
}

export function validatePaymentDraft(draft: PaymentDraft, methods: PaymentMethodDef[]): PaymentValidation {
  const methodDef = methods.find((method) => method.id === draft.method) ?? methods[0];
  if (!methodDef) return { ok: false, error: 'Selecciona un método de cobranza.' };
  const amountUsd = parseAmount(draft.amountUsd);
  const amountVes = parseAmount(draft.amountVes);
  const rate = parseAmount(draft.rate);
  if (amountUsd < 0 || amountVes < 0 || rate < 0) return { ok: false, error: 'Los montos no pueden ser negativos.' };
  if (amountUsd <= 0 && amountVes <= 0) return { ok: false, error: 'Indica al menos un monto cobrado.' };
  if (methodDef.currency === 'USD' && amountVes > 0) {
    return { ok: false, error: 'El método seleccionado solo admite cobro en USD.' };
  }
  if (methodDef.currency === 'VES' && amountUsd > 0) {
    return { ok: false, error: 'El método seleccionado solo admite cobro en bolívares.' };
  }
  if (methodDef.currency === 'VES' && amountVes <= 0) {
    return { ok: false, error: 'Ingresa el monto cobrado en bolívares.' };
  }
  if (methodDef.currency === 'USD' && amountUsd <= 0) {
    return { ok: false, error: 'Ingresa el monto cobrado en USD.' };
  }
  if (methodDef.currency === 'MIXTO' && (amountUsd <= 0 || amountVes <= 0)) {
    return { ok: false, error: 'El pago mixto requiere un monto en USD y otro en bolívares.' };
  }
  if (amountVes > 0 && rate <= 0) {
    return { ok: false, error: 'Para cobros en bolívares indica la tasa de cambio (Bs/USD).' };
  }
  const totalUsd = Math.round((amountUsd + (amountVes > 0 && rate > 0 ? amountVes / rate : 0)) * 100) / 100;
  if (totalUsd <= 0) return { ok: false, error: 'El equivalente en USD debe ser mayor a cero.' };
  const currency: PaymentCurrency = amountUsd > 0 && amountVes > 0 ? 'MIXTO' : amountVes > 0 ? 'VES' : 'USD';
  const effectiveRate = amountVes > 0 ? rate : 0;
  return {
    ok: true,
    methodDef,
    amountUsd: Math.round(amountUsd * 100) / 100,
    amountVes: Math.round(amountVes * 100) / 100,
    rate: Math.round(effectiveRate * 100) / 100,
    totalUsd,
    currency,
  };
}

export function PaymentEditor({
  draft,
  onChange,
  methods,
  clients,
  clientLabel,
  credit,
  lastRate,
}: {
  draft: PaymentDraft;
  onChange: (next: PaymentDraft) => void;
  methods: PaymentMethodDef[];
  clients?: FieldClient[];
  clientLabel?: string;
  credit?: CreditStatus | null;
  lastRate?: number;
}) {
  const [clientFilter, setClientFilter] = useState('');
  const methodDef = methods.find((method) => method.id === draft.method) ?? methods[0];
  const showUsd = methodDef?.currency !== 'VES';
  const showVes = methodDef?.currency !== 'USD';
  const validation = useMemo(() => validatePaymentDraft(draft, methods), [draft, methods]);

  const selectedClient = clients ? clients.find((client) => client.cod_entidad === draft.clientCod) ?? null : null;
  const effectiveCredit = credit ?? selectedClient?.credit ?? null;
  const clientName = clientLabel ?? selectedClient?.razon_social ?? '';

  const filteredClients = useMemo(() => {
    const base = clients ?? [];
    const query = clientFilter.trim().toLowerCase();
    if (!query) return base;
    return base.filter((client) =>
      `${client.razon_social} ${client.rif ?? ''} ${client.cod_entidad} ${client.zone}`.toLowerCase().includes(query),
    );
  }, [clients, clientFilter]);

  const handleMethod = (methodId: string) => {
    const def = methods.find((method) => method.id === methodId) ?? methods[0];
    onChange({
      ...draft,
      method: methodId,
      amountUsd: def?.currency === 'VES' ? '' : draft.amountUsd,
      amountVes: def?.currency === 'USD' ? '' : draft.amountVes,
    });
  };

  const previewCredit = validation.ok && draft.appliesToCredit ? creditBalancePreview(effectiveCredit, validation.totalUsd) : null;

  return (
    <div className="space-y-3 rounded-lg border border-line bg-abyss-900/50 p-3">
      {clients ? (
        <div>
          <label className="label" htmlFor="pay-client-filter">
            Cliente <span className="text-rose-300">*</span>
          </label>
          <div className="mt-1 grid gap-2 sm:grid-cols-2">
            <input
              id="pay-client-filter"
              className="input"
              placeholder="Filtrar por nombre, RIF o zona…"
              value={clientFilter}
              onChange={(event) => setClientFilter(event.target.value)}
            />
            <select
              className="input"
              aria-label="Cliente del cobro"
              value={draft.clientCod}
              onChange={(event) => onChange({ ...draft, clientCod: event.target.value })}
            >
              <option value="">Selecciona un cliente…</option>
              {filteredClients.slice(0, 250).map((client) => (
                <option key={client.cod_entidad} value={client.cod_entidad}>
                  {client.razon_social} · {client.zone || 'Sin zona'}
                </option>
              ))}
            </select>
          </div>
          {selectedClient && (
            <p className="mt-1 text-[11px] text-mist-500">
              {selectedClient.rif ? `RIF ${selectedClient.rif} · ` : ''}
              {zoneOfClient(selectedClient)}
            </p>
          )}
        </div>
      ) : clientName ? (
        <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
          <span className="text-mist-400">
            Cliente: <span className="font-medium text-mist-100">{clientName}</span>
          </span>
        </div>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className="label" htmlFor="pay-method">
            Método de cobro
          </label>
          <select
            id="pay-method"
            className="input mt-1"
            value={draft.method}
            onChange={(event) => handleMethod(event.target.value)}
          >
            {methods.map((method) => (
              <option key={method.id} value={method.id}>
                {method.label} · {currencyLabel(method.currency)}
              </option>
            ))}
          </select>
        </div>
        <div className={cn(showVes && 'grid grid-cols-1 gap-3')}>
          {showVes ? (
            <div>
              <label className="label" htmlFor="pay-rate">
                Tasa Bs/USD <span className="text-rose-300">*</span>
              </label>
              <input
                id="pay-rate"
                className="input mt-1"
                type="number"
                min="0"
                step="0.01"
                inputMode="decimal"
                placeholder={lastRate && lastRate > 0 ? `Última: ${lastRate}` : 'Ej. 38,50'}
                value={draft.rate}
                onChange={(event) => onChange({ ...draft, rate: event.target.value })}
              />
            </div>
          ) : (
            <div className="rounded-lg border border-line bg-abyss-925/60 px-3 py-2 text-[11px] leading-relaxed text-mist-500">
              Cobro en dólares: no requiere tasa de cambio.
            </div>
          )}
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        {showUsd && (
          <div>
            <label className="label" htmlFor="pay-usd">
              Monto USD {methodDef?.currency === 'MIXTO' ? <span className="text-rose-300">*</span> : null}
            </label>
            <input
              id="pay-usd"
              className="input mt-1"
              type="number"
              min="0"
              step="0.01"
              inputMode="decimal"
              placeholder="0,00"
              value={draft.amountUsd}
              onChange={(event) => onChange({ ...draft, amountUsd: event.target.value })}
            />
          </div>
        )}
        {showVes && (
          <div>
            <label className="label" htmlFor="pay-ves">
              Monto Bs <span className="text-rose-300">*</span>
            </label>
            <input
              id="pay-ves"
              className="input mt-1"
              type="number"
              min="0"
              step="0.01"
              inputMode="decimal"
              placeholder="0,00"
              value={draft.amountVes}
              onChange={(event) => onChange({ ...draft, amountVes: event.target.value })}
            />
          </div>
        )}
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className="label" htmlFor="pay-ref">
            Referencia
          </label>
          <input
            id="pay-ref"
            className="input mt-1"
            placeholder="Nro. Pago Móvil, transferencia, recibo…"
            value={draft.reference}
            onChange={(event) => onChange({ ...draft, reference: event.target.value })}
          />
        </div>
        <div>
          <label className="label" htmlFor="pay-notes">
            Nota del cobro
          </label>
          <input
            id="pay-notes"
            className="input mt-1"
            placeholder="Opcional"
            value={draft.notes}
            onChange={(event) => onChange({ ...draft, notes: event.target.value })}
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-line bg-abyss-925/60 px-3 py-2">
        <span className="text-[11.5px] text-mist-400">Equivalente en USD</span>
        {validation.ok ? (
          <span className="nums text-[13px] font-semibold text-emerald-200">
            {fmtFieldUsd(validation.totalUsd)}
            {validation.amountVes > 0 && (
              <span className="ml-2 text-[11px] font-normal text-mist-500">
                ({validation.amountUsd > 0 ? `${fmtFieldUsd(validation.amountUsd)} + ` : ''}
                {fmtFieldBs(validation.amountVes)} ÷ {validation.rate})
              </span>
            )}
          </span>
        ) : (
          <span className="text-[11px] text-mist-500">Completa los montos para calcular</span>
        )}
      </div>
      {!validation.ok && (draft.amountUsd || draft.amountVes) && (
        <p className="text-[11.5px] text-amber-200">{validation.error}</p>
      )}

      {effectiveCredit && effectiveCredit.limitUsd > 0 && effectiveCredit.status !== 'sin_credito' && (
        <div className="space-y-1.5 rounded-md border border-line bg-abyss-925/50 p-2.5">
          <label className="flex cursor-pointer items-start gap-2 text-[12px] text-mist-200">
            <input
              type="checkbox"
              className="mt-0.5 h-3.5 w-3.5 accent-[var(--accent)]"
              checked={draft.appliesToCredit}
              onChange={(event) => onChange({ ...draft, appliesToCredit: event.target.checked })}
            />
            <span>
              Aplicar este cobro al saldo de crédito del cliente
              <span className="mt-0.5 block text-[11px] text-mist-500">
                Saldo actual {fmtFieldUsd(effectiveCredit.balanceUsd)}
                {previewCredit && validation.ok ? ` → nuevo saldo ${fmtFieldUsd(previewCredit.balanceUsd)}` : ''}
                {' · '}Disponible {fmtFieldUsd(effectiveCredit.availableUsd)}
              </span>
            </span>
          </label>
          {previewCredit && validation.ok && previewCredit.availableUsd > effectiveCredit.availableUsd && (
            <p className="text-[11px] text-emerald-200">Se libera cupo por {fmtFieldUsd(previewCredit.availableUsd - effectiveCredit.availableUsd)}.</p>
          )}
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Modal de visita con check-in / check-out y geocerca                  */
/* ------------------------------------------------------------------ */

export type VisitTarget =
  | { type: 'stop'; route: FieldRoute; stop: FieldRouteStop }
  | { type: 'client'; client: FieldClient }
  | { type: 'prospect'; prospect: FieldProspect };

interface LocalCheckpoint {
  at: string;
  lat: number;
  lng: number;
  accuracy: number | null;
  distanceM: number | null;
  within: boolean | null;
  alert: boolean;
  reference: 'cliente' | 'prospecto' | 'primera_visita';
  fromReference: boolean;
}

interface VisitPhoto {
  id: string;
  dataUrl: string;
  bytes: number;
  originalBytes: number;
  quality: number;
}

interface VoiceClip {
  id: string;
  dataUrl: string;
  seconds: number;
  mime: string;
}

export function VisitModal({
  target,
  engine,
  onClose,
}: {
  target: VisitTarget;
  engine: FieldEngine;
  onClose: () => void;
}) {
  const { toast } = useApp();
  const data = engine.data;
  const [checkin, setCheckin] = useState<LocalCheckpoint | null>(null);
  const [gpsBusy, setGpsBusy] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [tick, setTick] = useState(Date.now());
  const [outcome, setOutcome] = useState<FieldOutcome | ''>('');
  const [reason, setReason] = useState('');
  const [notes, setNotes] = useState('');
  const [nextStep, setNextStep] = useState('');
  const [photos, setPhotos] = useState<VisitPhoto[]>([]);
  const [signatureDataUrl, setSignatureDataUrl] = useState<string | null>(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [voice, setVoice] = useState<VoiceClip | null>(null);
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [paymentEnabled, setPaymentEnabled] = useState(false);
  const [paymentDraft, setPaymentDraft] = useState<PaymentDraft>(() =>
    emptyPaymentDraft(data?.paymentMethods ?? [], data?.settings.lastRate ?? 0),
  );
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const recTimerRef = useRef<number | null>(null);
  const recSecondsRef = useRef(0);

  const finishRecordingRef = useRef<() => void>(() => undefined);

  const info = useMemo(() => {
    if (!data) return null;
    if (target.type === 'stop') {
      const client = target.stop.cod_entidad
        ? data.clients.find((entry) => entry.cod_entidad === target.stop.cod_entidad) ?? null
        : null;
      const prospect = target.stop.prospectId
        ? data.prospects.find((entry) => entry.id === target.stop.prospectId) ?? null
        : null;
      const refGeo =
        target.stop.lat !== null && target.stop.lng !== null
          ? { lat: target.stop.lat, lng: target.stop.lng }
          : client?.geo
            ? { lat: client.geo.lat, lng: client.geo.lng }
            : prospect && prospect.lat !== null && prospect.lng !== null
              ? { lat: prospect.lat, lng: prospect.lng }
              : null;
      return {
        codEntidad: target.stop.cod_entidad,
        prospectId: target.stop.prospectId,
        clientName: target.stop.name,
        address: target.stop.address || client?.address || '',
        zone: target.stop.zone || client?.zone || '',
        client,
        prospect,
        refGeo,
        routeId: target.route.id,
        stopId: target.stop.id,
      };
    }
    if (target.type === 'client') {
      const client = target.client;
      return {
        codEntidad: client.cod_entidad,
        prospectId: null,
        clientName: client.razon_social,
        address: client.address || client.direccion || '',
        zone: client.zone,
        client,
        prospect: null,
        refGeo: client.geo ? { lat: client.geo.lat, lng: client.geo.lng } : null,
        routeId: null,
        stopId: null,
      };
    }
    const prospect = target.prospect;
    return {
      codEntidad: null,
      prospectId: prospect.id,
      clientName: prospect.name,
      address: prospect.address,
      zone: prospect.zone,
      client: null,
      prospect,
      refGeo:
        prospect.lat !== null && prospect.lng !== null ? { lat: prospect.lat, lng: prospect.lng } : null,
      routeId: null,
      stopId: null,
    };
  }, [data, target]);

  useEffect(() => {
    if (!checkin) return;
    const timer = window.setInterval(() => setTick(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [checkin]);

  useEffect(
    () => () => {
      if (recTimerRef.current) window.clearInterval(recTimerRef.current);
      try {
        if (recorderRef.current && recorderRef.current.state !== 'inactive') recorderRef.current.stop();
      } catch {
        // grabadora ya detenida
      }
      streamRef.current?.getTracks().forEach((track) => track.stop());
    },
    [],
  );

  if (!data || !info) return null;
  const radius = data.settings.geofenceRadiusM;
  const reasonsForOutcome: FieldOutcomeReason[] = data.outcomeReasons.filter((entry) => entry.outcome === outcome);
  const elapsed =
    checkin !== null ? Math.max(0, Math.floor((tick - Date.parse(checkin.at)) / 1000)) : 0;
  const elapsedLabel = `${String(Math.floor(elapsed / 60)).padStart(2, '0')}:${String(elapsed % 60).padStart(2, '0')}`;
  const paymentValidation = validatePaymentDraft(paymentDraft, data.paymentMethods);
  const lowStock = data.inventory.filter((item) => item.lowStock);
  const availableUnits = data.inventory.reduce((sum, item) => sum + item.available, 0);
  const credit = info.client?.credit ?? null;

  const runCheckin = async (useReference: boolean) => {
    setGpsError(null);
    setGpsBusy(true);
    try {
      let point: { lat: number; lng: number; accuracy: number | null };
      if (useReference) {
        if (!info.refGeo) throw new Error('Este cliente aún no tiene coordenadas de referencia.');
        point = { lat: info.refGeo.lat, lng: info.refGeo.lng, accuracy: null };
      } else {
        point = await getCurrentPosition(9000);
      }
      const reference: LocalCheckpoint['reference'] = info.refGeo
        ? info.codEntidad
          ? 'cliente'
          : 'prospecto'
        : 'primera_visita';
      if (info.refGeo) {
        const distanceM = Math.round(haversineMeters(point.lat, point.lng, info.refGeo.lat, info.refGeo.lng));
        const within = distanceM <= radius;
        setCheckin({
          at: new Date().toISOString(),
          lat: point.lat,
          lng: point.lng,
          accuracy: point.accuracy,
          distanceM,
          within,
          alert: !within,
          reference,
          fromReference: useReference,
        });
      } else {
        setCheckin({
          at: new Date().toISOString(),
          lat: point.lat,
          lng: point.lng,
          accuracy: point.accuracy,
          distanceM: null,
          within: null,
          alert: false,
          reference,
          fromReference: useReference,
        });
      }
      setTick(Date.now());
    } catch (error) {
      setGpsError(errorMessage(error));
    } finally {
      setGpsBusy(false);
    }
  };

  const handlePhotoFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (photos.length >= 2) {
      toast('Puedes adjuntar hasta 2 fotos por visita.', 'error');
      return;
    }
    setPhotoBusy(true);
    try {
      const compressed = await compressImage(file, engine.lowEnd);
      const stampLabel = `${info.clientName} · ${new Date().toLocaleString('es-VE')}`;
      const stamped = await stampPhotoDataUrl(compressed.dataUrl, stampLabel).catch(() => compressed.dataUrl);
      const finalDataUrl = stamped.length <= 1_150_000 ? stamped : compressed.dataUrl;
      const finalBytes = Math.round((finalDataUrl.slice(finalDataUrl.indexOf(',') + 1).length * 3) / 4);
      setPhotos((previous) => [
        ...previous,
        {
          id: newLocalId('photo'),
          dataUrl: finalDataUrl,
          bytes: finalBytes,
          originalBytes: compressed.originalBytes,
          quality: compressed.quality,
        },
      ]);
      toast(
        `Foto optimizada: ${Math.round(compressed.originalBytes / 1024)} KB → ${Math.round(compressed.bytes / 1024)} KB`,
        'success',
      );
    } catch (error) {
      toast(errorMessage(error), 'error');
    } finally {
      setPhotoBusy(false);
    }
  };

  const stopRecording = () => {
    const recorder = recorderRef.current;
    try {
      if (recorder && recorder.state !== 'inactive') recorder.stop();
    } catch {
      // ya detenida
    }
  };
  finishRecordingRef.current = stopRecording;

  const startRecording = async () => {
    if (voice) {
      toast('Ya hay una nota de voz grabada. Elimínala para grabar otra.', 'error');
      return;
    }
    try {
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
        throw new Error('Este navegador no soporta grabación de voz.');
      }
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const supported = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'].find((type) => {
        try {
          return MediaRecorder.isTypeSupported(type);
        } catch {
          return false;
        }
      });
      const recorder = new MediaRecorder(stream, {
        ...(supported ? { mimeType: supported } : {}),
        audioBitsPerSecond: 32_000,
      });
      recorderRef.current = recorder;
      chunksRef.current = [];
      recSecondsRef.current = 0;
      setRecordSeconds(0);
      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) chunksRef.current.push(event.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((track) => track.stop());
        if (recTimerRef.current) {
          window.clearInterval(recTimerRef.current);
          recTimerRef.current = null;
        }
        setRecording(false);
        const mime = recorder.mimeType || supported || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type: mime });
        if (!blob.size) return;
        if (blob.size > 850_000) {
          toast('La nota de voz es muy pesada. Graba una nota más corta (máx. 15 s).', 'error');
          return;
        }
        void blobToDataUrl(blob)
          .then((dataUrl) =>
            setVoice({
              id: newLocalId('audio'),
              dataUrl,
              seconds: recSecondsRef.current,
              mime,
            }),
          )
          .catch((error) => toast(errorMessage(error), 'error'));
      };
      recorder.start();
      setRecording(true);
      recTimerRef.current = window.setInterval(() => {
        recSecondsRef.current += 1;
        setRecordSeconds(recSecondsRef.current);
        if (recSecondsRef.current >= 30) finishRecordingRef.current();
      }, 1000);
    } catch (error) {
      streamRef.current?.getTracks().forEach((track) => track.stop());
      toast(`No se pudo iniciar la grabación: ${errorMessage(error)}`, 'error');
    }
  };

  const saveVisit = async (skipCheckout: boolean) => {
    if (!checkin) {
      toast('Primero registra el check-in de la visita.', 'error');
      return;
    }
    if (!outcome) {
      toast('Selecciona el resultado de la visita.', 'error');
      return;
    }
    if (!reason) {
      toast('Selecciona el motivo del resultado.', 'error');
      return;
    }
    if (paymentEnabled && !paymentValidation.ok) {
      toast(paymentValidation.error, 'error');
      return;
    }
    if (photoBusy) {
      toast('Espera a que termine de comprimirse la foto.', 'error');
      return;
    }
    setSaveError(null);
    setCheckoutError(null);
    let checkout: LocalCheckpoint | null = null;
    if (!skipCheckout) {
      setSaving(true);
      try {
        const point = await getCurrentPosition(9000);
        const referencePoint = info.refGeo ?? { lat: checkin.lat, lng: checkin.lng };
        const distanceM = Math.round(haversineMeters(point.lat, point.lng, referencePoint.lat, referencePoint.lng));
        const within = distanceM <= radius;
        checkout = {
          at: new Date().toISOString(),
          lat: point.lat,
          lng: point.lng,
          accuracy: point.accuracy,
          distanceM,
          within,
          alert: !within,
          reference: info.codEntidad ? 'cliente' : 'prospecto',
          fromReference: false,
        };
      } catch (error) {
        setCheckoutError(errorMessage(error));
        setSaving(false);
        return;
      }
    }

    const visitId = newLocalId('visit');
    const chosenReason = data.outcomeReasons.find((entry) => entry.code === reason);
    const paymentPayload =
      paymentEnabled && paymentValidation.ok
        ? {
            id: newLocalId('pay'),
            cod_entidad: info.codEntidad,
            prospectId: info.prospectId,
            clientName: info.clientName,
            amountUsd: paymentValidation.amountUsd,
            amountVes: paymentValidation.amountVes,
            rate: paymentValidation.rate,
            method: paymentValidation.methodDef.id,
            reference: paymentDraft.reference.trim(),
            notes: paymentDraft.notes.trim(),
            appliesToCredit: paymentDraft.appliesToCredit,
            collectedAt: checkout?.at ?? new Date().toISOString(),
          }
        : null;
    const entries: Array<{ kind: 'photo' | 'visit'; payload: Record<string, unknown> }> = [];
    for (const photo of photos) {
      entries.push({ kind: 'photo', payload: { id: photo.id, kind: 'evidencia', dataUrl: photo.dataUrl } });
    }
    if (voice) {
      entries.push({ kind: 'photo', payload: { id: voice.id, kind: 'audio', dataUrl: voice.dataUrl } });
    }
    let signatureId: string | null = null;
    if (signatureDataUrl) {
      signatureId = newLocalId('sign');
      entries.push({ kind: 'photo', payload: { id: signatureId, kind: 'firma', dataUrl: signatureDataUrl } });
    }
    const payload = {
      id: visitId,
      routeId: info.routeId,
      stopId: info.stopId,
      cod_entidad: info.codEntidad,
      prospectId: info.prospectId,
      clientName: info.clientName,
      checkin: {
        at: checkin.at,
        lat: checkin.lat,
        lng: checkin.lng,
        accuracy: checkin.accuracy,
      },
      checkout: checkout
        ? { at: checkout.at, lat: checkout.lat, lng: checkout.lng, accuracy: checkout.accuracy }
        : null,
      outcome,
      reason,
      reasonLabel: chosenReason?.label ?? '',
      notes: notes.trim(),
      nextStep: nextStep.trim(),
      photos: photos.map((photo) => photo.id),
      voiceNoteId: voice?.id ?? null,
      signatureId,
      payment: paymentPayload,
      durationSec: checkout
        ? Math.max(0, Math.round((Date.parse(checkout.at) - Date.parse(checkin.at)) / 1000))
        : null,
      geofenceRadiusM: radius,
      geofenceAlert: Boolean(checkin.alert || checkout?.alert),
      device: deviceSummary(),
    };
    entries.push({ kind: 'visit', payload });

    setSaving(true);
    try {
      await engine.enqueueMany(entries);
      toast('Visita guardada en el dispositivo. Se sincronizará automáticamente.', 'success');
      onClose();
      if (engine.online) void engine.syncNow();
    } catch (error) {
      setSaveError(errorMessage(error));
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalShell
      title={target.type === 'stop' ? 'Visita de ruta' : target.type === 'prospect' ? 'Visita a prospecto' : 'Registrar visita'}
      subtitle={`${info.clientName}${info.zone ? ` · ${info.zone}` : ''}`}
      onClose={onClose}
      icon={<MapPin className="h-4 w-4" />}
      maxWidth="max-w-3xl"
      footer={
        checkin ? (
          <>
            <button type="button" className="btn btn-sm btn-ghost" onClick={onClose} disabled={saving}>
              Cancelar
            </button>
            <button
              type="button"
              className="btn btn-sm btn-primary"
              onClick={() => void saveVisit(false)}
              disabled={saving || !outcome || !reason || photoBusy || recording}
            >
              {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
              {saving ? 'Guardando…' : 'Finalizar visita (check-out GPS)'}
            </button>
          </>
        ) : (
          <button type="button" className="btn btn-sm btn-ghost" onClick={onClose}>
            Cerrar
          </button>
        )
      }
    >
      <div className="space-y-4 p-4">
        {/* Encabezado del cliente */}
        <div className="rounded-lg border border-line bg-abyss-900/50 p-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[13.5px] font-semibold text-mist-50">{info.clientName}</div>
              <div className="mt-0.5 text-[11.5px] text-mist-500">
                {info.address || 'Sin dirección registrada'}
                {info.zone ? ` · ${info.zone}` : ''}
              </div>
              {info.client?.rif || info.prospect?.rif ? (
                <div className="mt-0.5 text-[11px] text-mist-500">RIF {info.client?.rif ?? info.prospect?.rif}</div>
              ) : null}
            </div>
            <div className="flex flex-col items-end gap-1">
              <span className="chip">Radio de geocerca: {fmtInt(radius)} m</span>
              {info.client?.lastVisitAt && (
                <span className="text-[11px] text-mist-500">Última visita: {timeAgo(info.client.lastVisitAt)}</span>
              )}
            </div>
          </div>
          {info.client?.nextStep && (
            <div className="mt-2 rounded-md border border-line bg-abyss-925/60 px-2.5 py-1.5 text-[11.5px] text-mist-300">
              <span className="font-semibold text-mist-200">Próximo paso:</span> {info.client.nextStep}
            </div>
          )}
        </div>

        {/* Check-in */}
        {!checkin ? (
          <div className="rounded-lg border border-signal/35 bg-signal/[0.06] p-4">
            <div className="flex items-start gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-signal/40 bg-signal/10 text-signal">
                <MapPin className="h-4.5 w-4.5" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-[13px] font-semibold text-mist-50">Check-in con ubicación verificada</div>
                <p className="mt-1 text-[11.5px] leading-relaxed text-mist-400">
                  {info.refGeo
                    ? 'Se verificará que estés dentro del radio permitido respecto al local registrado. Si estás fuera, la visita se guarda con alerta de geocerca.'
                    : 'Primera visita registrada para este cliente: tu ubicación actual quedará como referencia para las próximas geocercas.'}
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    onClick={() => void runCheckin(false)}
                    disabled={gpsBusy}
                  >
                    {gpsBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <MapPin className="h-3.5 w-3.5" />}
                    {gpsBusy ? 'Obteniendo GPS…' : 'Hacer check-in con GPS'}
                  </button>
                  {info.refGeo && (
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost"
                      onClick={() => void runCheckin(true)}
                      disabled={gpsBusy}
                      title="Usa las coordenadas registradas del cliente cuando el GPS no está disponible"
                    >
                      Usar coordenadas del cliente
                    </button>
                  )}
                </div>
                {gpsError && (
                  <div className="mt-2 flex items-start gap-1.5 rounded-md border border-amber-400/30 bg-amber-400/10 px-2.5 py-2 text-[11.5px] text-amber-300">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span>{gpsError}</span>
                  </div>
                )}
              </div>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-abyss-900/50 px-3 py-2.5">
            <div className="flex flex-wrap items-center gap-2 text-[11.5px]">
              <span className="inline-flex items-center gap-1 rounded-md border border-emerald-400/35 bg-emerald-400/10 px-2 py-1 font-medium text-emerald-200">
                <CheckCircle2 className="h-3.5 w-3.5" /> Check-in {new Date(checkin.at).toLocaleTimeString('es-VE', { hour: '2-digit', minute: '2-digit' })}
              </span>
              <span className="nums text-mist-400">
                {checkin.lat.toFixed(5)}, {checkin.lng.toFixed(5)}
                {checkin.accuracy !== null ? ` · ±${checkin.accuracy} m` : checkin.fromReference ? ' · coordenadas del cliente' : ''}
              </span>
              {checkin.reference === 'primera_visita' ? (
                <span className="chip">Referencia GPS registrada</span>
              ) : checkin.distanceM !== null ? (
                <span
                  className={cn(
                    'inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium',
                    checkin.alert
                      ? 'border-rose-400/45 bg-rose-400/10 text-rose-200'
                      : 'border-emerald-400/35 bg-emerald-400/10 text-emerald-200',
                  )}
                >
                  {checkin.alert ? <ShieldAlert className="h-3 w-3" /> : <CheckCircle2 className="h-3 w-3" />}
                  {checkin.distanceM} m del local {checkin.alert ? '(fuera de geocerca)' : '(dentro)'}
                </span>
              ) : null}
            </div>
            <div className="flex items-center gap-2">
              <span className="nums rounded-md border border-signal/35 bg-signal/10 px-2.5 py-1 text-[13px] font-semibold text-signal-bright">
                {elapsedLabel}
              </span>
            </div>
          </div>
        )}

        {checkin && checkin.alert && (
          <div className="flex items-start gap-2 rounded-lg border border-rose-400/35 bg-rose-400/[0.08] px-3 py-2.5 text-[11.5px] leading-relaxed text-rose-300">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" />
            <span>
              <strong>Alerta de geocerca:</strong> el check-in se registró a {checkin.distanceM} m del local, fuera del radio de {radius} m.
              Puedes continuar, pero la visita quedará marcada para supervisión.
            </span>
          </div>
        )}

        {/* Crédito e inventario en tiempo real */}
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="rounded-lg border border-line bg-abyss-900/40 p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-mist-500">
                <CreditCard className="h-3.5 w-3.5" /> Crédito del cliente
              </span>
              {credit && <span className={cn('rounded border px-1.5 py-0.5 text-[10px] font-semibold', creditMeta(credit.status).tone)}>{creditMeta(credit.status).label}</span>}
            </div>
            {credit && credit.status !== 'sin_credito' ? (
              <div className="mt-2 grid grid-cols-3 gap-2 text-center">
                <div>
                  <div className="nums text-[12.5px] font-semibold text-mist-100">{fmtFieldUsd(credit.limitUsd)}</div>
                  <div className="text-[10px] text-mist-500">Cupo</div>
                </div>
                <div>
                  <div className={cn('nums text-[12.5px] font-semibold', credit.status === 'vencido' || credit.status === 'excedido' ? 'text-rose-300' : 'text-mist-100')}>
                    {fmtFieldUsd(credit.balanceUsd)}
                  </div>
                  <div className="text-[10px] text-mist-500">Saldo</div>
                </div>
                <div>
                  <div className="nums text-[12.5px] font-semibold text-emerald-200">{fmtFieldUsd(credit.availableUsd)}</div>
                  <div className="text-[10px] text-mist-500">Disponible</div>
                </div>
              </div>
            ) : (
              <p className="mt-2 text-[11.5px] text-mist-500">Sin línea de crédito asignada. Puedes cobrar en efectivo o mixto.</p>
            )}
            {credit?.dueDate && credit.status !== 'sin_credito' && (
              <p className="mt-1.5 text-[10.5px] text-mist-500">Vence: {credit.dueDate}</p>
            )}
          </div>
          <div className="rounded-lg border border-line bg-abyss-900/40 p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-mist-500">
                <Package className="h-3.5 w-3.5" /> Inventario disponible
              </span>
              <span className="nums text-[11px] text-mist-400">{fmtInt(availableUnits)} und</span>
            </div>
            {lowStock.length > 0 ? (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {lowStock.slice(0, 4).map((item) => (
                  <span key={item.sku} className="rounded border border-amber-400/40 bg-amber-400/10 px-1.5 py-0.5 text-[10.5px] font-medium text-amber-200">
                    {item.name.split(' ').slice(0, 2).join(' ')}: {fmtInt(item.available)}
                  </span>
                ))}
                {lowStock.length > 4 && <span className="text-[10.5px] text-mist-500">+{lowStock.length - 4} más</span>}
              </div>
            ) : (
              <p className="mt-2 text-[11.5px] text-mist-500">Stock saludable en los {data.inventory.length} productos de la cartera.</p>
            )}
            <p className="mt-1.5 text-[10.5px] text-mist-500">Se actualiza al sincronizar con el sistema central.</p>
          </div>
        </div>

        {/* Resultado obligatorio */}
        <div className="space-y-3">
          <div>
            <div className="label mb-1.5">
              Resultado de la visita <span className="text-rose-300">*</span>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              {(['efectiva', 'sin_gestion'] as FieldOutcome[]).map((value) => {
                const active = outcome === value;
                const title = value === 'efectiva' ? 'Visita efectiva' : 'No venta / Sin gestión';
                const description =
                  value === 'efectiva'
                    ? 'Pedido, cotización, cobranza, fidelización u otra gestión concreta.'
                    : 'Local cerrado, encargado ausente, falta de liquidez u otro motivo.';
                return (
                  <button
                    key={value}
                    type="button"
                    onClick={() => {
                      setOutcome(value);
                      setReason('');
                    }}
                    aria-pressed={active}
                    className={cn(
                      'rounded-lg border p-3 text-left transition-colors',
                      active
                        ? value === 'efectiva'
                          ? 'border-emerald-400/60 bg-emerald-400/10'
                          : 'border-amber-400/60 bg-amber-400/10'
                        : 'border-line bg-abyss-900/40 hover:border-line-strong',
                    )}
                  >
                    <div className="flex items-center gap-2 text-[12.5px] font-semibold text-mist-50">
                      <span className={cn('h-2.5 w-2.5 rounded-full', value === 'efectiva' ? 'bg-emerald-400' : 'bg-amber-400', !active && 'opacity-50')} />
                      {title}
                    </div>
                    <p className="mt-1 text-[11px] leading-snug text-mist-500">{description}</p>
                  </button>
                );
              })}
            </div>
          </div>

          {outcome && (
            <div>
              <label className="label" htmlFor="visit-reason">
                Motivo <span className="text-rose-300">*</span>
              </label>
              <select
                id="visit-reason"
                className="input mt-1"
                value={reason}
                onChange={(event) => setReason(event.target.value)}
              >
                <option value="">Selecciona un motivo…</option>
                {reasonsForOutcome.map((entry) => (
                  <option key={entry.code} value={entry.code}>
                    {entry.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <div className="flex items-center justify-between gap-2">
                <label className="label" htmlFor="visit-notes">
                  Notas de la visita
                </label>
                <DictationButton onText={(text) => setNotes((prev) => (prev ? `${prev} ${text}` : text))} />
              </div>
              <textarea
                id="visit-notes"
                className="input mt-1 min-h-[74px] resize-y"
                placeholder="Qué conversó, exhibición, precios de competencia…"
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                maxLength={1500}
              />
            </div>
            <div>
              <div className="flex items-center justify-between gap-2">
                <label className="label" htmlFor="visit-next">
                  Próximo paso / próxima visita
                </label>
                <DictationButton onText={(text) => setNextStep((prev) => (prev ? `${prev} ${text}` : text))} />
              </div>
              <textarea
                id="visit-next"
                className="input mt-1 min-h-[74px] resize-y"
                placeholder="Ej. Volver el viernes con pedido de reposición"
                value={nextStep}
                onChange={(event) => setNextStep(event.target.value)}
                maxLength={600}
              />
            </div>
          </div>
          <div className="rounded-lg border border-line bg-abyss-900/35 p-3">
            <SignaturePad
              onChange={setSignatureDataUrl}
              label="Firma del cliente (opcional)"
              height={110}
            />
          </div>
        </div>

        {/* Evidencia: fotos y nota de voz */}
        <div className="space-y-2">
          <div className="label">Evidencia (opcional)</div>
          <div className="flex flex-wrap items-center gap-2">
            <label className={cn('btn btn-sm btn-ghost', (photoBusy || photos.length >= 2) && 'pointer-events-none opacity-50')}>
              {photoBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Camera className="h-3.5 w-3.5" />}
              {photoBusy ? 'Optimizando foto…' : `Tomar foto (${photos.length}/2)`}
              <input
                type="file"
                accept="image/*"
                capture="environment"
                className="hidden"
                disabled={photoBusy || photos.length >= 2}
                onChange={(event) => void handlePhotoFile(event)}
              />
            </label>
            {!voice && !recording && (
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => void startRecording()}>
                <Mic className="h-3.5 w-3.5" /> Grabar nota de voz
              </button>
            )}
            {recording && (
              <button type="button" className="btn btn-sm btn-danger" onClick={stopRecording}>
                <Square className="h-3.5 w-3.5" /> Detener grabación ({recordSeconds}s / 30s)
              </button>
            )}
            {voice && (
              <div className="flex flex-wrap items-center gap-2 rounded-lg border border-line bg-abyss-900/50 px-2.5 py-1.5">
                <Mic className="h-3.5 w-3.5 text-signal" />
                <span className="text-[11.5px] text-mist-300">Nota de voz · {voice.seconds}s</span>
                <audio controls src={voice.dataUrl} className="h-7 max-w-[180px]" />
                <button type="button" className="btn btn-xs btn-ghost !px-1" onClick={() => setVoice(null)} aria-label="Eliminar nota de voz">
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
          </div>
          {engine.lowEnd && (
            <p className="text-[10.5px] text-mist-500">
              Modo ahorro activo: las fotos se reducen a 800 px y ~210 KB para ahorrar datos y batería.
            </p>
          )}
          {photos.length > 0 && (
            <div className="grid grid-cols-2 gap-2 sm:max-w-md">
              {photos.map((photo) => (
                <div key={photo.id} className="relative overflow-hidden rounded-lg border border-line">
                  <img src={photo.dataUrl} alt="Evidencia de la visita" className="h-28 w-full object-cover" />
                  <span className="absolute bottom-1 left-1 rounded bg-black/65 px-1.5 py-0.5 text-[9.5px] text-white">
                    {Math.round(photo.bytes / 1024)} KB · q{photo.quality.toFixed(2)}
                  </span>
                  <button
                    type="button"
                    className="absolute right-1 top-1 flex h-6 w-6 items-center justify-center rounded-md bg-black/65 text-white hover:bg-rose-500"
                    onClick={() => setPhotos((previous) => previous.filter((entry) => entry.id !== photo.id))}
                    aria-label="Quitar foto"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Cobranza */}
        <div className="rounded-lg border border-line bg-abyss-900/40 p-3">
          <label className="flex cursor-pointer items-center justify-between gap-3">
            <span className="flex items-center gap-2 text-[12.5px] font-semibold text-mist-100">
              <Banknote className="h-4 w-4 text-emerald-300" /> Registrar cobranza en esta visita
            </span>
            <input
              type="checkbox"
              className="h-4 w-4 accent-[var(--accent)]"
              checked={paymentEnabled}
              onChange={(event) => setPaymentEnabled(event.target.checked)}
            />
          </label>
          <p className="mt-1 text-[11px] leading-relaxed text-mist-500">
            Dólares, bolívares o pago mixto con tasa Bs/USD. Si el cliente tiene crédito puedes imputar el abono a su saldo.
          </p>
          {paymentEnabled && (
            <div className="mt-3">
              <PaymentEditor
                draft={paymentDraft}
                onChange={setPaymentDraft}
                methods={data.paymentMethods}
                clientLabel={info.clientName}
                credit={credit}
                lastRate={data.settings.lastRate}
              />
              {paymentValidation.ok && (
                <p className="mt-2 text-[11px] text-mist-500">
                  Se registrará el cobro como <span className="font-medium text-mist-300">{paymentValidation.methodDef.label}</span> ({currencyLabel(paymentValidation.currency)}) por {fmtFieldUsd(paymentValidation.totalUsd)}.
                </p>
              )}
            </div>
          )}
        </div>

        {checkoutError && (
          <div className="flex flex-col gap-2 rounded-lg border border-amber-400/35 bg-amber-400/10 px-3 py-2.5 text-[11.5px] text-amber-300">
            <div className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>No se pudo obtener el check-out: {checkoutError}</span>
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn btn-xs" onClick={() => void saveVisit(false)}>
                Reintentar check-out
              </button>
              <button type="button" className="btn btn-xs btn-ghost" onClick={() => void saveVisit(true)}>
                Guardar sin check-out (GPS no disponible)
              </button>
            </div>
          </div>
        )}
        {saveError && (
          <div className="rounded-lg border border-rose-400/35 bg-rose-400/10 px-3 py-2 text-[11.5px] text-rose-200">{saveError}</div>
        )}
        {!checkin && (
          <p className="flex items-start gap-1.5 text-[11px] leading-snug text-mist-500">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            El resultado, motivo y evidencias se habilitan después del check-in. Todo se guarda cifrado en el dispositivo y se sincroniza al recuperar señal.
          </p>
        )}
      </div>
    </ModalShell>
  );
}

/* ------------------------------------------------------------------ */
/* Alta rápida de prospecto                                             */
/* ------------------------------------------------------------------ */

export function ProspectModal({ engine, onClose }: { engine: FieldEngine; onClose: () => void }) {
  const { toast } = useApp();
  const data = engine.data;
  const [name, setName] = useState('');
  const [rif, setRif] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [zone, setZone] = useState('');
  const [lat, setLat] = useState('');
  const [lng, setLng] = useState('');
  const [notes, setNotes] = useState('');
  const [gpsBusy, setGpsBusy] = useState(false);
  const [gpsMessage, setGpsMessage] = useState<string | null>(null);
  const [photo, setPhoto] = useState<VisitPhoto | null>(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [saving, setSaving] = useState(false);

  const zones = useMemo(() => {
    const set = new Set<string>();
    for (const client of data?.clients ?? []) if (client.zone) set.add(client.zone);
    return [...set].sort((a, b) => a.localeCompare(b, 'es'));
  }, [data]);

  const captureGps = async () => {
    setGpsBusy(true);
    setGpsMessage(null);
    try {
      const point = await getCurrentPosition(8000);
      setLat(point.lat.toFixed(6));
      setLng(point.lng.toFixed(6));
      setGpsMessage(`Ubicación capturada${point.accuracy !== null ? ` (±${point.accuracy} m)` : ''}`);
    } catch (error) {
      setGpsMessage(errorMessage(error));
    } finally {
      setGpsBusy(false);
    }
  };

  const handlePhotoFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setPhotoBusy(true);
    try {
      const compressed = await compressImage(file, engine.lowEnd);
      setPhoto({
        id: newLocalId('photo'),
        dataUrl: compressed.dataUrl,
        bytes: compressed.bytes,
        originalBytes: compressed.originalBytes,
        quality: compressed.quality,
      });
    } catch (error) {
      toast(errorMessage(error), 'error');
    } finally {
      setPhotoBusy(false);
    }
  };

  const saveProspect = async () => {
    if (name.trim().length < 2) {
      toast('El nombre del prospecto es obligatorio.', 'error');
      return;
    }
    const hasLat = lat.trim() !== '';
    const hasLng = lng.trim() !== '';
    if (hasLat !== hasLng) {
      toast('Indica latitud y longitud juntas, o déjalas vacías.', 'error');
      return;
    }
    let latNum: number | null = null;
    let lngNum: number | null = null;
    if (hasLat && hasLng) {
      latNum = Number(lat.replace(',', '.'));
      lngNum = Number(lng.replace(',', '.'));
      if (!Number.isFinite(latNum) || !Number.isFinite(lngNum) || Math.abs(latNum) > 90 || Math.abs(lngNum) > 180) {
        toast('Coordenadas GPS inválidas.', 'error');
        return;
      }
    }
    if (photoBusy) {
      toast('Espera a que termine de comprimirse la foto.', 'error');
      return;
    }
    const prospectId = newLocalId('prsp');
    const entries: Array<{ kind: 'photo' | 'prospect'; payload: Record<string, unknown> }> = [];
    if (photo) entries.push({ kind: 'photo', payload: { id: photo.id, kind: 'prospecto', dataUrl: photo.dataUrl } });
    entries.push({
      kind: 'prospect',
      payload: {
        id: prospectId,
        name: name.trim(),
        rif: rif.trim(),
        phone: phone.trim(),
        address: address.trim(),
        zone: zone.trim(),
        lat: latNum,
        lng: lngNum,
        photoId: photo?.id ?? null,
        notes: notes.trim(),
      },
    });
    setSaving(true);
    try {
      await engine.enqueueMany(entries);
      toast('Prospecto guardado en el dispositivo.', 'success');
      onClose();
      if (engine.online) void engine.syncNow();
    } catch (error) {
      toast(errorMessage(error), 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalShell
      title="Nuevo prospecto en calle"
      subtitle="Alta rápida: nombre, RIF, teléfono, GPS y foto de fachada"
      onClose={onClose}
      icon={<MapPin className="h-4 w-4" />}
      footer={
        <>
          <button type="button" className="btn btn-sm btn-ghost" onClick={onClose} disabled={saving}>
            Cancelar
          </button>
          <button type="button" className="btn btn-sm btn-primary" onClick={() => void saveProspect()} disabled={saving || photoBusy}>
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
            Guardar prospecto
          </button>
        </>
      }
    >
      <div className="space-y-3 p-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className="label" htmlFor="prospect-name">
              Nombre del negocio <span className="text-rose-300">*</span>
            </label>
            <input
              id="prospect-name"
              className="input mt-1"
              placeholder="Ej. Bodega La Esquina"
              value={name}
              onChange={(event) => setName(event.target.value)}
              maxLength={160}
            />
          </div>
          <div>
            <label className="label" htmlFor="prospect-rif">
              RIF
            </label>
            <input
              id="prospect-rif"
              className="input mt-1"
              placeholder="J-30123456-7"
              value={rif}
              onChange={(event) => setRif(event.target.value)}
              maxLength={40}
            />
          </div>
          <div>
            <label className="label" htmlFor="prospect-phone">
              Teléfono
            </label>
            <div className="mt-1 flex gap-2">
              <input
                id="prospect-phone"
                className="input"
                placeholder="0412-5550101"
                value={phone}
                onChange={(event) => setPhone(event.target.value)}
                maxLength={60}
              />
              {phone.trim() && (
                <a
                  href={waPhoneUrl(phone)}
                  target="_blank"
                  rel="noreferrer"
                  className="btn btn-sm btn-ghost"
                  title="Abrir WhatsApp"
                >
                  <Phone className="h-3.5 w-3.5" />
                </a>
              )}
            </div>
          </div>
          <div>
            <label className="label" htmlFor="prospect-address">
              Dirección
            </label>
            <input
              id="prospect-address"
              className="input mt-1"
              placeholder="Calle, local, punto de referencia"
              value={address}
              onChange={(event) => setAddress(event.target.value)}
              maxLength={300}
            />
          </div>
          <div>
            <label className="label" htmlFor="prospect-zone">
              Zona / municipio
            </label>
            <input
              id="prospect-zone"
              className="input mt-1"
              list="prospect-zones"
              placeholder="Ej. Carabobo / Valencia"
              value={zone}
              onChange={(event) => setZone(event.target.value)}
              maxLength={120}
            />
            <datalist id="prospect-zones">
              {zones.map((value) => (
                <option key={value} value={value} />
              ))}
            </datalist>
          </div>
        </div>

        <div className="rounded-lg border border-line bg-abyss-900/40 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[12px] font-semibold text-mist-100">Ubicación GPS del negocio</span>
            <button type="button" className="btn btn-xs btn-ghost" onClick={() => void captureGps()} disabled={gpsBusy}>
              {gpsBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <MapPin className="h-3.5 w-3.5" />}
              {gpsBusy ? 'Buscando GPS…' : 'Capturar mi ubicación'}
            </button>
          </div>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <div>
              <label className="label" htmlFor="prospect-lat">
                Latitud
              </label>
              <input
                id="prospect-lat"
                className="input mt-1"
                type="number"
                step="0.000001"
                inputMode="decimal"
                placeholder="10.480600"
                value={lat}
                onChange={(event) => setLat(event.target.value)}
              />
            </div>
            <div>
              <label className="label" htmlFor="prospect-lng">
                Longitud
              </label>
              <input
                id="prospect-lng"
                className="input mt-1"
                type="number"
                step="0.000001"
                inputMode="decimal"
                placeholder="-66.903600"
                value={lng}
                onChange={(event) => setLng(event.target.value)}
              />
            </div>
          </div>
          {gpsMessage && <p className="mt-1.5 text-[11px] text-mist-500">{gpsMessage}</p>}
        </div>

        <div>
          <div className="label">Foto de fachada (opcional)</div>
          <div className="mt-1.5 flex flex-wrap items-start gap-3">
            <label className={cn('btn btn-sm btn-ghost', (photoBusy || photo) && 'pointer-events-none opacity-50')}>
              {photoBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Camera className="h-3.5 w-3.5" />}
              {photoBusy ? 'Optimizando…' : photo ? 'Cambiar foto' : 'Tomar foto de fachada'}
              <input
                type="file"
                accept="image/*"
                capture="environment"
                className="hidden"
                disabled={photoBusy || Boolean(photo)}
                onChange={(event) => void handlePhotoFile(event)}
              />
            </label>
            {photo && (
              <div className="relative overflow-hidden rounded-lg border border-line">
                <img src={photo.dataUrl} alt="Fachada del prospecto" className="h-24 w-36 object-cover" />
                <button
                  type="button"
                  className="absolute right-1 top-1 flex h-6 w-6 items-center justify-center rounded-md bg-black/65 text-white hover:bg-rose-500"
                  onClick={() => setPhoto(null)}
                  aria-label="Quitar foto"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
                <span className="absolute bottom-1 left-1 rounded bg-black/65 px-1.5 py-0.5 text-[9.5px] text-white">
                  {Math.round(photo.bytes / 1024)} KB
                </span>
              </div>
            )}
          </div>
          {photo && (
            <p className="mt-1 text-[10.5px] text-mist-500">
              <FileImage className="mr-1 inline h-3 w-3" />
              Imagen comprimida en el dispositivo ({Math.round(photo.originalBytes / 1024)} KB → {Math.round(photo.bytes / 1024)} KB).
            </p>
          )}
        </div>

        <div>
          <div className="flex items-center justify-between gap-2">
            <label className="label" htmlFor="prospect-notes">
              Notas
            </label>
            <DictationButton onText={(text) => setNotes((prev) => (prev ? `${prev} ${text}` : text))} />
          </div>
          <textarea
            id="prospect-notes"
            className="input mt-1 min-h-[64px] resize-y"
            placeholder="Productos que maneja, contacto, referencias del local…"
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            maxLength={1000}
          />
        </div>
        <p className="flex items-start gap-1.5 text-[11px] leading-snug text-mist-500">
          <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-signal" />
          El prospecto queda disponible sin conexión para visitarlo de inmediato. Se sincroniza automáticamente cuando haya señal.
        </p>
      </div>
    </ModalShell>
  );
}

/* ------------------------------------------------------------------ */
/* Cobro independiente (sin visita)                                     */
/* ------------------------------------------------------------------ */

export function PaymentModal({
  engine,
  onClose,
  initialClientCod,
}: {
  engine: FieldEngine;
  onClose: () => void;
  initialClientCod?: string;
}) {
  const { toast } = useApp();
  const data = engine.data;
  const [draft, setDraft] = useState<PaymentDraft>(() =>
    emptyPaymentDraft(data?.paymentMethods ?? [], data?.settings.lastRate ?? 0, initialClientCod ?? ''),
  );
  const [saving, setSaving] = useState(false);
  if (!data) return null;
  const client = data.clients.find((entry) => entry.cod_entidad === draft.clientCod) ?? null;
  const validation = validatePaymentDraft(draft, data.paymentMethods);

  const savePayment = async () => {
    if (!client) {
      toast('Selecciona el cliente del cobro.', 'error');
      return;
    }
    if (!validation.ok) {
      toast(validation.error, 'error');
      return;
    }
    setSaving(true);
    try {
      await engine.enqueue('payment', {
        id: newLocalId('pay'),
        cod_entidad: client.cod_entidad,
        clientName: client.razon_social,
        amountUsd: validation.amountUsd,
        amountVes: validation.amountVes,
        rate: validation.rate,
        method: validation.methodDef.id,
        reference: draft.reference.trim(),
        notes: draft.notes.trim(),
        appliesToCredit: draft.appliesToCredit,
        collectedAt: new Date().toISOString(),
        device: deviceSummary(),
      });
      toast('Cobro guardado en el dispositivo.', 'success');
      onClose();
      if (engine.online) void engine.syncNow();
    } catch (error) {
      toast(errorMessage(error), 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalShell
      title="Registrar cobranza"
      subtitle="Control multimoneda: USD, bolívares o mixto con tasa Bs/USD"
      onClose={onClose}
      icon={<Banknote className="h-4 w-4" />}
      footer={
        <>
          <button type="button" className="btn btn-sm btn-ghost" onClick={onClose} disabled={saving}>
            Cancelar
          </button>
          <button type="button" className="btn btn-sm btn-primary" onClick={() => void savePayment()} disabled={saving || !client}>
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
            Guardar cobro
          </button>
        </>
      }
    >
      <div className="space-y-3 p-4">
        <PaymentEditor
          draft={draft}
          onChange={setDraft}
          methods={data.paymentMethods}
          clients={data.clients}
          credit={client?.credit ?? null}
          lastRate={data.settings.lastRate}
        />
        <p className="flex items-start gap-1.5 text-[11px] leading-snug text-mist-500">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          Se guarda cifrado en la cola local y se sincroniza automáticamente. Si el cliente tiene crédito, el abono reduce su saldo al sincronizar.
        </p>
      </div>
    </ModalShell>
  );
}

/* ------------------------------------------------------------------ */
/* Crédito y cartera (supervisión)                                      */
/* ------------------------------------------------------------------ */

export interface CreditTarget {
  cod_entidad: string;
  razon_social: string;
  rif?: string | null;
  zone?: string;
  credit: CreditStatus;
}

async function stampPhotoDataUrl(dataUrl: string, label: string): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth || img.width;
        canvas.height = img.naturalHeight || img.height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(dataUrl);
          return;
        }
        ctx.drawImage(img, 0, 0);
        const barHeight = Math.max(26, Math.round(canvas.height * 0.085));
        ctx.fillStyle = 'rgba(0, 0, 0, 0.58)';
        ctx.fillRect(0, canvas.height - barHeight, canvas.width, barHeight);
        ctx.fillStyle = '#ffffff';
        const fontSize = Math.max(12, Math.round(canvas.width * 0.022));
        ctx.font = `600 ${fontSize}px sans-serif`;
        ctx.textBaseline = 'middle';
        ctx.fillText(label.slice(0, 90), 10, canvas.height - barHeight / 2);
        resolve(canvas.toDataURL('image/jpeg', 0.72));
      } catch {
        resolve(dataUrl);
      }
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

export function CreditModal({
  engine,
  onClose,
  fixedClient,
}: {
  engine: FieldEngine;
  onClose: () => void;
  fixedClient?: CreditTarget | null;
}) {
  const { toast } = useApp();
  const data = engine.data;
  const [clientCod, setClientCod] = useState(fixedClient?.cod_entidad ?? '');
  const [filter, setFilter] = useState('');
  const [limitUsd, setLimitUsd] = useState(String(fixedClient?.credit.limitUsd ?? ''));
  const [balanceUsd, setBalanceUsd] = useState(String(fixedClient?.credit.balanceUsd ?? ''));
  const [dueDate, setDueDate] = useState(fixedClient?.credit.dueDate ?? '');
  const [notes, setNotes] = useState(fixedClient?.credit.notes ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!data) return null;
  const clientOptions: CreditTarget[] = [
    ...data.clients,
    ...data.creditAccounts
      .filter((account) => !data.clients.some((client) => client.cod_entidad === account.cod_entidad))
      .map((account) => ({
        cod_entidad: account.cod_entidad,
        razon_social: account.razon_social,
        zone: 'Cartera del equipo',
        credit: {
          cod_entidad: account.cod_entidad,
          limitUsd: account.limitUsd,
          balanceUsd: account.balanceUsd,
          availableUsd: account.availableUsd,
          dueDate: account.dueDate,
          status: account.status,
          notes: account.notes,
          updatedAt: account.updatedAt,
        } as CreditStatus,
      })),
  ];
  const client = fixedClient ?? clientOptions.find((entry) => entry.cod_entidad === clientCod) ?? null;
  const query = filter.trim().toLowerCase();
  const filteredClients = query
    ? clientOptions.filter((entry) =>
        `${entry.razon_social} ${entry.rif ?? ''} ${entry.cod_entidad} ${entry.zone ?? ''}`.toLowerCase().includes(query),
      )
    : clientOptions;

  const selectClient = (cod: string) => {
    setClientCod(cod);
    const found = clientOptions.find((entry) => entry.cod_entidad === cod);
    if (found) {
      setLimitUsd(found.credit.limitUsd > 0 ? String(found.credit.limitUsd) : '');
      setBalanceUsd(found.credit.balanceUsd > 0 ? String(found.credit.balanceUsd) : '');
      setDueDate(found.credit.dueDate ?? '');
      setNotes(found.credit.notes ?? '');
    }
  };

  const save = async () => {
    if (!client) {
      toast('Selecciona un cliente.', 'error');
      return;
    }
    setError(null);
    const limit = Number(limitUsd.replace(',', '.')) || 0;
    const balance = Number(balanceUsd.replace(',', '.')) || 0;
    if (limit < 0 || balance < 0) {
      setError('Los montos no pueden ser negativos.');
      return;
    }
    setSaving(true);
    try {
      await api.patch(`/field/credit/${encodeURIComponent(client.cod_entidad)}`, {
        limitUsd: limit,
        balanceUsd: balance,
        dueDate: dueDate || null,
        notes: notes.trim(),
      });
      toast('Crédito actualizado.', 'success');
      await engine.refresh();
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const preview = Number(balanceUsd.replace(',', '.')) || 0;
  const limitPreview = Number(limitUsd.replace(',', '.')) || 0;
  const previewStatus = preview > limitPreview && limitPreview >= 0 ? 'excedido' : preview <= 0 ? 'al_dia' : 'corriente';

  return (
    <ModalShell
      title="Cupo y saldo de crédito"
      subtitle="Control estricto de cartera: límite, saldo, vencimiento y notas"
      onClose={onClose}
      icon={<CreditCard className="h-4 w-4" />}
      footer={
        <>
          <button type="button" className="btn btn-sm btn-ghost" onClick={onClose} disabled={saving}>
            Cancelar
          </button>
          <button type="button" className="btn btn-sm btn-primary" onClick={() => void save()} disabled={saving || !client || !engine.online}>
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
            Guardar crédito
          </button>
        </>
      }
    >
      <div className="space-y-3 p-4">
        {!fixedClient && (
          <div>
            <label className="label" htmlFor="credit-filter">
              Cliente <span className="text-rose-300">*</span>
            </label>
            <div className="mt-1 grid gap-2 sm:grid-cols-2">
              <input
                id="credit-filter"
                className="input"
                placeholder="Filtrar por nombre, RIF o zona…"
                value={filter}
                onChange={(event) => setFilter(event.target.value)}
              />
              <select className="input" aria-label="Cliente" value={clientCod} onChange={(event) => selectClient(event.target.value)}>
                <option value="">Selecciona un cliente…</option>
                {filteredClients.slice(0, 250).map((entry) => (
                  <option key={entry.cod_entidad} value={entry.cod_entidad}>
                    {entry.razon_social} · {entry.zone || 'Sin zona'}
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}
        {client && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-abyss-900/50 px-3 py-2">
            <div>
              <div className="text-[12.5px] font-semibold text-mist-100">{client.razon_social}</div>
              <div className="text-[11px] text-mist-500">
                {client.rif ? `RIF ${client.rif}` : 'Cliente de cartera'}
                {client.zone ? ` · ${client.zone}` : ''}
              </div>
            </div>
            <span className={cn('rounded border px-2 py-0.5 text-[10.5px] font-semibold', creditMeta(fixedClient?.credit.status ?? client.credit.status).tone)}>
              {creditMeta(fixedClient?.credit.status ?? client.credit.status).label}
            </span>
          </div>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="credit-limit">
              Límite de crédito (USD)
            </label>
            <input
              id="credit-limit"
              className="input mt-1"
              type="number"
              min="0"
              step="0.01"
              inputMode="decimal"
              placeholder="0,00"
              value={limitUsd}
              onChange={(event) => setLimitUsd(event.target.value)}
            />
          </div>
          <div>
            <label className="label" htmlFor="credit-balance">
              Saldo actual (USD)
            </label>
            <input
              id="credit-balance"
              className="input mt-1"
              type="number"
              min="0"
              step="0.01"
              inputMode="decimal"
              placeholder="0,00"
              value={balanceUsd}
              onChange={(event) => setBalanceUsd(event.target.value)}
            />
          </div>
          <div>
            <label className="label" htmlFor="credit-due">
              Vencimiento
            </label>
            <input
              id="credit-due"
              className="input mt-1"
              type="date"
              value={dueDate}
              onChange={(event) => setDueDate(event.target.value)}
            />
          </div>
          <div>
            <label className="label" htmlFor="credit-notes">
              Notas
            </label>
            <input
              id="credit-notes"
              className="input mt-1"
              placeholder="Condiciones, plazo, acuerdo de pago…"
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              maxLength={400}
            />
          </div>
        </div>
        <div className="rounded-lg border border-line bg-abyss-925/60 px-3 py-2 text-[11.5px] text-mist-400">
          Disponible resultante: <span className="nums font-semibold text-mist-100">{fmtFieldUsd(Math.max(0, limitPreview - preview))}</span>
          {' · '}Saldo: <span className="nums font-semibold text-mist-100">{fmtFieldUsd(preview)}</span>
          {preview > limitPreview && <span className="ml-2 text-rose-300">Saldo excedido ({previewStatus})</span>}
          {!engine.online && <span className="ml-2 text-amber-200">Requiere conexión para guardar.</span>}
        </div>
        {error && (
          <div className="flex items-start gap-1.5 rounded-lg border border-rose-400/35 bg-rose-400/10 px-3 py-2 text-[11.5px] text-rose-200">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {error}
          </div>
        )}
      </div>
    </ModalShell>
  );
}

/* ------------------------------------------------------------------ */
/* Ajuste de inventario                                                 */
/* ------------------------------------------------------------------ */

export function InventoryEditModal({
  engine,
  sku,
  onClose,
}: {
  engine: FieldEngine;
  sku: string;
  onClose: () => void;
}) {
  const { toast } = useApp();
  const item = engine.data?.inventory.find((entry) => entry.sku === sku) ?? null;
  const [stock, setStock] = useState(String(item?.stock ?? ''));
  const [reserved, setReserved] = useState(String(item?.reserved ?? ''));
  const [priceUsd, setPriceUsd] = useState(String(item?.priceUsd ?? ''));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!item) return null;
  const stockNum = Math.max(0, Math.round(Number(stock.replace(',', '.')) || 0));
  const reservedNum = Math.max(0, Math.round(Number(reserved.replace(',', '.')) || 0));
  const priceNum = Math.max(0, Number(priceUsd.replace(',', '.')) || 0);
  const available = Math.max(0, stockNum - reservedNum);

  const save = async () => {
    if (reservedNum > stockNum) {
      setError('Lo reservado no puede superar el stock total.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await api.patch(`/field/inventory/${encodeURIComponent(item.sku)}`, {
        stock: stockNum,
        reserved: reservedNum,
        priceUsd: priceNum,
      });
      toast(`Inventario de ${item.sku} actualizado.`, 'success');
      await engine.refresh();
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalShell
      title={`Ajustar inventario · ${item.sku}`}
      subtitle={item.name}
      onClose={onClose}
      icon={<Package className="h-4 w-4" />}
      maxWidth="max-w-lg"
      footer={
        <>
          <button type="button" className="btn btn-sm btn-ghost" onClick={onClose} disabled={saving}>
            Cancelar
          </button>
          <button type="button" className="btn btn-sm btn-primary" onClick={() => void save()} disabled={saving || !engine.online}>
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
            Guardar inventario
          </button>
        </>
      }
    >
      <div className="space-y-3 p-4">
        <div className="grid gap-3 sm:grid-cols-3">
          <div>
            <label className="label" htmlFor="inv-stock">
              Stock total
            </label>
            <input
              id="inv-stock"
              className="input mt-1"
              type="number"
              min="0"
              step="1"
              inputMode="numeric"
              value={stock}
              onChange={(event) => setStock(event.target.value)}
            />
          </div>
          <div>
            <label className="label" htmlFor="inv-reserved">
              Reservado
            </label>
            <input
              id="inv-reserved"
              className="input mt-1"
              type="number"
              min="0"
              step="1"
              inputMode="numeric"
              value={reserved}
              onChange={(event) => setReserved(event.target.value)}
            />
          </div>
          <div>
            <label className="label" htmlFor="inv-price">
              Precio USD
            </label>
            <input
              id="inv-price"
              className="input mt-1"
              type="number"
              min="0"
              step="0.01"
              inputMode="decimal"
              value={priceUsd}
              onChange={(event) => setPriceUsd(event.target.value)}
            />
          </div>
        </div>
        <div className="rounded-lg border border-line bg-abyss-925/60 px-3 py-2 text-[11.5px] text-mist-400">
          Disponible resultante: <span className="nums font-semibold text-mist-100">{fmtInt(available)}</span> {item.unit}
          {available <= 20 && <span className="ml-2 text-amber-200">Stock bajo</span>}
          {!engine.online && <span className="ml-2 text-amber-200">Requiere conexión para guardar.</span>}
        </div>
        {error && (
          <div className="flex items-start gap-1.5 rounded-lg border border-rose-400/35 bg-rose-400/10 px-3 py-2 text-[11.5px] text-rose-200">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {error}
          </div>
        )}
      </div>
    </ModalShell>
  );
}

export function InventoryCreateModal({
  engine,
  onClose,
}: {
  engine: FieldEngine;
  onClose: () => void;
}) {
  const { toast } = useApp();
  const [sku, setSku] = useState('');
  const [name, setName] = useState('');
  const [category, setCategory] = useState('General');
  const [unit, setUnit] = useState('unidad');
  const [barcode, setBarcode] = useState('');
  const [stock, setStock] = useState('0');
  const [reserved, setReserved] = useState('0');
  const [priceUsd, setPriceUsd] = useState('0');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    const skuClean = sku.trim().toUpperCase();
    if (!/^[A-Z0-9][A-Z0-9._-]{1,39}$/.test(skuClean)) {
      setError('SKU inválido (2 a 40 caracteres: letras, números, punto, guion o guion bajo).');
      return;
    }
    if (name.trim().length < 2) {
      setError('Indica el nombre del producto.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await api.post('/field/inventory', {
        sku: skuClean,
        name: name.trim(),
        category: category.trim() || 'General',
        unit: unit.trim() || 'unidad',
        barcode: barcode.trim(),
        stock: Math.max(0, Math.round(Number(stock) || 0)),
        reserved: Math.max(0, Math.round(Number(reserved) || 0)),
        priceUsd: Math.max(0, Number(priceUsd.replace(',', '.')) || 0),
      });
      toast(`Producto local ${skuClean} guardado.`, 'success');
      await engine.refresh();
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalShell
      title="Nuevo producto local"
      subtitle="Catálogo local de apoyo comercial"
      onClose={onClose}
      icon={<Package className="h-4 w-4" />}
      maxWidth="max-w-lg"
      footer={
        <>
          <button type="button" className="btn btn-sm btn-ghost" onClick={onClose} disabled={saving}>
            Cancelar
          </button>
          <button type="button" className="btn btn-sm btn-primary" onClick={() => void save()} disabled={saving || !engine.online}>
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
            Guardar producto
          </button>
        </>
      }
    >
      <div className="space-y-3 p-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="new-inv-sku">SKU</label>
            <input id="new-inv-sku" className="input mt-1" value={sku} onChange={(event) => setSku(event.target.value)} placeholder="Ej. MED-100" />
          </div>
          <div>
            <label className="label" htmlFor="new-inv-barcode">Código de barras</label>
            <input id="new-inv-barcode" className="input mt-1" value={barcode} onChange={(event) => setBarcode(event.target.value)} placeholder="Opcional" />
          </div>
        </div>
        <div>
          <label className="label" htmlFor="new-inv-name">Nombre</label>
          <input id="new-inv-name" className="input mt-1" value={name} onChange={(event) => setName(event.target.value)} placeholder="Ej. Ibuprofeno 400 mg x 10 tab" />
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="new-inv-category">Categoría</label>
            <input id="new-inv-category" className="input mt-1" value={category} onChange={(event) => setCategory(event.target.value)} />
          </div>
          <div>
            <label className="label" htmlFor="new-inv-unit">Presentación</label>
            <input id="new-inv-unit" className="input mt-1" value={unit} onChange={(event) => setUnit(event.target.value)} />
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <div>
            <label className="label" htmlFor="new-inv-stock">Stock</label>
            <input id="new-inv-stock" type="number" min="0" className="input mt-1" value={stock} onChange={(event) => setStock(event.target.value)} />
          </div>
          <div>
            <label className="label" htmlFor="new-inv-reserved">Reservado</label>
            <input id="new-inv-reserved" type="number" min="0" className="input mt-1" value={reserved} onChange={(event) => setReserved(event.target.value)} />
          </div>
          <div>
            <label className="label" htmlFor="new-inv-price">Precio USD</label>
            <input id="new-inv-price" type="number" min="0" step="0.01" className="input mt-1" value={priceUsd} onChange={(event) => setPriceUsd(event.target.value)} />
          </div>
        </div>
        {error && (
          <div className="flex items-start gap-1.5 rounded-lg border border-rose-400/35 bg-rose-400/10 px-3 py-2 text-[11.5px] text-rose-200">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {error}
          </div>
        )}
      </div>
    </ModalShell>
  );
}
