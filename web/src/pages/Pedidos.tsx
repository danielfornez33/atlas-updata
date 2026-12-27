import { useCallback, useEffect, useMemo, useState } from 'react';
import { Navigate } from 'react-router-dom';
import {
  CheckCircle2,
  Clock,
  FileDown,
  FileText,
  Loader2,
  MessageCircle,
  PackagePlus,
  Plus,
  RefreshCw,
  Save,
  ScanLine,
  Search,
  ShoppingCart,
  Trash2,
  WifiOff,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import { useApp } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { cn, errorMessage, fmtInt, fmtShortDateTime } from '../lib/format';
import { newLocalId, useFieldEngine } from '../lib/fieldOffline';
import { VAULT_KEYS, vaultGet, vaultSet } from '../lib/offlineDb';
import { DOC_STATUS_LABEL, DOC_TYPE_LABEL, openSalesDocumentPrint, openSalesDocumentWhatsApp } from '../lib/salesDocs';
import type { FieldClient, InventoryItem, SalesDocStatus, SalesDocType, SalesDocument, SalesLine } from '../lib/types';
import { CodeScanner } from '../components/CodeScanner';
import { SignaturePad } from '../components/SignaturePad';

type ClientOption = {
  key: string;
  label: string;
  zone: string;
  phone: string;
  cod: string | null;
  prospectId: string | null;
  address: string;
};

interface DraftState {
  id: string | null;
  type: SalesDocType;
  status: SalesDocStatus;
  clientKey: string;
  clientCod: string | null;
  prospectId: string | null;
  clientName: string;
  clientPhone: string;
  date: string;
  validUntil: string;
  discountPct: string;
  notes: string;
  lines: SalesLine[];
  manualClient: boolean;
}

const STATUS_STYLE: Record<SalesDocStatus, string> = {
  draft: 'border-line-strong bg-abyss-700 text-mist-300',
  sent: 'border-sky-400/40 bg-sky-400/10 text-sky-200',
  confirmed: 'border-emerald-400/40 bg-emerald-400/10 text-emerald-200',
  fulfilled: 'border-emerald-400/35 bg-emerald-400/[0.07] text-emerald-200',
  cancelled: 'border-rose-400/40 bg-rose-400/10 text-rose-200',
};

function todayKey(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Caracas', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

function emptyDraft(sellerName: string): DraftState {
  return {
    id: null,
    type: 'quote',
    status: 'draft',
    clientKey: '',
    clientCod: null,
    prospectId: null,
    clientName: '',
    clientPhone: '',
    date: todayKey(),
    validUntil: '',
    discountPct: '0',
    notes: '',
    lines: [],
    manualClient: false,
  };
}

function docToDraft(doc: SalesDocument): DraftState {
  return {
    id: doc.id,
    type: doc.type,
    status: doc.status,
    clientKey: doc.clientCod ? `client:${doc.clientCod}` : doc.prospectId ? `prospect:${doc.prospectId}` : 'manual',
    clientCod: doc.clientCod,
    prospectId: doc.prospectId,
    clientName: doc.clientName,
    clientPhone: doc.clientPhone,
    date: doc.date,
    validUntil: doc.validUntil ?? '',
    discountPct: String(doc.discountPct),
    notes: doc.notes,
    lines: doc.lines.map((line) => ({ ...line })),
    manualClient: !doc.clientCod && !doc.prospectId,
  };
}

function calcTotals(lines: SalesLine[], discountPct: number): { subtotalUsd: number; totalUsd: number } {
  const subtotalUsd = Math.round(lines.reduce((sum, line) => sum + line.quantity * line.priceUsd, 0) * 100) / 100;
  const totalUsd = Math.round(subtotalUsd * (1 - Math.min(100, Math.max(0, discountPct)) / 100) * 100) / 100;
  return { subtotalUsd, totalUsd };
}

export default function PedidosPage() {
  const { features, user, can } = useAuth();
  const cartEnabled = features.cartEnabled;
  const { toast } = useApp();
  const engine = useFieldEngine({ enabled: cartEnabled });
  const canManageAll = can(['crm.view_all', 'field.supervise']);

  const [documents, setDocuments] = useState<SalesDocument[]>([]);
  const [organizationName, setOrganizationName] = useState('Organización');
  const [loadingDocs, setLoadingDocs] = useState(true);
  const [docsError, setDocsError] = useState<string | null>(null);
  const [filterType, setFilterType] = useState<'all' | SalesDocType>('all');
  const [filterStatus, setFilterStatus] = useState<'all' | SalesDocStatus>('all');
  const [search, setSearch] = useState('');
  const [draft, setDraft] = useState<DraftState>(() => emptyDraft(user?.name ?? ''));
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [productSearch, setProductSearch] = useState('');
  const [clientSearch, setClientSearch] = useState('');
  const [scannerTarget, setScannerTarget] = useState<'product' | 'client' | null>(null);
  const [signatureDataUrl, setSignatureDataUrl] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const fetchDocuments = useCallback(async () => {
    if (!cartEnabled) return;
    setLoadingDocs(true);
    try {
      const response = await api.get<{ documents: SalesDocument[]; organizationName?: string }>('/sales/documents');
      setDocuments(response.documents ?? []);
      if (response.organizationName) setOrganizationName(response.organizationName);
      setDocsError(null);
      await vaultSet(VAULT_KEYS.salesDocs, {
        documents: response.documents ?? [],
        organizationName: response.organizationName ?? organizationName,
      }).catch(() => undefined);
    } catch (err) {
      const cached = await vaultGet<{ documents: SalesDocument[]; organizationName?: string }>(VAULT_KEYS.salesDocs).catch(() => null);
      if (cached?.documents) {
        setDocuments(cached.documents);
        if (cached.organizationName) setOrganizationName(cached.organizationName);
        setDocsError(null);
      } else {
        setDocsError(errorMessage(err));
      }
    } finally {
      setLoadingDocs(false);
    }
  }, [cartEnabled, organizationName]);

  useEffect(() => {
    if (!cartEnabled) return;
    let cancelled = false;
    (async () => {
      const cached = await vaultGet<{ documents: SalesDocument[]; organizationName?: string }>(VAULT_KEYS.salesDocs).catch(() => null);
      if (!cancelled && cached?.documents) {
        setDocuments(cached.documents);
        if (cached.organizationName) setOrganizationName(cached.organizationName);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [cartEnabled]);

  useEffect(() => {
    if (!cartEnabled) return;
    if (engine.online) void fetchDocuments();
  }, [cartEnabled, engine.online, fetchDocuments]);

  useEffect(() => {
    if (!cartEnabled || !engine.online) return;
    if (engine.pending.some((item) => item.kind === 'order')) return;
    void fetchDocuments();
  }, [cartEnabled, engine.online, engine.pending, fetchDocuments]);

  const pendingOrders = engine.pending.filter((item) => item.kind === 'order');

  const clientOptions = useMemo<ClientOption[]>(() => {
    const data = engine.data;
    if (!data) return [];
    const clients: ClientOption[] = data.clients.map((client) => ({
      key: `client:${client.cod_entidad}`,
      label: client.razon_social,
      zone: client.zone,
      phone: client.telefonos ?? '',
      cod: client.cod_entidad,
      prospectId: null,
      address: client.address || client.direccion || '',
    }));
    const prospects: ClientOption[] = data.prospects
      .filter((prospect) => prospect.status !== 'descartado')
      .map((prospect) => ({
        key: `prospect:${prospect.id}`,
        label: `${prospect.name} (prospecto)`,
        zone: prospect.zone,
        phone: prospect.phone,
        cod: null,
        prospectId: prospect.id,
        address: prospect.address,
      }));
    return [...clients, ...prospects];
  }, [engine.data]);

  const filteredClients = useMemo(() => {
    const q = clientSearch
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .trim();
    if (!q) return clientOptions;
    return clientOptions.filter((option) =>
      `${option.label} ${option.zone} ${option.phone} ${option.cod ?? ''}`
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .includes(q),
    );
  }, [clientOptions, clientSearch]);

  const inventory = engine.data?.inventory ?? [];
  const filteredInventory = useMemo(() => {
    const q = productSearch.trim().toLowerCase();
    if (!q) return inventory;
    return inventory.filter((item) =>
      `${item.sku} ${item.name} ${item.category} ${item.barcode ?? ''}`.toLowerCase().includes(q),
    );
  }, [inventory, productSearch]);

  const totals = useMemo(
    () => calcTotals(draft.lines, Number(draft.discountPct) || 0),
    [draft.lines, draft.discountPct],
  );

  const filteredDocuments = useMemo(() => {
    const q = search.trim().toLowerCase();
    return documents
      .filter((doc) => filterType === 'all' || doc.type === filterType)
      .filter((doc) => filterStatus === 'all' || doc.status === filterStatus)
      .filter((doc) => !q || `${doc.number} ${doc.clientName} ${doc.sellerName} ${doc.notes}`.toLowerCase().includes(q));
  }, [documents, filterType, filterStatus, search]);

  const selectedDoc = selectedId ? documents.find((doc) => doc.id === selectedId) ?? null : null;

  if (!cartEnabled) return <Navigate to="/" replace />;

  const selectDocument = (doc: SalesDocument) => {
    setSelectedId(doc.id);
    setDraft(docToDraft(doc));
    setSignatureDataUrl(null);
    setSaveError(null);
  };

  const startNew = (type: SalesDocType = 'quote') => {
    setSelectedId(null);
    setDraft({ ...emptyDraft(user?.name ?? ''), type });
    setSignatureDataUrl(null);
    setSaveError(null);
    setProductSearch('');
  };

  const selectClient = (key: string) => {
    if (key === 'manual') {
      setDraft((prev) => ({
        ...prev,
        clientKey: 'manual',
        clientCod: null,
        prospectId: null,
        clientName: prev.clientKey === 'manual' ? prev.clientName : '',
        clientPhone: prev.clientKey === 'manual' ? prev.clientPhone : '',
        manualClient: true,
      }));
      return;
    }
    const option = clientOptions.find((entry) => entry.key === key);
    if (!option) {
      setDraft((prev) => ({ ...prev, clientKey: '', clientCod: null, prospectId: null, clientName: '', clientPhone: '', manualClient: false }));
      return;
    }
    setDraft((prev) => ({
      ...prev,
      clientKey: option.key,
      clientCod: option.cod,
      prospectId: option.prospectId,
      clientName: option.label.replace(/ \(prospecto\)$/, ''),
      clientPhone: option.phone,
      manualClient: false,
    }));
  };

  const addProduct = (item: InventoryItem, quantity = 1) => {
    setDraft((prev) => {
      const existing = prev.lines.findIndex((line) => line.sku === item.sku);
      if (existing >= 0) {
        const lines = prev.lines.slice();
        const current = lines[existing];
        const nextQuantity = Math.round((current.quantity + quantity) * 100) / 100;
        lines[existing] = { ...current, quantity: nextQuantity, totalUsd: Math.round(nextQuantity * current.priceUsd * 100) / 100 };
        return { ...prev, lines };
      }
      return {
        ...prev,
        lines: [
          ...prev.lines,
          {
            sku: item.sku,
            name: item.name,
            unit: item.unit,
            quantity,
            priceUsd: item.priceUsd,
            totalUsd: Math.round(quantity * item.priceUsd * 100) / 100,
          },
        ],
      };
    });
    setProductSearch('');
  };

  const updateLine = (index: number, patch: { quantity?: number; priceUsd?: number }) => {
    setDraft((prev) => {
      const lines = prev.lines.slice();
      const line = { ...lines[index] };
      if (patch.quantity !== undefined && Number.isFinite(patch.quantity) && patch.quantity > 0) line.quantity = patch.quantity;
      if (patch.priceUsd !== undefined && Number.isFinite(patch.priceUsd) && patch.priceUsd >= 0) line.priceUsd = patch.priceUsd;
      line.totalUsd = Math.round(line.quantity * line.priceUsd * 100) / 100;
      lines[index] = line;
      return { ...prev, lines };
    });
  };

  const removeLine = (index: number) => {
    setDraft((prev) => ({ ...prev, lines: prev.lines.filter((_, idx) => idx !== index) }));
  };

  const handleScannerDetected = (value: string) => {
    const code = value.trim();
    setScannerTarget(null);
    if (!code) return;
    const normalized = code.toLowerCase();
    if (scannerTarget === 'product') {
      const match = inventory.find(
        (item) =>
          item.sku.toLowerCase() === normalized ||
          (item.barcode ?? '').toLowerCase() === normalized ||
          item.name.toLowerCase().includes(normalized),
      );
      if (match) {
        addProduct(match);
        toast(`Producto agregado: ${match.name}`, 'success');
      } else {
        setProductSearch(code);
        toast('No se encontró un producto con ese código; se aplicó como búsqueda.', 'info');
      }
    } else if (scannerTarget === 'client') {
      const option = clientOptions.find(
        (entry) =>
          (entry.cod ?? '').toLowerCase() === normalized ||
          entry.label.toLowerCase().includes(normalized) ||
          entry.phone.replace(/\D/g, '') === code.replace(/\D/g, ''),
      );
      if (option) {
        setClientSearch(option.label);
        selectClient(option.key);
        toast(`Cliente seleccionado: ${option.label}`, 'success');
      } else {
        setClientSearch(code);
        toast('No se encontró un cliente con ese código; se aplicó como búsqueda.', 'info');
      }
    }
  };

  const validateDraft = (): string | null => {
    if (!draft.clientName.trim()) return 'Selecciona un cliente o escribe su nombre.';
    if (!draft.lines.length) return 'Agrega al menos un producto.';
    if (draft.lines.some((line) => line.quantity <= 0 || line.priceUsd < 0)) return 'Revisa cantidades y precios.';
    return null;
  };

  const buildPayload = (docId: string, signatureId: string | null) => ({
    id: docId,
    type: draft.type,
    status: draft.status,
    clientCod: draft.clientCod,
    prospectId: draft.prospectId,
    clientName: draft.clientName.trim(),
    clientPhone: draft.clientPhone.trim(),
    date: draft.date,
    validUntil: draft.validUntil || null,
    discountPct: Number(draft.discountPct) || 0,
    notes: draft.notes.trim(),
    lines: draft.lines.map((line) => ({
      sku: line.sku,
      name: line.name,
      unit: line.unit,
      quantity: line.quantity,
      priceUsd: line.priceUsd,
    })),
    signatureId,
    source: 'field',
  });

  const saveDraft = async () => {
    setSaveError(null);
    const validation = validateDraft();
    if (validation) {
      setSaveError(validation);
      return;
    }
    setSaving(true);
    try {
      if (selectedId) {
        if (!engine.online) {
          throw new Error('Editar un documento guardado requiere conexión. Puedes crear documentos nuevos sin conexión.');
        }
        const patch: Record<string, unknown> = {
          date: draft.date,
          validUntil: draft.validUntil || null,
          discountPct: Number(draft.discountPct) || 0,
          notes: draft.notes.trim(),
          clientPhone: draft.clientPhone.trim(),
          status: draft.status,
          lines: draft.lines.map((line) => ({
            sku: line.sku,
            name: line.name,
            unit: line.unit,
            quantity: line.quantity,
            priceUsd: line.priceUsd,
          })),
        };
        const response = await api.patch<{ document: SalesDocument }>(`/sales/documents/${selectedId}`, patch);
        setDocuments((prev) => prev.map((doc) => (doc.id === response.document.id ? response.document : doc)));
        setDraft(docToDraft(response.document));
        toast(`Documento ${response.document.number} actualizado.`, 'success');
      } else {
        const docId = newLocalId('doc');
        const entries: Array<{ kind: 'photo' | 'order'; payload: Record<string, unknown> }> = [];
        let signatureId: string | null = null;
        if (signatureDataUrl) {
          signatureId = newLocalId('sign');
          entries.push({ kind: 'photo', payload: { id: signatureId, kind: 'firma', dataUrl: signatureDataUrl } });
        }
        entries.push({ kind: 'order', payload: buildPayload(docId, signatureId) });
        await engine.enqueueMany(entries);
        toast('Documento guardado en el dispositivo. Se sincronizará automáticamente.', 'success');
        if (engine.online) {
          const result = await engine.syncNow();
          if (result && result.errors > 0) {
            toast('El documento quedó en cola con errores de sincronización. Revísalo desde Ruta de campo.', 'warning');
          }
          await fetchDocuments();
        }
        const created = documents.find((doc) => doc.id === docId);
        if (created) {
          setSelectedId(created.id);
          setDraft(docToDraft(created));
        } else {
          setDraft({ ...emptyDraft(user?.name ?? ''), type: draft.type });
        }
        setSignatureDataUrl(null);
      }
    } catch (error) {
      setSaveError(errorMessage(error));
    } finally {
      setSaving(false);
    }
  };

  const changeStatus = async (doc: SalesDocument, status: SalesDocStatus) => {
    setUpdatingStatus(true);
    try {
      const response = await api.patch<{ document: SalesDocument }>(`/sales/documents/${doc.id}`, { status });
      setDocuments((prev) => prev.map((entry) => (entry.id === response.document.id ? response.document : entry)));
      if (selectedId === doc.id) setDraft(docToDraft(response.document));
      toast(`Estado actualizado a ${DOC_STATUS_LABEL[status]}.`, 'success');
    } catch (error) {
      toast(errorMessage(error), 'error');
    } finally {
      setUpdatingStatus(false);
    }
  };

  const previewDocument = (): SalesDocument => {
    if (selectedDoc) return selectedDoc;
    return {
      id: draft.id ?? 'borrador',
      number: 'BORRADOR',
      type: draft.type,
      status: draft.status,
      clientCod: draft.clientCod,
      prospectId: draft.prospectId,
      clientName: draft.clientName || 'Cliente',
      clientPhone: draft.clientPhone,
      sellerId: user?.id ?? '',
      sellerName: user?.name ?? '',
      date: draft.date,
      validUntil: draft.validUntil || null,
      notes: draft.notes,
      lines: draft.lines,
      subtotalUsd: totals.subtotalUsd,
      discountPct: Number(draft.discountPct) || 0,
      totalUsd: totals.totalUsd,
      signatureId: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      createdBy: user?.id ?? '',
      source: 'manual',
    };
  };

  const printable = previewDocument();
  const selectedClientOption = clientOptions.find((entry) => entry.key === draft.clientKey);

  return (
    <div className="mx-auto max-w-[1500px] space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="label">Gestión comercial local</div>
          <h1 className="mt-0.5 flex items-center gap-2 text-[22px] font-semibold text-mist-50">
            <ShoppingCart className="h-5 w-5 text-signal" /> Pedidos y cotizaciones
          </h1>
          <p className="mt-1 max-w-2xl text-[12px] text-mist-400">
            Documentos locales de apoyo comercial para tu fuerza de ventas. Funcionan sin conexión y no escriben en tu ERP.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!engine.online && (
            <span className="inline-flex items-center gap-1.5 rounded-md border border-amber-400/35 bg-amber-400/10 px-2.5 py-1.5 text-[11px] font-medium text-amber-200">
              <WifiOff className="h-3.5 w-3.5" /> Sin conexión · se guardará en cola cifrada
            </span>
          )}
          <button type="button" className="btn btn-sm" onClick={() => startNew('quote')}>
            <FileText className="h-3.5 w-3.5" /> Nueva cotización
          </button>
          <button type="button" className="btn btn-sm btn-primary" onClick={() => startNew('order')}>
            <Plus className="h-3.5 w-3.5" /> Nuevo pedido
          </button>
        </div>
      </div>

      {pendingOrders.length > 0 && (
        <div className="rounded-xl border border-amber-400/35 bg-amber-400/[0.07] px-3.5 py-2.5 text-[11.5px] text-amber-200">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>
              {pendingOrders.length} documento(s) local(es) pendiente(s) de sincronizar
              {pendingOrders.some((item) => item.lastError) ? ' · con errores de envío' : ''}.
            </span>
            {engine.online && (
              <button type="button" className="btn btn-xs" onClick={() => void engine.syncNow().then(() => fetchDocuments())}>
                <RefreshCw className="h-3 w-3" /> Sincronizar ahora
              </button>
            )}
          </div>
        </div>
      )}

      <div className="grid gap-4 xl:grid-cols-[340px_minmax(0,1fr)]">
        <aside className="panel space-y-3 p-3.5">
          <div className="flex items-center justify-between gap-2">
            <div className="text-[12.5px] font-semibold text-mist-100">Documentos locales</div>
            <button type="button" className="btn btn-xs btn-ghost" onClick={() => void fetchDocuments()} disabled={loadingDocs || !engine.online}>
              <RefreshCw className={cn('h-3 w-3', loadingDocs && 'animate-spin')} /> Actualizar
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <select className="input text-[11.5px]" value={filterType} onChange={(event) => setFilterType(event.target.value as 'all' | SalesDocType)}>
              <option value="all">Todos</option>
              <option value="quote">Cotizaciones</option>
              <option value="order">Pedidos</option>
            </select>
            <select className="input text-[11.5px]" value={filterStatus} onChange={(event) => setFilterStatus(event.target.value as 'all' | SalesDocStatus)}>
              <option value="all">Estados</option>
              {Object.entries(DOC_STATUS_LABEL).map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
          </div>
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-mist-500" />
            <input
              className="input pl-8 text-[11.5px]"
              placeholder="Buscar por número o cliente…"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </div>
          {docsError && <div className="rounded-lg border border-rose-400/30 bg-rose-400/10 px-2.5 py-2 text-[11px] text-rose-200">{docsError}</div>}
          {loadingDocs && !documents.length ? (
            <div className="flex items-center gap-2 py-4 text-[11.5px] text-mist-500">
              <Loader2 className="h-3.5 w-3.5 animate-spin" /> Cargando documentos…
            </div>
          ) : !filteredDocuments.length ? (
            <p className="rounded-lg border border-dashed border-line px-3 py-4 text-center text-[11.5px] text-mist-500">
              No hay documentos locales guardados.
            </p>
          ) : (
            <div className="max-h-[520px] space-y-1.5 overflow-y-auto pr-1">
              {filteredDocuments.map((doc) => (
                <button
                  key={doc.id}
                  type="button"
                  onClick={() => selectDocument(doc)}
                  className={cn(
                    'w-full rounded-lg border p-2.5 text-left transition-colors',
                    selectedId === doc.id
                      ? 'border-signal/45 bg-signal/10'
                      : 'border-line bg-abyss-900/40 hover:border-line-strong hover:bg-abyss-850/60',
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[12px] font-semibold text-mist-100">{doc.number}</span>
                    <span className={cn('rounded border px-1.5 py-0.5 text-[9.5px] font-semibold', STATUS_STYLE[doc.status])}>
                      {DOC_STATUS_LABEL[doc.status]}
                    </span>
                  </div>
                  <div className="mt-1 truncate text-[11.5px] text-mist-300">{doc.clientName}</div>
                  <div className="mt-1 flex items-center justify-between text-[10.5px] text-mist-500">
                    <span>{DOC_TYPE_LABEL[doc.type]} · {doc.date}</span>
                    <span className="nums font-medium text-mist-200">USD {doc.totalUsd.toFixed(2)}</span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </aside>

        <section className="panel space-y-4 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3">
            <div>
              <div className="text-[13px] font-semibold text-mist-50">
                {selectedId && selectedDoc ? `${DOC_TYPE_LABEL[selectedDoc.type]} ${selectedDoc.number}` : `Nuevo ${draft.type === 'quote' ? 'cotización' : 'pedido'} local`}
              </div>
              <div className="text-[11px] text-mist-500">
                {selectedId ? `Creado por ${selectedDoc?.sellerName ?? user?.name}` : 'Se guarda primero en el dispositivo y se sincroniza cuando haya señal.'}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button type="button" className="btn btn-xs" onClick={() => openSalesDocumentPrint(printable, organizationName, selectedClientOption?.address)}>
                <FileDown className="h-3 w-3" /> Imprimir / PDF
              </button>
              <button type="button" className="btn btn-xs" onClick={() => openSalesDocumentWhatsApp(printable, organizationName)}>
                <MessageCircle className="h-3 w-3" /> WhatsApp
              </button>
            </div>
          </div>

          {selectedDoc && (
            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-line bg-abyss-900/40 px-3 py-2">
              <span className="text-[11px] text-mist-500">Estado:</span>
              <span className={cn('rounded border px-2 py-0.5 text-[10.5px] font-semibold', STATUS_STYLE[selectedDoc.status])}>
                {DOC_STATUS_LABEL[selectedDoc.status]}
              </span>
              {selectedDoc.type === 'quote' && selectedDoc.status !== 'confirmed' && selectedDoc.status !== 'cancelled' && (
                <button type="button" className="btn btn-xs" disabled={updatingStatus || !engine.online} onClick={() => void changeStatus(selectedDoc, 'sent')}>
                  Marcar enviada
                </button>
              )}
              {canManageAll && selectedDoc.status !== 'confirmed' && selectedDoc.status !== 'fulfilled' && selectedDoc.status !== 'cancelled' && (
                <button type="button" className="btn btn-xs btn-primary" disabled={updatingStatus || !engine.online} onClick={() => void changeStatus(selectedDoc, selectedDoc.type === 'order' ? 'confirmed' : 'confirmed')}>
                  <CheckCircle2 className="h-3 w-3" /> Confirmar
                </button>
              )}
              {canManageAll && selectedDoc.type === 'order' && selectedDoc.status === 'confirmed' && (
                <button type="button" className="btn btn-xs" disabled={updatingStatus || !engine.online} onClick={() => void changeStatus(selectedDoc, 'fulfilled')}>
                  Marcar cumplido
                </button>
              )}
              {selectedDoc.status !== 'cancelled' && selectedDoc.status !== 'fulfilled' && (
                <button type="button" className="btn btn-xs btn-danger ml-auto" disabled={updatingStatus || !engine.online} onClick={() => void changeStatus(selectedDoc, 'cancelled')}>
                  Cancelar
                </button>
              )}
            </div>
          )}

          <div className="grid gap-3 md:grid-cols-2">
            <div>
              <label className="label" htmlFor="order-type">Tipo</label>
              <select
                id="order-type"
                className="input mt-1"
                value={draft.type}
                disabled={Boolean(selectedId)}
                onChange={(event) => setDraft((prev) => ({ ...prev, type: event.target.value as SalesDocType }))}
              >
                <option value="quote">Cotización</option>
                <option value="order">Pedido</option>
              </select>
            </div>
            <div>
              <label className="label" htmlFor="order-status">Estado inicial</label>
              <select
                id="order-status"
                className="input mt-1"
                value={draft.status}
                onChange={(event) => setDraft((prev) => ({ ...prev, status: event.target.value as SalesDocStatus }))}
              >
                <option value="draft">Borrador</option>
                <option value="sent">Enviada</option>
                {canManageAll && <option value="confirmed">Confirmado</option>}
                {canManageAll && <option value="fulfilled">Cumplido</option>}
                <option value="cancelled">Cancelado</option>
              </select>
            </div>
          </div>

          <div className="grid gap-3 md:grid-cols-[1fr_auto]">
            <div>
              <label className="label" htmlFor="order-client-search">Cliente</label>
              <div className="mt-1 flex flex-wrap gap-2">
                <div className="relative min-w-[190px] flex-1">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-mist-500" />
                  <input
                    id="order-client-search"
                    className="input pl-8"
                    placeholder="Buscar cliente o prospecto por nombre, RIF o teléfono…"
                    value={clientSearch}
                    onChange={(event) => setClientSearch(event.target.value)}
                  />
                </div>
                <button type="button" className="btn btn-sm btn-ghost" onClick={() => setScannerTarget('client')} title="Escanear RIF o código de cliente">
                  <ScanLine className="h-3.5 w-3.5" /> Escanear
                </button>
              </div>
              <select
                className="input mt-2"
                value={draft.clientKey}
                onChange={(event) => selectClient(event.target.value)}
                aria-label="Seleccionar cliente"
              >
                <option value="">Selecciona un cliente…</option>
                {filteredClients.map((option) => (
                  <option key={option.key} value={option.key}>
                    {option.label} · {option.zone || 'sin zona'}
                  </option>
                ))}
                <option value="manual">Otro cliente (escribir nombre manualmente)</option>
              </select>
            </div>
            <div className="flex items-end">
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={() => {
                  setClientSearch('');
                  selectClient('manual');
                }}
              >
                <Plus className="h-3.5 w-3.5" /> Cliente manual
              </button>
            </div>
          </div>

          {(draft.manualClient || draft.clientKey === 'manual' || !draft.clientKey) && (
            <div className="grid gap-3 md:grid-cols-2">
              <div>
                <label className="label" htmlFor="order-client-name">Nombre del cliente</label>
                <input
                  id="order-client-name"
                  className="input mt-1"
                  value={draft.clientName}
                  onChange={(event) => setDraft((prev) => ({ ...prev, clientName: event.target.value, manualClient: true }))}
                  placeholder="Ej. Farmacia San José, C.A."
                />
              </div>
              <div>
                <label className="label" htmlFor="order-client-phone">Teléfono / WhatsApp</label>
                <input
                  id="order-client-phone"
                  className="input mt-1"
                  value={draft.clientPhone}
                  onChange={(event) => setDraft((prev) => ({ ...prev, clientPhone: event.target.value }))}
                  placeholder="Ej. 0414-5550101"
                />
              </div>
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-4">
            <div>
              <label className="label" htmlFor="order-date">Fecha</label>
              <input id="order-date" type="date" className="input mt-1" value={draft.date} onChange={(event) => setDraft((prev) => ({ ...prev, date: event.target.value }))} />
            </div>
            <div>
              <label className="label" htmlFor="order-valid">Vigencia</label>
              <input id="order-valid" type="date" className="input mt-1" value={draft.validUntil} onChange={(event) => setDraft((prev) => ({ ...prev, validUntil: event.target.value }))} />
            </div>
            <div>
              <label className="label" htmlFor="order-discount">Descuento %</label>
              <input
                id="order-discount"
                type="number"
                min={0}
                max={100}
                step="0.5"
                className="input mt-1"
                value={draft.discountPct}
                onChange={(event) => setDraft((prev) => ({ ...prev, discountPct: event.target.value }))}
              />
            </div>
            <div className="flex flex-col justify-end">
              <div className="rounded-lg border border-line bg-abyss-900/50 px-3 py-2 text-right">
                <div className="text-[10px] uppercase tracking-wide text-mist-500">Total</div>
                <div className="nums text-[16px] font-semibold text-mist-50">USD {totals.totalUsd.toFixed(2)}</div>
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-line bg-abyss-900/35 p-3">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-[12.5px] font-semibold text-mist-100">
                <PackagePlus className="h-4 w-4 text-signal" /> Productos
              </div>
              <span className="text-[10.5px] text-mist-500">Catálogo local de inventario · {fmtInt(inventory.length)} SKU</span>
            </div>
            <div className="flex flex-wrap gap-2">
              <div className="relative min-w-[210px] flex-1">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-mist-500" />
                <input
                  className="input pl-8"
                  placeholder="Buscar producto por nombre, SKU o código de barras…"
                  value={productSearch}
                  onChange={(event) => setProductSearch(event.target.value)}
                />
              </div>
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => setScannerTarget('product')}>
                <ScanLine className="h-3.5 w-3.5" /> Escanear producto
              </button>
            </div>
            {productSearch.trim() && (
              <div className="mt-2 max-h-48 space-y-1 overflow-y-auto rounded-lg border border-line bg-abyss-950/40 p-1.5">
                {filteredInventory.length ? (
                  filteredInventory.slice(0, 20).map((item) => (
                    <button
                      key={item.sku}
                      type="button"
                      onClick={() => addProduct(item)}
                      className="flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-[11.5px] hover:bg-abyss-800"
                    >
                      <span className="min-w-0">
                        <span className="block truncate font-medium text-mist-200">{item.name}</span>
                        <span className="block text-[10px] text-mist-500">{item.sku} · disponible {fmtInt(item.available)} · {item.unit}</span>
                      </span>
                      <span className="nums shrink-0 text-mist-100">USD {item.priceUsd.toFixed(2)}</span>
                    </button>
                  ))
                ) : (
                  <div className="px-2 py-2 text-[11px] text-mist-500">Sin coincidencias en el catálogo local.</div>
                )}
              </div>
            )}
            {!inventory.length && (
              <p className="mt-2 rounded-lg border border-dashed border-line px-3 py-3 text-[11.5px] text-mist-500">
                No hay productos en el catálogo local. Cárgalos desde Ruta de campo → Inventario.
              </p>
            )}
            <div className="mt-3 overflow-x-auto">
              <table className="w-full min-w-[540px] text-[11.5px]">
                <thead>
                  <tr className="border-b border-line text-left text-[10px] uppercase tracking-wide text-mist-500">
                    <th className="py-1.5 pr-2">Producto</th>
                    <th className="w-24 px-2 py-1.5">Cantidad</th>
                    <th className="w-28 px-2 py-1.5">Precio USD</th>
                    <th className="w-28 px-2 py-1.5 text-right">Importe</th>
                    <th className="w-8" />
                  </tr>
                </thead>
                <tbody>
                  {draft.lines.length ? (
                    draft.lines.map((line, index) => (
                      <tr key={line.sku} className="border-b border-line/60 last:border-0">
                        <td className="py-2 pr-2">
                          <div className="font-medium text-mist-100">{line.name}</div>
                          <div className="text-[10px] text-mist-500">{line.sku} · {line.unit}</div>
                        </td>
                        <td className="px-2 py-2">
                          <input
                            type="number"
                            min="0.01"
                            step="1"
                            className="input h-8 w-20 text-[11.5px]"
                            value={line.quantity}
                            onChange={(event) => updateLine(index, { quantity: Number(event.target.value) })}
                          />
                        </td>
                        <td className="px-2 py-2">
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            className="input h-8 w-24 text-[11.5px]"
                            value={line.priceUsd}
                            onChange={(event) => updateLine(index, { priceUsd: Number(event.target.value) })}
                          />
                        </td>
                        <td className="nums px-2 py-2 text-right font-medium text-mist-100">
                          USD {(line.quantity * line.priceUsd).toFixed(2)}
                        </td>
                        <td className="py-2 text-right">
                          <button type="button" className="btn btn-xs btn-ghost !px-1" onClick={() => removeLine(index)} aria-label="Quitar producto">
                            <Trash2 className="h-3.5 w-3.5 text-rose-300" />
                          </button>
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={5} className="py-4 text-center text-[11.5px] text-mist-500">
                        Agrega productos desde el catálogo local.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="grid gap-3 md:grid-cols-[1fr_280px]">
            <div>
              <label className="label" htmlFor="order-notes">Notas</label>
              <textarea
                id="order-notes"
                className="input mt-1 min-h-[74px] resize-y"
                value={draft.notes}
                onChange={(event) => setDraft((prev) => ({ ...prev, notes: event.target.value }))}
                placeholder="Condiciones de entrega, observaciones, promesa de pago…"
                maxLength={1500}
              />
            </div>
            {!selectedId && (
              <div className="rounded-lg border border-line bg-abyss-900/35 p-2.5">
                <SignaturePad onChange={setSignatureDataUrl} height={95} label="Firma de recibido (opcional)" />
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
            <div className="text-[11px] text-mist-500">
              Subtotal USD {totals.subtotalUsd.toFixed(2)}
              {Number(draft.discountPct) > 0 ? ` · Descuento ${Number(draft.discountPct)}%` : ''} · Total USD {totals.totalUsd.toFixed(2)}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {saveError && <span className="text-[11.5px] text-rose-300">{saveError}</span>}
              {!selectedId && draft.lines.length > 0 && (
                <button type="button" className="btn btn-sm btn-ghost" onClick={() => setDraft({ ...emptyDraft(user?.name ?? ''), type: draft.type })}>
                  <X className="h-3.5 w-3.5" /> Limpiar
                </button>
              )}
              <button type="button" className="btn btn-sm btn-primary" onClick={() => void saveDraft()} disabled={saving || (!engine.online && Boolean(selectedId))}>
                {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : selectedId ? <Save className="h-3.5 w-3.5" /> : engine.online ? <Save className="h-3.5 w-3.5" /> : <Clock className="h-3.5 w-3.5" />}
                {selectedId ? 'Guardar cambios' : engine.online ? 'Guardar documento' : 'Guardar en cola sin conexión'}
              </button>
            </div>
          </div>
          {selectedDoc?.updatedAt && (
            <div className="text-right text-[10px] text-mist-500">Última actualización: {fmtShortDateTime(selectedDoc.updatedAt)}</div>
          )}
        </section>
      </div>

      {scannerTarget && <CodeScanner onDetected={handleScannerDetected} onClose={() => setScannerTarget(null)} title={scannerTarget === 'product' ? 'Escanear producto' : 'Escanear RIF o cliente'} />}
    </div>
  );
}
