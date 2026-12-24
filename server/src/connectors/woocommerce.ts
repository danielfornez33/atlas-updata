import { matchEntityCode } from '../catalog.js';
import {
  addDays,
  asArray,
  assertSnapshotReady,
  basicAuth,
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
  id: 'woocommerce',
  name: 'WooCommerce',
  tagline: 'Tienda WordPress + WooCommerce (REST API v3)',
  description:
    'Conecta tu tienda WooCommerce mediante la API REST v3 con llaves de consumidor. Sincroniza clientes, productos, pedidos, cuentas por cobrar y existencias.',
  fields: [
    {
      key: 'url',
      label: 'URL de la tienda',
      type: 'url',
      required: true,
      placeholder: 'https://tienda.midrogueria.com',
      help: 'URL base de WordPress, sin /wp-json ni barra final.',
    },
    {
      key: 'consumerKey',
      label: 'Consumer Key',
      type: 'password',
      required: true,
      secret: true,
      placeholder: 'ck_••••••••••••••••••••••••••••••••••••••••',
      help: 'WooCommerce → Ajustes → Avanzado → API REST. Permisos de lectura (Read). Se almacena cifrada.',
    },
    {
      key: 'consumerSecret',
      label: 'Consumer Secret',
      type: 'password',
      required: true,
      secret: true,
      placeholder: 'cs_••••••••••••••••••••••••••••••••••••••••',
      help: 'Secreto de la llave de API de WooCommerce. Se almacena cifrado y nunca se muestra.',
    },
    {
      key: 'dueDays',
      label: 'Plazo de crédito (días)',
      type: 'select',
      defaultValue: '30',
      options: [
        { value: '15', label: '15 días' },
        { value: '30', label: '30 días' },
        { value: '45', label: '45 días' },
        { value: '60', label: '60 días' },
      ],
      help: 'Se usa para calcular el vencimiento de las cuentas por cobrar de pedidos pendientes de pago.',
    },
  ],
  notes: [
    'Los pedidos en estado «processing» o «completed» (o con fecha de pago) se consideran cobrados; «pending» y «on-hold» generan cuentas por cobrar.',
    'WooCommerce no maneja lotes de inventario nativos: se crea un lote por producto con el stock disponible.',
    'Los importes se asumen en USD. Si tu tienda opera en otra moneda, configura los precios en USD o usa el snapshot normalizado.',
  ],
};

interface WooConfig {
  base: string;
  auth: string;
  dueDays: number;
}

function readConfig(config: ConnectorConfig): WooConfig {
  const rawUrl = requireField(getPublic(config, 'url'), 'URL de la tienda');
  const base = rawUrl.replace(/\/+$/, '');
  const consumerKey = requireSecret(config, 'consumerKey', 'Consumer Key');
  const consumerSecret = requireSecret(config, 'consumerSecret', 'Consumer Secret');
  const dueDaysRaw = Number(getPublic(config, 'dueDays') || '30');
  return {
    base,
    auth: basicAuth(consumerKey, consumerSecret),
    dueDays: Number.isFinite(dueDaysRaw) && dueDaysRaw > 0 && dueDaysRaw <= 180 ? Math.round(dueDaysRaw) : 30,
  };
}

async function apiGet<T = unknown>(
  cfg: WooConfig,
  path: string,
  query: Record<string, string | number> = {},
): Promise<{ data: T; headers: Headers }> {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) search.set(key, String(value));
  const url = `${cfg.base}/wp-json/wc/v3/${path}${search.size ? `?${search.toString()}` : ''}`;
  const result = await fetchJson<T>(url, { headers: { Authorization: cfg.auth } });
  return { data: result.data, headers: result.headers };
}

async function fetchAll<T = Record<string, unknown>>(
  cfg: WooConfig,
  path: string,
  maxPages: number,
  query: Record<string, string | number> = {},
): Promise<T[]> {
  const perPage = 100;
  const items: T[] = [];
  for (let page = 1; page <= maxPages; page += 1) {
    const { data, headers } = await apiGet<unknown>(cfg, path, { ...query, per_page: perPage, page });
    const batch = asArray<T>(data);
    items.push(...batch);
    const totalPages = Number(headers.get('x-wp-totalpages') ?? '');
    if (batch.length === 0) break;
    if (Number.isFinite(totalPages) && totalPages > 0) {
      if (page >= totalPages) break;
    } else if (batch.length < perPage) {
      break;
    }
  }
  return items;
}

function metaMap(row: Record<string, unknown>): Map<string, string> {
  const result = new Map<string, string>();
  for (const entry of asArray<Record<string, unknown>>(row.meta_data)) {
    const key = text(entry.key);
    if (!key) continue;
    const raw = entry.value;
    result.set(key, typeof raw === 'object' && raw !== null ? JSON.stringify(raw) : text(raw));
  }
  return result;
}

function metaValue(meta: Map<string, string>, keys: string[]): string {
  for (const key of keys) {
    const value = meta.get(key);
    if (value !== undefined && value !== '') return value;
  }
  return '';
}

function stateName(row: Record<string, unknown>, keys: string[]): string {
  for (const key of keys) {
    const value = row[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
    const obj = record(value);
    const nested = text(obj.name) || text(obj.label);
    if (nested) return nested;
  }
  return '';
}

function wooOrderState(status: string): string {
  const map: Record<string, string> = {
    pending: 'pendiente',
    processing: 'en proceso',
    'on-hold': 'en espera',
    completed: 'entregado',
    cancelled: 'anulado',
    refunded: 'reembolsado',
    failed: 'fallido',
    trash: 'anulado',
  };
  return map[status.toLowerCase()] ?? (status || 'pendiente');
}

export async function testWooCommerce(config: ConnectorConfig): Promise<ConnectorTestResult> {
  const cfg = readConfig(config);
  const { data, headers } = await apiGet<unknown>(cfg, 'customers', { per_page: 1 });
  const total = Number(headers.get('x-wp-total') ?? '0');
  return {
    ok: true,
    message: `Conexión WooCommerce verificada${Number.isFinite(total) && total > 0 ? ` (${total} clientes)` : ''}.`,
    details: { store: cfg.base.replace(/^https?:\/\//, ''), customers: asArray(data).length },
  };
}

export async function fetchWooCommerceSnapshot(config: ConnectorConfig): Promise<ConnectorSnapshotResult> {
  const cfg = readConfig(config);
  const warnings: string[] = [];

  const [customerRows, productRows, orderRows] = await Promise.all([
    fetchAll(cfg, 'customers', 50, { orderby: 'id', order: 'asc' }),
    fetchAll(cfg, 'products', 35, { orderby: 'id', order: 'asc' }),
    fetchAll(cfg, 'orders', 85, { status: 'any', orderby: 'id', order: 'asc' }),
  ]);

  /* Productos */
  const products: ErpProduct[] = [];
  const productSkuById = new Map<number, string>();
  const inventory: ErpInventoryLot[] = [];
  for (const row of productRows) {
    const id = Number(row.id);
    const sku = text(row.sku) || `WC-P-${id}`;
    const meta = metaMap(row);
    const categories = asArray<Record<string, unknown>>(row.categories);
    const priceRaw = row.price !== undefined && row.price !== '' ? row.price : row.regular_price;
    const price = Math.max(0, num(priceRaw !== undefined && priceRaw !== '' ? priceRaw : row.sale_price));
    const costRaw = metaValue(meta, ['_cost', 'costo_usd', 'costo', '_wc_cog_cost']);
    const cost = costRaw !== '' && Number.isFinite(Number(costRaw)) ? Math.max(0, Number(costRaw)) : null;
    const minStock = Number(metaValue(meta, ['stock_minimo', '_stock_minimo']) || '0');
    const product: ErpProduct = {
      sku,
      nombre: text(row.name) || `Producto ${sku}`,
      categoria: text(categories[0]?.name) || 'General',
      laboratorio: metaValue(meta, ['laboratorio', 'lab', 'marca', '_laboratorio']),
      presentacion: metaValue(meta, ['presentacion', 'presentation', '_presentacion']),
      precio_usd: round2(price),
      costo_usd: cost !== null ? round2(cost) : null,
      stock_minimo: Number.isFinite(minStock) && minStock > 0 ? Math.round(minStock) : 0,
    };
    products.push(product);
    productSkuById.set(id, sku);
    const stockRaw = row.stock_quantity;
    if (stockRaw !== null && stockRaw !== undefined && stockRaw !== '' && Number.isFinite(Number(stockRaw)) && row.manage_stock !== false) {
      const cantidad = Math.max(0, Math.round(Number(stockRaw)));
      inventory.push({
        sku,
        producto: product.nombre,
        lote: `WC-L-${id}`,
        cantidad,
        reservado: 0,
        fecha_vencimiento: null,
        almacen: 'WooCommerce',
        costo_unitario_usd: product.costo_usd,
        stock_minimo: product.stock_minimo,
      });
    }
  }

  /* Clientes */
  const accounts: ErpAccount[] = [];
  const accountById = new Map<number, ErpAccount>();
  const usedCodes = new Set<string>();
  const usedEmails = new Map<string, ErpAccount>();
  const pushAccount = (account: ErpAccount) => {
    let code = account.codigo;
    let guard = 0;
    while (usedCodes.has(code) && guard < 100) {
      guard += 1;
      code = `${account.codigo}-${guard}`;
    }
    account.codigo = code;
    usedCodes.add(code);
    accounts.push(account);
    if (account.email) usedEmails.set(account.email.toLowerCase(), account);
  };

  for (const row of customerRows) {
    const id = Number(row.id);
    const meta = metaMap(row);
    const billing = record(row.billing);
    const name =
      text(billing.company) ||
      [text(row.first_name), text(row.last_name)].filter(Boolean).join(' ').trim() ||
      text(row.username) ||
      text(row.email) ||
      `Cliente WooCommerce ${id}`;
    const estado = stateName(billing, ['state', 'estado']) || stateName(row, ['state']);
    const ciudad = text(billing.city) || text(row.city);
    const metaCode = metaValue(meta, ['codigo_cliente', 'erp_code', '_codigo_cliente']);
    const account: ErpAccount = {
      codigo: metaCode || `WC-C-${id}`,
      nombre: name,
      cod_entidad: metaValue(meta, ['cod_entidad', '_cod_entidad', 'cod_sicm']) || matchEntityCode(metaValue(meta, ['rif', 'billing_rif', '_billing_rif']), name),
      rif: metaValue(meta, ['rif', 'billing_rif', '_billing_rif', 'vat']) || null,
      estado,
      ciudad,
      zona: [estado, ciudad].filter(Boolean).join(' / '),
      telefono: text(billing.phone) || metaValue(meta, ['telefono', 'phone']) || null,
      email: text(row.email) || text(billing.email) || null,
      vendedor_id: metaValue(meta, ['vendedor_id', '_vendedor_id']) || 'sin_asignar',
      vendedor_nombre: metaValue(meta, ['vendedor', 'vendedor_nombre', '_vendedor']) || 'Sin vendedor',
      credito_limite_usd: Math.max(0, num(metaValue(meta, ['credito_limite_usd', 'credit_limit']))),
      activo: true,
    };
    pushAccount(account);
    if (Number.isFinite(id)) accountById.set(id, account);
  }

  /* Pedidos */
  const orders: ErpOrder[] = [];
  const receivables: ErpReceivable[] = [];
  const payments: ErpPayment[] = [];
  const guestAccounts = new Map<string, ErpAccount>();

  for (const row of orderRows) {
    const id = Number(row.id);
    const billing = record(row.billing);
    const customerId = Number(row.customer_id);
    const meta = metaMap(row);
    const billingName =
      text(billing.company) ||
      [text(billing.first_name), text(billing.last_name)].filter(Boolean).join(' ').trim() ||
      text(billing.email) ||
      `Cliente ${text(row.number) || id}`;
    const rawStatus = text(row.status) || 'pending';
    const status = rawStatus.toLowerCase();

    let account = Number.isFinite(customerId) && customerId > 0 ? accountById.get(customerId) : undefined;
    if (!account) {
      const email = text(billing.email) || text(row.customer_note);
      const key = customerId > 0 ? `id:${customerId}` : `guest:${(text(billing.email) || billingName).toLowerCase()}`;
      account = guestAccounts.get(key);
      if (!account) {
        const estado = stateName(billing, ['state', 'estado']);
        const ciudad = text(billing.city);
        account = {
          codigo: customerId > 0 ? `WC-C-${customerId}` : `WC-G-${guestAccounts.size + 1}`,
          nombre: billingName,
          cod_entidad: matchEntityCode(metaValue(meta, ['rif', '_billing_rif']), billingName),
          rif: metaValue(meta, ['rif', '_billing_rif']) || null,
          estado,
          ciudad,
          zona: [estado, ciudad].filter(Boolean).join(' / '),
          telefono: text(billing.phone) || null,
          email: text(billing.email) || null,
          vendedor_id: 'sin_asignar',
          vendedor_nombre: 'Sin vendedor',
          credito_limite_usd: 0,
          activo: true,
        };
        pushAccount(account);
        guestAccounts.set(key, account);
        if (customerId > 0) accountById.set(customerId, account);
        void email;
      }
    }

    const numero = text(row.number) || String(id);
    const fecha = dayKey(row.date_created) || todayKey();
    const lineas: ErpOrderLine[] = asArray<Record<string, unknown>>(row.line_items).map((line) => {
      const productId = Number(line.product_id);
      const sku = text(line.sku) || (Number.isFinite(productId) ? productSkuById.get(productId) : '') || `WC-P-${Number.isFinite(productId) ? productId : line.id}`;
      const cantidad = Math.max(0, Math.round(num(line.quantity)));
      const total = Math.max(0, num(line.total));
      const precio = num(line.price) || (cantidad > 0 ? total / cantidad : 0);
      return {
        sku,
        producto: text(line.name) || products.find((product) => product.sku === sku)?.nombre || sku,
        cantidad,
        precio_unitario_usd: round2(precio),
        total_usd: round2(total || cantidad * precio),
      };
    }).filter((line) => line.cantidad > 0);
    if (!lineas.length) continue;

    const totalUsd = round2(Math.max(0, num(row.total)));
    const completedPaid = status === 'processing' || status === 'completed';
    const paidAt = text(row.date_paid);
    const isPaid = completedPaid || Boolean(paidAt);
    const invoiceNumber = `WC-${numero}`;
    orders.push({
      id: `WC-${id}`,
      numero,
      codigo_cliente: account.codigo,
      cliente_nombre: account.nombre,
      fecha,
      estado: wooOrderState(rawStatus),
      vendedor_id: account.vendedor_id,
      vendedor_nombre: account.vendedor_nombre,
      lineas,
      total_usd: totalUsd,
      moneda: text(row.currency) || 'USD',
      tasa: null,
      notas: text(row.customer_note),
    });

    if (isPaid && status !== 'cancelled' && status !== 'refunded' && status !== 'failed') {
      payments.push({
        id: `WC-PAY-${id}`,
        codigo_cliente: account.codigo,
        cliente_nombre: account.nombre,
        fecha: dayKey(paidAt) || fecha,
        monto_usd: totalUsd,
        monto_ves: null,
        tasa: null,
        metodo: text(row.payment_method_title) || text(row.payment_method) || 'WooCommerce',
        factura_id: invoiceNumber,
        referencia: text(row.transaction_id) || numero,
      });
    } else if (status === 'pending' || status === 'on-hold' || status === 'processing') {
      receivables.push({
        id: `WC-CXC-${id}`,
        codigo_cliente: account.codigo,
        cliente_nombre: account.nombre,
        numero_factura: invoiceNumber,
        fecha_emision: fecha,
        fecha_vencimiento: addDays(fecha, cfg.dueDays),
        monto_usd: totalUsd,
        abonado_usd: 0,
        saldo_usd: totalUsd,
        vendedor_id: account.vendedor_id,
        vendedor_nombre: account.vendedor_nombre,
      });
    }
  }

  assertSnapshotReady({ cuentas: accounts, productos: products, pedidos: orders } as ErpSnapshot);
  const snapshot = emptySnapshot(`woocommerce:${cfg.base.replace(/^https?:\/\//, '').split('/')[0]}`, `wc-${Date.now()}`);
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

export const woocommerceConnector: Connector = {
  def,
  test: testWooCommerce,
  fetchSnapshot: fetchWooCommerceSnapshot,
};
