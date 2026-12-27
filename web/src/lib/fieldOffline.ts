import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from './api';
import { errorMessage } from './format';
import {
  VAULT_KEYS,
  isEncryptionAvailable,
  isUsingMemoryFallback,
  openJson,
  queueDelete,
  queueList,
  queuePut,
  sealJson,
  vaultGet,
  vaultSet,
} from './offlineDb';
import type {
  FieldBootstrap,
  FieldClient,
  FieldPayment,
  FieldProspect,
  FieldRoute,
  FieldRouteStop,
  FieldSyncResponse,
  FieldSyncResultItem,
  FieldVisit,
  PaymentCurrency,
} from './types';

/* ------------------------------------------------------------------ */
/* Dispositivo: gama baja, GPS, compresión de imagen                    */
/* ------------------------------------------------------------------ */

interface NetworkInformationLike {
  saveData?: boolean;
  effectiveType?: string;
  addEventListener?: (type: string, listener: () => void) => void;
  removeEventListener?: (type: string, listener: () => void) => void;
}

function networkInfo(): NetworkInformationLike | null {
  const nav = navigator as Navigator & { connection?: NetworkInformationLike };
  return nav.connection ?? null;
}

export function detectLowEndDevice(): boolean {
  const nav = navigator as Navigator & { deviceMemory?: number };
  const conn = networkInfo();
  if (conn?.saveData) return true;
  if (typeof nav.deviceMemory === 'number' && nav.deviceMemory <= 2) return true;
  if (typeof navigator.hardwareConcurrency === 'number' && navigator.hardwareConcurrency <= 4) return true;
  const type = conn?.effectiveType ?? '';
  return type === 'slow-2g' || type === '2g' || type === '3g';
}

export function deviceSummary(): string {
  const ua = navigator.userAgent;
  const platform = /android/i.test(ua) ? 'Android' : /iphone|ipad/i.test(ua) ? 'iOS' : 'Web';
  const browser = /chrome|crios/i.test(ua) ? 'Chrome' : /firefox/i.test(ua) ? 'Firefox' : /safari/i.test(ua) ? 'Safari' : 'Navegador';
  return `${platform} · ${browser}`;
}

export interface GpsPoint {
  lat: number;
  lng: number;
  accuracy: number | null;
}

export function getCurrentPosition(timeoutMs = 9000): Promise<GpsPoint> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      reject(new Error('Geolocalización no disponible en este dispositivo.'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) =>
        resolve({
          lat: Number(position.coords.latitude.toFixed(6)),
          lng: Number(position.coords.longitude.toFixed(6)),
          accuracy: position.coords.accuracy != null ? Math.round(position.coords.accuracy) : null,
        }),
      (error) => {
        const message =
          error.code === 1
            ? 'Permiso de ubicación denegado. Actívalo en el navegador para verificar la geocerca.'
            : error.code === 2
              ? 'Ubicación no disponible. Busca mejor señal GPS y reintenta.'
              : 'Se agotó el tiempo obteniendo GPS. Reintenta.';
        reject(new Error(message));
      },
      { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 12_000 },
    );
  });
}

export function haversineMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (value: number) => (value * Math.PI) / 180;
  const radius = 6_371_000;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * radius * Math.asin(Math.min(1, Math.sqrt(a)));
}

export interface CompressedImage {
  dataUrl: string;
  bytes: number;
  width: number;
  height: number;
  quality: number;
  originalBytes: number;
}

function dataUrlBytes(dataUrl: string): number {
  const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
  return Math.round((base64.length * 3) / 4);
}

async function loadSource(file: Blob): Promise<{
  source: CanvasImageSource;
  width: number;
  height: number;
  close?: () => void;
}> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file);
      return { source: bitmap, width: bitmap.width, height: bitmap.height, close: () => bitmap.close() };
    } catch {
      // Algunos WebViews no decodifican con createImageBitmap; se intenta con <img>
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('No se pudo leer la imagen seleccionada.'));
      img.src = url;
    });
    return {
      source: image,
      width: image.naturalWidth || image.width,
      height: image.naturalHeight || image.height,
      close: () => URL.revokeObjectURL(url),
    };
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
}

/**
 * Comprime fotos en el dispositivo antes de encolarlas para sincronización.
 * En equipos de gama baja reduce dimensión, calidad y peso objetivo para
 * ahorrar datos móviles y batería.
 */
export async function compressImage(file: Blob, lowEnd: boolean): Promise<CompressedImage> {
  const maxSide = lowEnd ? 800 : 1024;
  const maxBytes = lowEnd ? 210_000 : 340_000;
  const loaded = await loadSource(file);
  try {
    const scale = Math.min(1, maxSide / Math.max(loaded.width, loaded.height));
    const width = Math.max(1, Math.round(loaded.width * scale));
    const height = Math.max(1, Math.round(loaded.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('No se pudo procesar la imagen en este dispositivo.');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(loaded.source, 0, 0, width, height);

    let quality = lowEnd ? 0.56 : 0.66;
    let dataUrl = canvas.toDataURL('image/jpeg', quality);
    let bytes = dataUrlBytes(dataUrl);
    for (let attempt = 0; attempt < 5 && bytes > maxBytes && quality > 0.28; attempt += 1) {
      quality = Math.max(0.28, quality - 0.1);
      dataUrl = canvas.toDataURL('image/jpeg', quality);
      bytes = dataUrlBytes(dataUrl);
    }
    if (bytes > 850_000) {
      throw new Error('La foto sigue siendo muy pesada incluso comprimida. Intenta tomarla de nuevo.');
    }
    return { dataUrl, bytes, width, height, quality, originalBytes: file.size };
  } finally {
    loaded.close?.();
  }
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error('No se pudo leer el archivo generado.'));
    reader.readAsDataURL(blob);
  });
}

export function newLocalId(prefix: string): string {
  const bytes = new Uint8Array(8);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) crypto.getRandomValues(bytes);
  else for (let index = 0; index < bytes.length; index += 1) bytes[index] = Math.floor(Math.random() * 256);
  const hex = [...bytes].map((value) => value.toString(16).padStart(2, '0')).join('');
  return `${prefix}_${hex}`;
}

/* ------------------------------------------------------------------ */
/* Cola cifrada y sincronización                                        */
/* ------------------------------------------------------------------ */

export type FieldQueueKind = 'route' | 'photo' | 'prospect' | 'visit' | 'payment' | 'order';

export interface PendingItem {
  queueId: string;
  kind: FieldQueueKind;
  payload: Record<string, unknown>;
  createdAt: number;
  attempts: number;
  lastError: string | null;
}

interface SealedQueuePayload {
  kind: FieldQueueKind;
  payload: Record<string, unknown>;
  attempts?: number;
  lastError?: string | null;
}

const KIND_BODY_KEY: Record<FieldQueueKind, 'routes' | 'photos' | 'prospects' | 'visits' | 'payments' | 'orders'> = {
  route: 'routes',
  photo: 'photos',
  prospect: 'prospects',
  visit: 'visits',
  payment: 'payments',
  order: 'orders',
};

const KIND_LIMITS: Record<FieldQueueKind, number> = {
  route: 10,
  photo: 8,
  prospect: 12,
  visit: 12,
  payment: 12,
  order: 8,
};

async function decodeQueue(): Promise<PendingItem[]> {
  const rows = await queueList();
  const items: PendingItem[] = [];
  for (const row of rows) {
    const decoded = await openJson<SealedQueuePayload>(row.sealed);
    if (!decoded || !decoded.kind || !decoded.payload) {
      await queueDelete(row.id);
      continue;
    }
    items.push({
      queueId: row.id,
      kind: decoded.kind,
      payload: decoded.payload,
      createdAt: row.createdAt,
      attempts: decoded.attempts ?? 0,
      lastError: decoded.lastError ?? null,
    });
  }
  items.sort((a, b) => a.createdAt - b.createdAt);
  return items;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function mergePending(base: FieldBootstrap, pending: PendingItem[]): FieldBootstrap {
  if (!pending.length) return base;
  const routes = base.routes.map((route) => ({ ...route, stops: route.stops.map((stop) => ({ ...stop })) }));
  const prospects = base.prospects.slice();
  const visits = base.visits.slice();
  const payments = base.payments.slice();
  const clients = base.clients.map((client) => ({ ...client, credit: { ...client.credit } }));

  const upsertById = <T extends { id: string }>(list: T[], item: T): void => {
    const index = list.findIndex((entry) => entry.id === item.id);
    if (index >= 0) list[index] = item;
    else list.push(item);
  };

  for (const item of pending) {
    const payload = item.payload;
    if (item.kind === 'route') {
      const rawStops = Array.isArray(payload.stops) ? (payload.stops as Record<string, unknown>[]) : [];
      const stops: FieldRouteStop[] = rawStops.map((stop, index) => ({
        id: String(stop.id ?? `${String(payload.id)}_stop_${index}`),
        order: index + 1,
        cod_entidad: stop.cod_entidad ? String(stop.cod_entidad) : null,
        prospectId: stop.prospectId ? String(stop.prospectId) : null,
        name: String(stop.name ?? 'Cliente'),
        address: String(stop.address ?? ''),
        zone: String(stop.zone ?? ''),
        rif: String(stop.rif ?? ''),
        lat: typeof stop.lat === 'number' ? stop.lat : null,
        lng: typeof stop.lng === 'number' ? stop.lng : null,
        status: 'pendiente',
        visitId: null,
        notes: String(stop.notes ?? ''),
      }));
      const route: FieldRoute = {
        id: String(payload.id),
        title: String(payload.title ?? `Ruta ${String(payload.date ?? '')}`),
        date: String(payload.date ?? base.today),
        zone: String(payload.zone ?? ''),
        ownerId: String(payload.ownerId ?? base.owner.id),
        ownerName: base.owner.name,
        notes: String(payload.notes ?? ''),
        createdAt: new Date(item.createdAt).toISOString(),
        updatedAt: new Date(item.createdAt).toISOString(),
        createdBy: base.owner.id,
        stops,
      };
      upsertById(routes, route);
    } else if (item.kind === 'prospect') {
      const nowIso = new Date(item.createdAt).toISOString();
      const prospect: FieldProspect = {
        id: String(payload.id),
        name: String(payload.name ?? 'Prospecto'),
        rif: String(payload.rif ?? ''),
        phone: String(payload.phone ?? ''),
        address: String(payload.address ?? ''),
        zone: String(payload.zone ?? ''),
        lat: typeof payload.lat === 'number' ? payload.lat : null,
        lng: typeof payload.lng === 'number' ? payload.lng : null,
        photoId: payload.photoId ? String(payload.photoId) : null,
        notes: String(payload.notes ?? ''),
        status: 'nuevo',
        ownerId: base.owner.id,
        ownerName: base.owner.name,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      upsertById(prospects, prospect);
    }
  }

  for (const item of pending) {
    if (item.kind !== 'visit') continue;
    const payload = item.payload;
    const checkin = payload.checkin as FieldVisit['checkin'];
    const checkout = (payload.checkout ?? null) as FieldVisit['checkout'];
    const rawPayment =
      payload.payment && typeof payload.payment === 'object'
        ? (payload.payment as Record<string, unknown>)
        : null;
    const photos = Array.isArray(payload.photos) ? (payload.photos as unknown[]).map(String) : [];
    const signatureId = payload.signatureId ? String(payload.signatureId) : null;
    const paymentId = rawPayment ? String(rawPayment.id ?? '') : null;
    const visit: FieldVisit = {
      id: String(payload.id),
      routeId: payload.routeId ? String(payload.routeId) : null,
      stopId: payload.stopId ? String(payload.stopId) : null,
      cod_entidad: payload.cod_entidad ? String(payload.cod_entidad) : null,
      prospectId: payload.prospectId ? String(payload.prospectId) : null,
      clientName: String(payload.clientName ?? 'Cliente'),
      sellerId: base.owner.id,
      sellerName: base.owner.name,
      checkin,
      checkout,
      outcome: payload.outcome as FieldVisit['outcome'],
      reason: String(payload.reason ?? ''),
      reasonLabel: String(payload.reasonLabel ?? ''),
      notes: String(payload.notes ?? ''),
      nextStep: String(payload.nextStep ?? ''),
      photos,
      voiceNoteId: payload.voiceNoteId ? String(payload.voiceNoteId) : null,
      signatureId,
      paymentId,
      durationSec: typeof payload.durationSec === 'number' ? payload.durationSec : null,
      geofenceRadiusM: Number(payload.geofenceRadiusM ?? base.settings.geofenceRadiusM),
      geofenceAlert: Boolean(payload.geofenceAlert),
      createdAt: new Date(item.createdAt).toISOString(),
      syncedAt: '',
      device: String(payload.device ?? ''),
    };
    upsertById(visits, visit);

    if (visit.routeId && visit.stopId) {
      const route = routes.find((entry) => entry.id === visit.routeId);
      const stop = route?.stops.find((entry) => entry.id === visit.stopId);
      if (stop) {
        stop.status = 'visitado';
        stop.visitId = visit.id;
      }
    }

    if (visit.cod_entidad) {
      const client = clients.find((entry) => entry.cod_entidad === visit.cod_entidad);
      if (client && (!client.lastVisitAt || visit.checkin.at > client.lastVisitAt)) {
        client.lastVisitAt = visit.checkin.at;
        client.lastOutcome = visit.outcome;
        client.lastReasonLabel = visit.reasonLabel;
        client.lastNotes = visit.notes;
        client.nextStep = visit.nextStep;
        client.visitCount += 1;
        if (visit.geofenceAlert) client.geofenceAlerts += 1;
      }
    }

    if (rawPayment && paymentId) {
      const amountUsd = Number(rawPayment.amountUsd ?? 0);
      const amountVes = Number(rawPayment.amountVes ?? 0);
      const rate = Number(rawPayment.rate ?? 0);
      const totalUsd = round2(amountUsd + (amountVes > 0 && rate > 0 ? amountVes / rate : 0));
      const payment: FieldPayment = {
        id: paymentId,
        visitId: visit.id,
        cod_entidad: visit.cod_entidad,
        prospectId: visit.prospectId,
        clientName: visit.clientName,
        sellerId: base.owner.id,
        sellerName: base.owner.name,
        currency: (amountUsd > 0 && amountVes > 0 ? 'MIXTO' : amountVes > 0 ? 'VES' : 'USD') as PaymentCurrency,
        amountUsd: round2(amountUsd),
        amountVes: round2(amountVes),
        rate: round2(rate),
        totalUsd,
        method: String(rawPayment.method ?? ''),
        reference: String(rawPayment.reference ?? ''),
        notes: String(rawPayment.notes ?? ''),
        appliesToCredit: rawPayment.appliesToCredit === true,
        collectedAt: String(rawPayment.collectedAt ?? checkin?.at ?? new Date(item.createdAt).toISOString()),
        createdAt: new Date(item.createdAt).toISOString(),
        syncedAt: '',
        device: visit.device,
      };
      upsertById(payments, payment);
      if (visit.cod_entidad) {
        const client = clients.find((entry) => entry.cod_entidad === visit.cod_entidad);
        if (client) {
          const previous = client.lastPaymentAt ? Date.parse(client.lastPaymentAt) : 0;
          if (Date.parse(payment.collectedAt) >= previous) {
            client.lastPaymentAt = payment.collectedAt;
            client.lastPaymentUsd = payment.totalUsd;
          }
          if (payment.appliesToCredit) {
            client.credit.balanceUsd = Math.max(0, round2(client.credit.balanceUsd - payment.totalUsd));
            client.credit.availableUsd = Math.max(0, round2(client.credit.limitUsd - client.credit.balanceUsd));
          }
        }
      }
    }
  }

  for (const item of pending) {
    if (item.kind !== 'payment') continue;
    const payload = item.payload;
    const amountUsd = Number(payload.amountUsd ?? 0);
    const amountVes = Number(payload.amountVes ?? 0);
    const rate = Number(payload.rate ?? 0);
    const totalUsd = round2(amountUsd + (amountVes > 0 && rate > 0 ? amountVes / rate : 0));
    const payment: FieldPayment = {
      id: String(payload.id),
      visitId: payload.visitId ? String(payload.visitId) : null,
      cod_entidad: payload.cod_entidad ? String(payload.cod_entidad) : null,
      prospectId: payload.prospectId ? String(payload.prospectId) : null,
      clientName: String(payload.clientName ?? 'Cliente'),
      sellerId: base.owner.id,
      sellerName: base.owner.name,
      currency: (amountUsd > 0 && amountVes > 0 ? 'MIXTO' : amountVes > 0 ? 'VES' : 'USD') as PaymentCurrency,
      amountUsd: round2(amountUsd),
      amountVes: round2(amountVes),
      rate: round2(rate),
      totalUsd,
      method: String(payload.method ?? ''),
      reference: String(payload.reference ?? ''),
      notes: String(payload.notes ?? ''),
      appliesToCredit: payload.appliesToCredit === true,
      collectedAt: String(payload.collectedAt ?? new Date(item.createdAt).toISOString()),
      createdAt: new Date(item.createdAt).toISOString(),
      syncedAt: '',
      device: String(payload.device ?? ''),
    };
    upsertById(payments, payment);
    if (payment.cod_entidad) {
      const client = clients.find((entry) => entry.cod_entidad === payment.cod_entidad);
      if (client) {
        const previous = client.lastPaymentAt ? Date.parse(client.lastPaymentAt) : 0;
        if (Date.parse(payment.collectedAt) >= previous) {
          client.lastPaymentAt = payment.collectedAt;
          client.lastPaymentUsd = payment.totalUsd;
        }
        if (payment.appliesToCredit) {
          client.credit.balanceUsd = Math.max(0, round2(client.credit.balanceUsd - payment.totalUsd));
          client.credit.availableUsd = Math.max(0, round2(client.credit.limitUsd - client.credit.balanceUsd));
        }
      }
    }
  }

  routes.sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt));
  prospects.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  visits.sort((a, b) => (b.checkin?.at ?? '').localeCompare(a.checkin?.at ?? ''));
  payments.sort((a, b) => b.collectedAt.localeCompare(a.collectedAt));

  return { ...base, routes, prospects, visits, payments, clients };
}

interface UseFieldEngineOptions {
  enabled: boolean;
}

export function useFieldEngine({ enabled }: UseFieldEngineOptions) {
  const [base, setBase] = useState<FieldBootstrap | null>(null);
  const [pending, setPending] = useState<PendingItem[]>([]);
  const [online, setOnline] = useState<boolean>(() => (typeof navigator === 'undefined' ? true : navigator.onLine));
  const [syncing, setSyncing] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [lastSyncAt, setLastSyncAt] = useState<string | null>(null);
  const [lastDownloadAt, setLastDownloadAt] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [booted, setBooted] = useState(false);
  const [encryptionAvailable, setEncryptionAvailable] = useState(true);
  const [storageWarning, setStorageWarning] = useState(false);
  const [lowEnd] = useState<boolean>(() => (typeof navigator === 'undefined' ? false : detectLowEndDevice()));

  const baseRef = useRef<FieldBootstrap | null>(null);
  const pendingRef = useRef<PendingItem[]>([]);
  const syncingRef = useRef(false);
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;

  const applyBase = useCallback((next: FieldBootstrap | null) => {
    baseRef.current = next;
    setBase(next);
  }, []);

  const applyPending = useCallback((next: PendingItem[]) => {
    pendingRef.current = next;
    setPending(next);
  }, []);

  const persistPendingError = useCallback(
    async (item: PendingItem, message: string) => {
      const updated: PendingItem = { ...item, attempts: item.attempts + 1, lastError: message };
      try {
        await queuePut({
          id: updated.queueId,
          createdAt: updated.createdAt,
          sealed: await sealJson({
            kind: updated.kind,
            payload: updated.payload,
            attempts: updated.attempts,
            lastError: updated.lastError,
          } satisfies SealedQueuePayload),
        });
      } catch {
        // si no se puede reescribir el error, el elemento sigue en cola con su versión previa
      }
      return updated;
    },
    [],
  );

  const refresh = useCallback(async (): Promise<FieldBootstrap | null> => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) return null;
    setDownloading(true);
    try {
      const fresh = await api.get<FieldBootstrap>('/field/bootstrap');
      applyBase(fresh);
      setLastDownloadAt(Date.now());
      setError(null);
      try {
        await vaultSet(VAULT_KEYS.bootstrap, fresh);
      } catch {
        setStorageWarning(true);
      }
      return fresh;
    } catch (err) {
      setError(errorMessage(err));
      return null;
    } finally {
      setDownloading(false);
    }
  }, [applyBase]);

  const syncNow = useCallback(async (): Promise<{ synced: number; errors: number } | null> => {
    if (syncingRef.current) return null;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return null;
    const items = pendingRef.current;
    if (!items.length) return { synced: 0, errors: 0 };
    syncingRef.current = true;
    setSyncing(true);
    try {
      const batch: PendingItem[] = [];
      const counts: Record<FieldQueueKind, number> = { route: 0, photo: 0, prospect: 0, visit: 0, payment: 0, order: 0 };
      for (const kind of ['route', 'photo', 'prospect', 'visit', 'payment', 'order'] as FieldQueueKind[]) {
        for (const item of items) {
          if (item.kind !== kind) continue;
          if (counts[kind] >= KIND_LIMITS[kind]) break;
          batch.push(item);
          counts[kind] += 1;
        }
      }
      const body: Record<string, Record<string, unknown>[]> = {
        routes: [],
        photos: [],
        prospects: [],
        visits: [],
        payments: [],
        orders: [],
      };
      for (const item of batch) body[KIND_BODY_KEY[item.kind]].push(item.payload);

      const response = await api.post<FieldSyncResponse>('/field/sync', body);
      const resultLists = response.results as unknown as Record<string, FieldSyncResultItem[] | undefined>;
      let synced = 0;
      let errors = 0;
      const updatedById = new Map<string, PendingItem>();
      const removed = new Set<string>();

      for (const item of batch) {
        const list = resultLists[KIND_BODY_KEY[item.kind]] ?? [];
        const payloadId = String(item.payload.id ?? '');
        const found = list.find((entry) => entry.id === payloadId);
        if (found?.ok) {
          removed.add(item.queueId);
          await queueDelete(item.queueId);
          synced += 1;
        } else {
          errors += 1;
          const message = found?.error ?? 'El servidor no confirmó este registro.';
          const updated = await persistPendingError(item, message);
          updatedById.set(item.queueId, updated);
        }
      }

      if (removed.size || updatedById.size) {
        const next: PendingItem[] = [];
        for (const item of pendingRef.current) {
          if (removed.has(item.queueId)) continue;
          next.push(updatedById.get(item.queueId) ?? item);
        }
        applyPending(next);
      }
      try {
        await vaultSet(VAULT_KEYS.lastSync, {
          at: new Date().toISOString(),
          synced,
          errors,
        });
      } catch {
        // metadato auxiliar
      }
      setLastSyncAt(new Date().toISOString());
      setError(null);

      // Refresca la copia canónica del servidor (mantiene los pendientes con error fusionados)
      try {
        const fresh = await api.get<FieldBootstrap>('/field/bootstrap');
        applyBase(fresh);
        setLastDownloadAt(Date.now());
        try {
          await vaultSet(VAULT_KEYS.bootstrap, fresh);
        } catch {
          setStorageWarning(true);
        }
      } catch {
        // Si falla el refresco se conserva la cartera local
      }
      return { synced, errors };
    } catch (err) {
      setError(errorMessage(err));
      return null;
    } finally {
      syncingRef.current = false;
      setSyncing(false);
    }
  }, [applyBase, applyPending, persistPendingError]);

  const enqueueMany = useCallback(
    async (entries: Array<{ kind: FieldQueueKind; payload: Record<string, unknown> }>): Promise<void> => {
      const now = Date.now();
      const created: PendingItem[] = [];
      let offset = 0;
      for (const entry of entries) {
        const payloadId = String(entry.payload.id ?? '');
        if (!payloadId) throw new Error('El registro a guardar no tiene identificador.');
        const queueId = `${entry.kind}:${payloadId}`;
        const item: PendingItem = {
          queueId,
          kind: entry.kind,
          payload: entry.payload,
          createdAt: now + offset,
          attempts: 0,
          lastError: null,
        };
        offset += 1;
        await queuePut({
          id: queueId,
          createdAt: item.createdAt,
          sealed: await sealJson({ kind: item.kind, payload: item.payload, attempts: 0, lastError: null } satisfies SealedQueuePayload),
        });
        created.push(item);
      }
      if (created.length) {
        const ids = new Set(created.map((item) => item.queueId));
        applyPending([...pendingRef.current.filter((item) => !ids.has(item.queueId)), ...created]);
      }
    },
    [applyPending],
  );

  const enqueue = useCallback(
    async (kind: FieldQueueKind, payload: Record<string, unknown>): Promise<void> => {
      await enqueueMany([{ kind, payload }]);
    },
    [enqueueMany],
  );

  const discard = useCallback(
    async (queueId: string): Promise<void> => {
      await queueDelete(queueId);
      applyPending(pendingRef.current.filter((item) => item.queueId !== queueId));
    },
    [applyPending],
  );

  const clearLocal = useCallback(async (): Promise<void> => {
    for (const item of pendingRef.current) await queueDelete(item.queueId);
    applyPending([]);
    applyBase(null);
    setLastDownloadAt(null);
    setLastSyncAt(null);
  }, [applyBase, applyPending]);

  /* Carga inicial: cola cifrada + cartera en caché + sincronización */
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    (async () => {
      try {
        const [cached, decoded] = await Promise.all([
          vaultGet<FieldBootstrap>(VAULT_KEYS.bootstrap),
          decodeQueue(),
        ]);
        if (cancelled) return;
        if (cached) {
          applyBase(cached);
          setLastDownloadAt(Date.now());
        }
        applyPending(decoded);
        setEncryptionAvailable(isEncryptionAvailable());
        setStorageWarning(isUsingMemoryFallback());
        const meta = await vaultGet<{ at?: string }>(VAULT_KEYS.lastSync);
        if (!cancelled && meta?.at) setLastSyncAt(meta.at);
      } catch (err) {
        if (!cancelled) setError(errorMessage(err));
      } finally {
        if (!cancelled) setBooted(true);
      }
      if (cancelled) return;
      if (typeof navigator !== 'undefined' && navigator.onLine) {
        if (pendingRef.current.length) await syncNow();
        await refresh();
        if (!cancelled) {
          setEncryptionAvailable(isEncryptionAvailable());
          setStorageWarning(isUsingMemoryFallback());
        }
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled]);

  /* Conectividad */
  useEffect(() => {
    if (!enabled) return;
    const handleOnline = () => {
      setOnline(true);
      void (async () => {
        if (pendingRef.current.length) await syncNow();
        await refresh();
      })();
    };
    const handleOffline = () => setOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [enabled, refresh, syncNow]);

  /* Reintento periódico en segundo plano cuando hay cola pendiente */
  useEffect(() => {
    if (!enabled || !online) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible' && pendingRef.current.length > 0 && !syncingRef.current) {
        void syncNow();
      }
    }, 35_000);
    return () => window.clearInterval(timer);
  }, [enabled, online, syncNow]);

  /* Refresco suave al volver a la pestaña */
  useEffect(() => {
    if (!enabled) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible' && online && !syncingRef.current && !downloading) {
        void refresh();
      }
    }, 150_000);
    return () => window.clearInterval(timer);
  }, [downloading, enabled, online, refresh]);

  useEffect(() => {
    const conn = networkInfo();
    if (!conn?.addEventListener) return;
    const handleChange = () => setOnline(typeof navigator === 'undefined' ? true : navigator.onLine);
    conn.addEventListener('change', handleChange);
    return () => conn.removeEventListener?.('change', handleChange);
  }, []);

  const data = useMemo<FieldBootstrap | null>(() => {
    if (!base) return null;
    return mergePending(base, pending);
  }, [base, pending]);

  const pendingPhotos = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of pending) {
      if (item.kind !== 'photo') continue;
      const id = String(item.payload.id ?? '');
      const dataUrl = typeof item.payload.dataUrl === 'string' ? item.payload.dataUrl : '';
      if (id && dataUrl.startsWith('data:')) map.set(id, dataUrl);
    }
    return map;
  }, [pending]);

  const pendingCounts = useMemo(() => {
    const counts: Record<FieldQueueKind, number> = { route: 0, photo: 0, prospect: 0, visit: 0, payment: 0, order: 0 };
    for (const item of pending) counts[item.kind] += 1;
    return counts;
  }, [pending]);

  const failedCount = useMemo(() => pending.filter((item) => item.attempts > 0).length, [pending]);

  return {
    base,
    data,
    pending,
    pendingCounts,
    failedCount,
    pendingPhotos,
    online,
    syncing,
    downloading,
    booted,
    lastSyncAt,
    lastDownloadAt,
    error,
    encryptionAvailable,
    storageWarning,
    lowEnd,
    refresh,
    download: refresh,
    syncNow,
    enqueue,
    enqueueMany,
    discard,
    clearLocal,
    setError,
  };
}

export type FieldEngine = ReturnType<typeof useFieldEngine>;
