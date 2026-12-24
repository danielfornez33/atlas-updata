import { matchEntityCode } from '../catalog.js';
import {
  asArray,
  assertSnapshotReady,
  dayKey,
  emptySnapshot,
  fetchJson,
  getPublic,
  mapLimit,
  num,
  record,
  requireField,
  requireSecret,
  round2,
  text,
  todayKey,
} from './common.js';
import type {
  Connector,
  ConnectorConfig,
  ConnectorDef,
  ConnectorSnapshotResult,
  ConnectorTestResult,
} from './types.js';
import type {
  ErpAccount,
  ErpInventoryLot,
  ErpOrder,
  ErpOrderLine,
  ErpPayment,
  ErpProduct,
  ErpReceivable,
  ErpSnapshot,
} from '../erp.js';

const ORDER_PAGE_LIMIT = 3;
const INVOICE_PAGE_LIMIT = 3;
const PAGE_SIZE = 100;

const def: ConnectorDef = {
  id: 'dolibarr',
  name: 'Dolibarr',
  tagline: 'Dolibarr ERP / CRM (REST API)',
  description:
    'Conecta tu instalación Dolibarr con una clave de API. Sincroniza terceros/clientes, productos, pedidos, facturas, cobros y stock.',
  fields: [
    {
      key: 'url',
      label: 'URL de Dolibarr',
      type: 'url',
      required: true,
      placeholder: 'https://erp.midrogueria.com',
      help: 'URL base de Dolibarr. La integración usa /api/index.php automáticamente.',
    },
    {
      key: 'apiKey',
      label: 'Clave de API (DOLAPIKEY)',
      type: 'password',
      required: true,
      secret: true,
      placeholder: '••••••••••••••••••••••••••••',
      help: 'Se genera en Dolibarr: Inicio → Configuración → Módulos → API REST, o en la ficha del usuario → Clave de API. Se cifra y nunca se muestra.',
    },
  ],
  notes: [
    'Usa el encabezado DOLAPIKEY (no se envía la clave en la URL).',
    'Sincroniza los últimos 300 pedidos y 300 facturas para proteger el rendimiento de tu servidor Dolibarr.',
    'Los pedidos se leen en detalle para obtener sus líneas; los cobros se derivan del estado de pago de las facturas.',
    'Los importes se asumen en USD. El stock se toma de stock_reel cuando está disponible en el catálogo de productos.',
  ],
};

interface DolibarrConfig {
  base: string;
  host: string;
  apiKey: string;
}

function buildApiBase(rawUrl: string): { base: string; host: string } {
  const trimmed = rawUrl.replace(/\/+$/, '');
  let host = trimmed;
  try {
    host = new URL(trimmed).host;
  } catch {
    // se conserva el valor original
  }
  let base: string;
  if (/\/api\/index\.php$/i.test(trimmed)) base = trimmed;
  else if (/\/api$/i.test(trimmed)) base = `${trimmed}/index.php`;
  else base = `${trimmed}/api/index.php`;
  return { base, host };
}

function readConfig(config: ConnectorConfig): DolibarrConfig {
  const rawUrl = requireField(getPublic(config, 'url'), 'URL de Dolibarr');
  const { base, host } = buildApiBase(rawUrl);
  return {
    base,
    host,
    apiKey: requireSecret(config, 'apiKey', 'Clave de API (DOLAPIKEY)'),
  };
}

async function apiGet<T = unknown>(cfg: DolibarrConfig, path: string): Promise<T> {
  const { data } = await fetchJson<T>(`${cfg.base}/${path}`, {
    headers: { DOLAPIKEY: cfg.apiKey },
  });
  return data;
}

function listFrom(data: unknown): Array<Record<string, unknown>> {
  if (Array.isArray(data)) return data.map((item) => record(item));
  if (data && typeof data === 'object') {
    const values = Object.values(data as Record<string, unknown>);
    if (values.every((item) => item === null || typeof item === 'object')) {
      return values.map((item) => record(item));
    }
  }
  return [];
}

async function listPages(cfg: DolibarrConfig, resource: string, maxPages: number): Promise<Array<Record<string, unknown>>> {
  const items: Array<Record<string, unknown>> = [];
  for (let page = 0; page < maxPages; page += 1) {
    const query = new URLSearchParams({
      limit: String(PAGE_SIZE),
      page: String(page),
      sortfield: 't.rowid',
      sortorder: resource === 'orders' || resource === 'invoices' ? 'DESC' : 'ASC',
    });
    const batch = listFrom(await apiGet<unknown>(cfg, `${resource}?${query.toString()}`));
    items.push(...batch);
    if (batch.length < PAGE_SIZE) break;
  }
  return items;
}

function dolibarrOrderState(row: Record<string, unknown>): string {
  const raw = Number(row.statut ?? row.fk_statut);
  const map: Record<number, string> = {
    0: 'borrador',
    1: 'facturado',
    2: 'entregado',
    3: 'cerrado',
    4: 'anulado',
  };
  return Number.isFinite(raw) ? map[raw] ?? text(row.statut) : 'pendiente';
}

function truthy(value: unknown): boolean {
  return value === true || value === 1 || value === '1' || value === 'true';
}

export async function testDolibarr(config: ConnectorConfig): Promise<ConnectorTestResult> {
  const cfg = readConfig(config);
  const data = await apiGet<unknown>(cfg, 'thirdparties?limit=1&page=0&sortfield=t.rowid&sortorder=ASC');
  const rows = listFrom(data);
  return {
    ok: true,
    message: `Conexión Dolibarr verificada${rows.length ? ` (${rows.length} tercero accesible)` : ''}.`,
    details: { host: cfg.host, thirdparties: rows.length },
  };
}

export async function fetchDolibarrSnapshot(config: ConnectorConfig): Promise<ConnectorSnapshotResult> {
  const cfg = readConfig(config);
  const warnings: string[] = [];

  const [thirdpartyRows, productRows, orderList] = await Promise.all([
    listPages(cfg, 'thirdparties', 50),
    listPages(cfg, 'products', 35),
    listPages(cfg, 'orders', ORDER_PAGE_LIMIT),
  ]);
  const invoiceList = await listPages(cfg, 'invoices', INVOICE_PAGE_LIMIT).catch((error) => {
    warnings.push(`Facturas Dolibarr: ${error instanceof Error ? error.message : 'no disponibles'}`);
    return [] as Array<Record<string, unknown>>;
  });

  /* Clientes / terceros */
  const accounts: ErpAccount[] = [];
  const accountById = new Map<number, ErpAccount>();
  const usedCodes = new Set<string>();
  const pushAccount = (account: ErpAccount): ErpAccount => {
    let code = account.codigo;
    let guard = 0;
    while (usedCodes.has(code) && guard < 100) {
      guard += 1;
      code = `${account.codigo}-${guard}`;
    }
    account.codigo = code;
    usedCodes.add(code);
    accounts.push(account);
    return account;
  };

  const buildAccountFromThirdparty = (row: Record<string, unknown>): ErpAccount => {
    const id = Number(row.id);
    const cliente = row.client !== undefined ? Number(row.client) : 1;
    const fournisseur = row.fournisseur !== undefined ? Number(row.fournisseur) : 0;
    void cliente;
    void fournisseur;
    const nombre = text(row.name) || text(row.name_alias) || `Tercero Dolibarr ${id}`;
    const town = text(row.town);
    const estado = '';
    const rif = text(row.vat) || text(row.tva_intra) || text(row.siren);
    const sellerId = Number(row.fk_user ?? row.fk_user_author ?? row.user_author_id);
    const code = text(row.code_client);
    const account: ErpAccount = {
      codigo: code && code !== '-1' ? code : `DOL-C-${id}`,
      nombre,
      cod_entidad: matchEntityCode(rif, nombre),
      rif: rif || null,
      estado,
      ciudad: town,
      zona: town,
      telefono: text(row.phone) || null,
      email: text(row.email) || null,
      vendedor_id: Number.isFinite(sellerId) && sellerId > 0 ? `dol_user_${sellerId}` : 'sin_asignar',
      vendedor_nombre: Number.isFinite(sellerId) && sellerId > 0 ? `Usuario Dolibarr #${sellerId}` : 'Sin vendedor',
      credito_limite_usd: Math.max(0, num(row.outstanding_limit)),
      activo: row.status === undefined || row.status === null ? true : truthy(row.status),
    };
    return pushAccount(account);
  };

  for (const row of thirdpartyRows) {
    const client = row.client !== undefined ? Number(row.client) : 1;
    const supplier = row.fournisseur !== undefined ? Number(row.fournisseur) : 0;
    if (client === 0 && supplier > 0) continue;
    const account = buildAccountFromThirdparty(row);
    const id = Number(row.id);
    if (Number.isFinite(id)) accountById.set(id, account);
  }

  const ensureAccount = async (socid: number, fallbackName?: string): Promise<ErpAccount> => {
    const cached = accountById.get(socid);
    if (cached) return cached;
    let row: Record<string, unknown> | null = null;
    try {
      const detail = await apiGet<unknown>(cfg, `thirdparties/${socid}`);
      const parsed = record(detail);
      if (Object.keys(parsed).length) row = parsed;
    } catch {
      // se crea una cuenta mínima con los datos disponibles
    }
    const base = row ?? { id: socid, name: fallbackName || `Cliente Dolibarr ${socid}` };
    if (!base.name) base.name = fallbackName || `Cliente Dolibarr ${socid}`;
    const account = buildAccountFromThirdparty(base);
    accountById.set(socid, account);
    return account;
  };

  /* Productos e inventario */
  const products: ErpProduct[] = [];
  const productByRef = new Map<string, ErpProduct>();
  const productById = new Map<number, ErpProduct>();
  const inventory: ErpInventoryLot[] = [];
  for (const row of productRows) {
    const id = Number(row.id);
    const sku = text(row.ref) || text(row.product_ref) || `DOL-P-${id}`;
    const priceSource = row.price !== undefined && row.price !== null && row.price !== '' ? row.price : row.price_ttc;
    const costRaw = row.cost_price;
    const cost = costRaw !== undefined && costRaw !== null && costRaw !== '' ? Math.max(0, round2(num(costRaw))) : null;
    const stockRaw = row.stock_reel ?? row.stock;
    const product: ErpProduct = {
      sku,
      nombre: text(row.label) || text(row.name) || sku,
      categoria: text(row.categorie) || text(row.category) || 'General',
      laboratorio: text(row.laboratorio) || text(row.manufacturer) || text(row.brand) || '',
      presentacion: text(row.presentation) || text(row.presentacion) || '',
      precio_usd: round2(Math.max(0, num(priceSource))),
      costo_usd: cost,
      stock_minimo: Math.max(0, Math.round(num(row.seuil_stock_alerte))),
    };
    products.push(product);
    productByRef.set(sku, product);
    if (Number.isFinite(id)) productById.set(id, product);
    if (stockRaw !== undefined && stockRaw !== null && stockRaw !== '' && Number.isFinite(Number(stockRaw))) {
      inventory.push({
        sku,
        producto: product.nombre,
        lote: `DOL-${text(row.ref) || id}`,
        cantidad: Math.max(0, Math.round(Number(stockRaw))),
        reservado: Math.max(0, Math.round(num(row.reserved_qty ?? row.stock_reserved))),
        fecha_vencimiento: null,
        almacen: 'Dolibarr',
        costo_unitario_usd: product.costo_usd,
        stock_minimo: product.stock_minimo || null,
      });
    }
  }

  /* Pedidos con detalle de líneas */
  const orders: ErpOrder[] = [];
  let lineWarnings = 0;
  const orderResults = await mapLimit(orderList, 4, async (row) => {
    const id = Number(row.id);
    if (!Number.isFinite(id)) return null;
    let detail: Record<string, unknown> = row;
    try {
      const fetched = await apiGet<unknown>(cfg, `orders/${id}`);
      const parsed = record(fetched);
      if (Object.keys(parsed).length) detail = { ...row, ...parsed };
    } catch {
      lineWarnings += 1;
    }
    const rawLines = asArray<Record<string, unknown>>(detail.lines);
    const lineas: ErpOrderLine[] = rawLines.map((line) => {
      const productId = Number(line.fk_product ?? line.product_id);
      const product = Number.isFinite(productId) ? productById.get(productId) : undefined;
      const sku = text(line.product_ref) || text(line.ref) || product?.sku || `DOL-P-${Number.isFinite(productId) ? productId : line.id}`;
      const cantidad = Math.max(0, Math.round(num(line.qty)));
      const precio = num(line.subprice);
      const total = line.total_ht !== undefined && line.total_ht !== null ? num(line.total_ht) : cantidad * precio;
      return {
        sku,
        producto: text(line.label) || text(line.desc) || product?.nombre || sku,
        cantidad,
        precio_unitario_usd: round2(precio),
        total_usd: round2(Math.max(0, total)),
      };
    }).filter((line) => line.cantidad > 0);
    if (!lineas.length) return null;
    const socid = Number(row.socid ?? row.fk_soc);
    if (!Number.isFinite(socid) || socid <= 0) return null;
    const account = await ensureAccount(socid, text(row.company_name) || text(row.societe));
    const sellerId = Number(row.fk_user_author ?? row.fk_user_valid ?? row.fk_user);
    const sellerName = Number.isFinite(sellerId) && sellerId > 0 ? `Usuario Dolibarr #${sellerId}` : 'Sin vendedor';
    const total = row.total_ht !== undefined && row.total_ht !== null ? num(row.total_ht) : round2(lineas.reduce((sum, line) => sum + line.total_usd, 0));
    const fecha = dayKey(row.date_commande ?? row.date ?? row.date_creation) || todayKey();
    const order: ErpOrder = {
      id: `DOL-O-${id}`,
      numero: text(row.ref) || String(id),
      codigo_cliente: account.codigo,
      cliente_nombre: account.nombre,
      fecha,
      estado: dolibarrOrderState(row),
      vendedor_id: Number.isFinite(sellerId) && sellerId > 0 ? `dol_user_${sellerId}` : 'sin_asignar',
      vendedor_nombre: sellerName,
      lineas,
      total_usd: round2(Math.max(0, total)),
      moneda: text(row.multicurrency_code) || 'USD',
      tasa: null,
      notas: text(row.note_private) || text(row.note_public),
    };
    return order;
  });
  for (const order of orderResults) {
    if (order) orders.push(order);
  }
  if (lineWarnings > 0) {
    warnings.push(`${lineWarnings} pedido(s) no devolvieron su detalle de líneas; se omitieron.`);
  }
  if (orderList.length >= ORDER_PAGE_LIMIT * PAGE_SIZE) {
    warnings.push(`Sincronización limitada a los últimos ${ORDER_PAGE_LIMIT * PAGE_SIZE} pedidos de Dolibarr.`);
  }

  /* Cartera y cobros desde facturas */
  const receivables: ErpReceivable[] = [];
  const payments: ErpPayment[] = [];
  const invoiceResults = await mapLimit(invoiceList, 4, async (row) => {
    const id = Number(row.id);
    if (!Number.isFinite(id)) return null;
    const rawStatus = row.statut ?? row.fk_statut;
    const statusNum = Number(rawStatus);
    if (Number.isFinite(statusNum) && (statusNum === 0 || statusNum === 3)) return null;
    const socid = Number(row.socid ?? row.fk_soc);
    if (!Number.isFinite(socid) || socid <= 0) return null;
    const account = await ensureAccount(socid, text(row.company_name) || text(row.societe));
    const total = row.total_ht !== undefined && row.total_ht !== null && num(row.total_ht) > 0 ? num(row.total_ht) : num(row.total_ttc);
    if (total <= 0) return null;
    const emision = dayKey(row.date ?? row.date_facture) || todayKey();
    const vencimiento = dayKey(row.date_lim_reglement ?? row.fin_validite) || emision;
    const numero = text(row.ref) || String(id);
    const paid = truthy(row.paye) || statusNum === 2;
    if (paid) {
      return {
        kind: 'payment' as const,
        payment: {
          id: `DOL-PAY-${id}`,
          codigo_cliente: account.codigo,
          cliente_nombre: account.nombre,
          fecha: emision,
          monto_usd: round2(total),
          monto_ves: null,
          tasa: null,
          metodo: text(row.mode_reglement_label) || 'Dolibarr',
          factura_id: numero,
          referencia: numero,
        } satisfies ErpPayment,
      };
    }
    return {
      kind: 'receivable' as const,
      receivable: {
        id: `DOL-INV-${id}`,
        codigo_cliente: account.codigo,
        cliente_nombre: account.nombre,
        numero_factura: numero,
        fecha_emision: emision,
        fecha_vencimiento: vencimiento,
        monto_usd: round2(total),
        abonado_usd: 0,
        saldo_usd: round2(total),
        vendedor_id: account.vendedor_id,
        vendedor_nombre: account.vendedor_nombre,
      } satisfies ErpReceivable,
    };
  });
  for (const result of invoiceResults) {
    if (!result) continue;
    if (result.kind === 'payment') payments.push(result.payment);
    else receivables.push(result.receivable);
  }
  if (invoiceList.length >= INVOICE_PAGE_LIMIT * PAGE_SIZE) {
    warnings.push(`Sincronización limitada a las últimas ${INVOICE_PAGE_LIMIT * PAGE_SIZE} facturas de Dolibarr.`);
  }

  assertSnapshotReady({ cuentas: accounts, productos: products, pedidos: orders } as ErpSnapshot);
  const snapshot = emptySnapshot(`dolibarr:${cfg.host}`, `dolibarr-${Date.now()}`);
  snapshot.cuentas = accounts;
  snapshot.productos = products;
  snapshot.pedidos = orders;
  snapshot.cuentas_por_cobrar = receivables;
  snapshot.cobros = payments;
  snapshot.inventario = inventory;

  return {
    snapshot,
    warnings,
    details: {
      cuentas: accounts.length,
      productos: products.length,
      pedidos: orders.length,
      cuentas_por_cobrar: receivables.length,
      cobros: payments.length,
      inventario: inventory.length,
    },
  };
}

export const dolibarrConnector: Connector = {
  def,
  test: testDolibarr,
  fetchSnapshot: fetchDolibarrSnapshot,
};
