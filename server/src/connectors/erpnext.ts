import { matchEntityCode } from '../catalog.js';
import {
  asArray,
  assertSnapshotReady,
  dayKey,
  emptySnapshot,
  fetchJson,
  getPublic,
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

const def: ConnectorDef = {
  id: 'erpnext',
  name: 'ERPNext / Frappe',
  tagline: 'ERPNext (Frappe Framework REST API)',
  description:
    'Conecta tu instancia ERPNext o Frappe mediante token de API (api_key:api_secret). Sincroniza clientes, artículos, órdenes de venta, facturas, pagos y existencias por almacén.',
  fields: [
    {
      key: 'url',
      label: 'URL de la instancia ERPNext',
      type: 'url',
      required: true,
      placeholder: 'https://erp.midrogueria.com',
      help: 'URL base del sitio Frappe/ERPNext, sin /api ni barra final.',
    },
    {
      key: 'apiKey',
      label: 'API Key',
      type: 'password',
      required: true,
      secret: true,
      placeholder: 'a1b2c3d4e5f6…',
      help: 'Se genera en ERPNext: Mi cuenta → Configuración → Claves de API. Se almacena cifrada.',
    },
    {
      key: 'apiSecret',
      label: 'API Secret',
      type: 'password',
      required: true,
      secret: true,
      placeholder: '••••••••••••••••••••••••',
      help: 'Secreto de la clave de API. Se cifra y nunca se muestra después de guardar.',
    },
  ],
  notes: [
    'Autenticación por token de Frappe: Authorization: token api_key:api_secret.',
    'Las órdenes se leen de Sales Order (con sus líneas) y la cartera de Sales Invoice (outstanding_amount).',
    'Los cobros provienen de Payment Entry (party_type Customer, payment_type Receive).',
    'El inventario se toma de Bin por artículo y almacén.',
  ],
};

interface ErpNextConfig {
  base: string;
  host: string;
  apiKey: string;
  apiSecret: string;
  auth: string;
}

function readConfig(config: ConnectorConfig): ErpNextConfig {
  const rawUrl = requireField(getPublic(config, 'url'), 'URL de la instancia ERPNext').replace(/\/+$/, '');
  let host = rawUrl;
  try {
    host = new URL(rawUrl).host;
  } catch {
    // se conserva el valor original
  }
  const apiKey = requireSecret(config, 'apiKey', 'API Key');
  const apiSecret = requireSecret(config, 'apiSecret', 'API Secret');
  return {
    base: rawUrl,
    host,
    apiKey,
    apiSecret,
    auth: `token ${apiKey}:${apiSecret}`,
  };
}

async function listResource<T = Record<string, unknown>>(
  cfg: ErpNextConfig,
  doctype: string,
  fields: string[],
  maxPages: number,
  options: { filters?: unknown[]; orderBy?: string } = {},
): Promise<T[]> {
  const pageSize = 100;
  const items: T[] = [];
  for (let page = 0; page < maxPages; page += 1) {
    const params = new URLSearchParams();
    params.set('fields', JSON.stringify(fields));
    params.set('limit_start', String(page * pageSize));
    params.set('limit_page_length', String(pageSize));
    if (options.filters?.length) params.set('filters', JSON.stringify(options.filters));
    if (options.orderBy) params.set('order_by', options.orderBy);
    const url = `${cfg.base}/api/resource/${encodeURIComponent(doctype)}?${params.toString()}`;
    const { data } = await fetchJson<unknown>(url, { headers: { Authorization: cfg.auth } });
    const body = record(data);
    const batch = asArray<T>(Array.isArray(data) ? data : body.data);
    items.push(...batch);
    if (batch.length < pageSize) break;
  }
  return items;
}

function erpnextOrderState(status: string, docstatus: number): string {
  if (docstatus === 2) return 'anulado';
  const lower = status.toLowerCase();
  if (lower.includes('cancel')) return 'anulado';
  if (lower.includes('draft')) return 'borrador';
  if (lower.includes('completed')) return 'entregado';
  if (lower.includes('closed')) return 'cerrado';
  if (lower.includes('deliver') || lower.includes('bill')) return 'facturado';
  return status || 'pendiente';
}

export async function testErpNext(config: ConnectorConfig): Promise<ConnectorTestResult> {
  const cfg = readConfig(config);
  const { data } = await fetchJson<unknown>(`${cfg.base}/api/method/frappe.auth.get_logged_user`, {
    headers: { Authorization: cfg.auth },
  });
  const user = text(record(data).message) || 'usuario autenticado';
  return {
    ok: true,
    message: `Conexión ERPNext verificada (${user}).`,
    details: { site: cfg.host, user },
  };
}

export async function fetchErpNextSnapshot(config: ConnectorConfig): Promise<ConnectorSnapshotResult> {
  const cfg = readConfig(config);
  const warnings: string[] = [];

  const [customerRows, itemRows, orderRows, invoiceRows] = await Promise.all([
    listResource(cfg, 'Customer', ['name', 'customer_name', 'customer_group', 'territory', 'mobile_no', 'email_id', 'tax_id'], 50, {
      orderBy: 'name asc',
    }),
    listResource(
      cfg,
      'Item',
      ['name', 'item_code', 'item_name', 'item_group', 'brand', 'stock_uom', 'standard_rate', 'valuation_rate', 'is_stock_item'],
      35,
      { orderBy: 'name asc' },
    ),
    listResource(
      cfg,
      'Sales Order',
      ['name', 'customer', 'transaction_date', 'delivery_date', 'status', 'grand_total', 'currency', 'docstatus', 'items'],
      85,
      { orderBy: 'transaction_date desc' },
    ),
    listResource(
      cfg,
      'Sales Invoice',
      ['name', 'customer', 'posting_date', 'due_date', 'grand_total', 'paid_amount', 'outstanding_amount', 'status', 'currency', 'docstatus', 'is_return'],
      150,
      { orderBy: 'posting_date desc' },
    ).catch((error) => {
      warnings.push(`Facturas ERPNext: ${error instanceof Error ? error.message : 'no disponibles'}`);
      return [] as Array<Record<string, unknown>>;
    }),
  ]);

  /* Clientes */
  const accounts: ErpAccount[] = [];
  const accountByName = new Map<string, ErpAccount>();
  for (const row of customerRows) {
    const name = text(row.name) || text(row.customer_name);
    if (!name) continue;
    const nombre = text(row.customer_name) || name;
    const territorio = text(row.territory);
    const rif = text(row.tax_id);
    const account: ErpAccount = {
      codigo: name,
      nombre,
      cod_entidad: matchEntityCode(rif, nombre),
      rif: rif || null,
      estado: territorio,
      ciudad: '',
      zona: territorio,
      telefono: text(row.mobile_no) || null,
      email: text(row.email_id) || null,
      vendedor_id: 'sin_asignar',
      vendedor_nombre: 'Sin vendedor',
      credito_limite_usd: 0,
      activo: true,
    };
    accounts.push(account);
    accountByName.set(name, account);
  }

  const ensureAccount = (customer: string): ErpAccount => {
    let account = accountByName.get(customer);
    if (!account) {
      account = {
        codigo: customer || `ERP-C-${accounts.length + 1}`,
        nombre: customer || 'Cliente ERPNext',
        cod_entidad: matchEntityCode(null, customer),
        rif: null,
        estado: '',
        ciudad: '',
        zona: '',
        telefono: null,
        email: null,
        vendedor_id: 'sin_asignar',
        vendedor_nombre: 'Sin vendedor',
        credito_limite_usd: 0,
        activo: true,
      };
      accounts.push(account);
      accountByName.set(customer, account);
    }
    return account;
  };

  /* Artículos */
  const products: ErpProduct[] = [];
  const productBySku = new Map<string, ErpProduct>();
  for (const row of itemRows) {
    const sku = text(row.item_code) || text(row.name);
    if (!sku) continue;
    const hasCost = row.valuation_rate !== undefined && row.valuation_rate !== null && row.valuation_rate !== '';
    const product: ErpProduct = {
      sku,
      nombre: text(row.item_name) || sku,
      categoria: text(row.item_group) || 'General',
      laboratorio: text(row.brand),
      presentacion: text(row.stock_uom),
      precio_usd: round2(Math.max(0, num(row.standard_rate))),
      costo_usd: hasCost ? round2(Math.max(0, num(row.valuation_rate))) : null,
      stock_minimo: 0,
    };
    products.push(product);
    productBySku.set(sku, product);
  }

  /* Órdenes de venta */
  const orders: ErpOrder[] = [];
  for (const row of orderRows) {
    const docstatus = num(row.docstatus);
    const id = text(row.name);
    if (!id) continue;
    const customer = text(row.customer);
    const account = ensureAccount(customer);
    const lineas: ErpOrderLine[] = asArray<Record<string, unknown>>(row.items).map((item) => {
      const sku = text(item.item_code) || text(item.name) || `ERP-L-${id}`;
      const cantidad = Math.max(0, Math.round(num(item.qty)));
      const precio = num(item.rate);
      const total = item.amount !== undefined ? num(item.amount) : cantidad * precio;
      return {
        sku,
        producto: text(item.item_name) || productBySku.get(sku)?.nombre || text(item.description) || sku,
        cantidad,
        precio_unitario_usd: round2(precio),
        total_usd: round2(Math.max(0, total)),
      };
    }).filter((line) => line.cantidad > 0);
    if (!lineas.length) continue;
    orders.push({
      id: `ERP-SO-${id}`,
      numero: id,
      codigo_cliente: account.codigo,
      cliente_nombre: account.nombre,
      fecha: dayKey(row.transaction_date) || todayKey(),
      estado: erpnextOrderState(text(row.status), docstatus),
      vendedor_id: account.vendedor_id,
      vendedor_nombre: account.vendedor_nombre,
      lineas,
      total_usd: round2(Math.max(0, num(row.grand_total))),
      moneda: text(row.currency) || 'USD',
      tasa: null,
      notas: '',
    });
  }

  /* Cuentas por cobrar desde facturas de venta */
  const receivables: ErpReceivable[] = [];
  for (const row of invoiceRows) {
    if (num(row.docstatus) === 2 || row.is_return === true || num(row.is_return) === 1) continue;
    const customer = text(row.customer);
    if (!customer) continue;
    const account = ensureAccount(customer);
    const total = round2(Math.max(0, num(row.grand_total)));
    const paid = round2(Math.max(0, num(row.paid_amount)));
    const outstanding =
      row.outstanding_amount !== undefined && row.outstanding_amount !== null
        ? round2(Math.max(0, num(row.outstanding_amount)))
        : round2(Math.max(0, total - paid));
    if (outstanding <= 0) continue;
    const emision = dayKey(row.posting_date) || todayKey();
    const vencimiento = dayKey(row.due_date) || emision;
    receivables.push({
      id: `ERP-SI-${text(row.name)}`,
      codigo_cliente: account.codigo,
      cliente_nombre: account.nombre,
      numero_factura: text(row.name),
      fecha_emision: emision,
      fecha_vencimiento: vencimiento,
      monto_usd: total || round2(paid + outstanding),
      abonado_usd: paid,
      saldo_usd: outstanding,
      vendedor_id: account.vendedor_id,
      vendedor_nombre: account.vendedor_nombre,
    });
  }

  /* Cobros (Payment Entry) */
  const payments: ErpPayment[] = [];
  try {
    const paymentRows = await listResource(
      cfg,
      'Payment Entry',
      ['name', 'party', 'party_type', 'posting_date', 'paid_amount', 'received_amount', 'payment_type', 'mode_of_payment', 'reference_no', 'reference_name', 'docstatus'],
      150,
      {
        filters: [
          ['party_type', '=', 'Customer'],
          ['payment_type', '=', 'Receive'],
        ],
        orderBy: 'posting_date desc',
      },
    );
    for (const row of paymentRows) {
      if (num(row.docstatus) === 2) continue;
      if (text(row.party_type) && text(row.party_type) !== 'Customer') continue;
      if (text(row.payment_type) && text(row.payment_type) !== 'Receive') continue;
      const party = text(row.party);
      if (!party) continue;
      const account = ensureAccount(party);
      const amount = num(row.paid_amount) || num(row.received_amount);
      if (amount <= 0) continue;
      payments.push({
        id: `ERP-PE-${text(row.name)}`,
        codigo_cliente: account.codigo,
        cliente_nombre: account.nombre,
        fecha: dayKey(row.posting_date) || todayKey(),
        monto_usd: round2(amount),
        monto_ves: null,
        tasa: null,
        metodo: text(row.mode_of_payment) || 'ERPNext',
        factura_id: text(row.reference_name) || null,
        referencia: text(row.reference_no) || text(row.name),
      });
    }
  } catch (error) {
    warnings.push(`Pagos ERPNext: ${error instanceof Error ? error.message : 'no disponibles'}`);
  }

  /* Inventario desde Bin */
  const inventory: ErpInventoryLot[] = [];
  try {
    const binRows = await listResource(
      cfg,
      'Bin',
      ['name', 'item_code', 'warehouse', 'actual_qty', 'reserved_qty', 'valuation_rate'],
      100,
    );
    for (const row of binRows) {
      const sku = text(row.item_code);
      if (!sku) continue;
      const product = productBySku.get(sku);
      if (!product) continue;
      const warehouse = text(row.warehouse) || 'Almacén principal';
      const binName = text(row.name) || warehouse;
      const hasRate = row.valuation_rate !== undefined && row.valuation_rate !== null && row.valuation_rate !== '';
      inventory.push({
        sku,
        producto: product.nombre,
        lote: `ERP-${binName}`,
        cantidad: Math.max(0, Math.round(num(row.actual_qty))),
        reservado: Math.min(
          Math.max(0, Math.round(num(row.actual_qty))),
          Math.max(0, Math.round(num(row.reserved_qty))),
        ),
        fecha_vencimiento: null,
        almacen: warehouse,
        costo_unitario_usd: hasRate ? round2(Math.max(0, num(row.valuation_rate))) : product.costo_usd,
        stock_minimo: product.stock_minimo || null,
      });
    }
  } catch (error) {
    warnings.push(`Inventario ERPNext: ${error instanceof Error ? error.message : 'no disponible'}`);
  }

  assertSnapshotReady({ cuentas: accounts, productos: products, pedidos: orders } as ErpSnapshot);
  const snapshot = emptySnapshot(`erpnext:${cfg.host}`, `erpnext-${Date.now()}`);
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

export const erpnextConnector: Connector = {
  def,
  test: testErpNext,
  fetchSnapshot: fetchErpNextSnapshot,
};
