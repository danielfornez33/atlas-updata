import { matchEntityCode } from '../catalog.js';
import {
  addDays,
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
  id: 'magento',
  name: 'Magento 2 / Adobe Commerce',
  tagline: 'Magento 2 Open Source o Adobe Commerce (REST API)',
  description:
    'Conecta tu tienda Magento 2 con un token de integración. Sincroniza clientes, catálogo, pedidos, cobros, cartera e inventario multi-almacén.',
  fields: [
    {
      key: 'url',
      label: 'URL de la tienda Magento',
      type: 'url',
      required: true,
      placeholder: 'https://tienda.midrogueria.com',
      help: 'Dominio base de Magento. Si tu instalación usa una vista de tienda, puedes incluir /rest/default/V1.',
    },
    {
      key: 'token',
      label: 'Token de acceso (Bearer)',
      type: 'password',
      required: true,
      secret: true,
      placeholder: 'eyJ0eXAiOiJKV1Qi…',
      help: 'Token de integración con permisos de lectura. Créalo en Magento: Sistema → Integraciones → Token de acceso. Se cifra y nunca se muestra.',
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
      help: 'Se usa para calcular el vencimiento de las cuentas por cobrar.',
    },
  ],
  notes: [
    'Los pedidos en estado complete/closed se consideran cobrados; el resto con saldo genera cuentas por cobrar.',
    'El inventario se lee de MSI (inventory/source-items) si está disponible; si no, se usa stock_item de cada producto.',
    'Los importes se asumen en USD. La moneda de la tienda se conserva en el snapshot.',
  ],
};

interface MagentoConfig {
  restBase: string;
  host: string;
  token: string;
  dueDays: number;
}

function restBaseFrom(raw: string): string {
  const base = raw.replace(/\/+$/, '');
  if (/\/rest(\/[^/]+)?\/V1$/.test(base)) return base;
  if (/\/rest$/.test(base)) return `${base}/V1`;
  if (/\/rest\/[^/]+$/.test(base)) return `${base}/V1`;
  return `${base}/rest/V1`;
}

function readConfig(config: ConnectorConfig): MagentoConfig {
  const rawUrl = requireField(getPublic(config, 'url'), 'URL de la tienda Magento');
  const restBase = restBaseFrom(rawUrl);
  let host = rawUrl;
  try {
    host = new URL(rawUrl).host;
  } catch {
    // se conserva la cadena original
  }
  const dueDaysRaw = Number(getPublic(config, 'dueDays') || '30');
  return {
    restBase,
    host,
    token: requireSecret(config, 'token', 'Token de acceso'),
    dueDays: Number.isFinite(dueDaysRaw) && dueDaysRaw > 0 && dueDaysRaw <= 180 ? Math.round(dueDaysRaw) : 30,
  };
}

async function apiGet<T = unknown>(cfg: MagentoConfig, path: string): Promise<T> {
  const { data } = await fetchJson<T>(`${cfg.restBase}/${path}`, {
    headers: { Authorization: `Bearer ${cfg.token}` },
  });
  return data;
}

async function searchAll<T = Record<string, unknown>>(
  cfg: MagentoConfig,
  endpoint: string,
  maxPages: number,
  extra = '',
): Promise<T[]> {
  const pageSize = 100;
  const items: T[] = [];
  for (let page = 1; page <= maxPages; page += 1) {
    const raw = await apiGet<unknown>(
      cfg,
      `${endpoint}?searchCriteria[pageSize]=${pageSize}&searchCriteria[currentPage]=${page}${extra}`,
    );
    const body = record(raw);
    const batch = asArray<T>(Array.isArray(raw) ? raw : body.items);
    items.push(...batch);
    const total = Number(body.total_count);
    if (batch.length === 0) break;
    if (Number.isFinite(total) && total > 0) {
      if (items.length >= total || batch.length < pageSize) break;
    } else if (batch.length < pageSize) {
      break;
    }
  }
  return items;
}

function attrMap(row: Record<string, unknown>): Map<string, string> {
  const map = new Map<string, string>();
  for (const entry of asArray<Record<string, unknown>>(row.custom_attributes)) {
    const key = text(entry.attribute_code);
    if (!key) continue;
    map.set(key, text(entry.value));
  }
  return map;
}

function attrValue(map: Map<string, string>, keys: string[]): string {
  for (const key of keys) {
    const value = map.get(key);
    if (value !== undefined && value !== '') return value;
  }
  return '';
}

function regionName(address: Record<string, unknown>): string {
  const region = record(address.region);
  return text(region.region) || text(region.name) || text(address.region) || text(address.region_code);
}

function magentoOrderState(status: string): string {
  const map: Record<string, string> = {
    pending: 'pendiente',
    'pending_payment': 'pendiente de pago',
    processing: 'en proceso',
    complete: 'entregado',
    closed: 'cerrado',
    canceled: 'anulado',
    cancelled: 'anulado',
    holded: 'en espera',
    fraud: 'fraude',
    'payment_review': 'en revisión',
    paypal_canceled_reversal: 'anulado',
  };
  return map[status.toLowerCase()] ?? (status || 'pendiente');
}

function money(value: unknown): number {
  return round2(Math.max(0, num(value)));
}

export async function testMagento(config: ConnectorConfig): Promise<ConnectorTestResult> {
  const cfg = readConfig(config);
  const raw = await apiGet<unknown>(cfg, 'customers/search?searchCriteria[pageSize]=1&searchCriteria[currentPage]=1');
  const body = record(raw);
  const total = Number(body.total_count);
  return {
    ok: true,
    message: `Conexión Magento verificada${Number.isFinite(total) && total > 0 ? ` (${total} clientes)` : ''}.`,
    details: { store: cfg.host, customers: Number.isFinite(total) ? total : asArray(body.items).length },
  };
}

export async function fetchMagentoSnapshot(config: ConnectorConfig): Promise<ConnectorSnapshotResult> {
  const cfg = readConfig(config);
  const warnings: string[] = [];

  const [customerRows, productRows, orderRows] = await Promise.all([
    searchAll(cfg, 'customers/search', 50),
    searchAll(cfg, 'products', 35),
    searchAll(
      cfg,
      'orders',
      85,
      '&searchCriteria[sortOrders][0][field]=created_at&searchCriteria[sortOrders][0][direction]=DESC',
    ),
  ]);

  /* Productos */
  const products: ErpProduct[] = [];
  const productSkuById = new Map<number, string>();
  const productStockItem = new Map<string, Record<string, unknown>>();
  for (const row of productRows) {
    const id = Number(row.id);
    const sku = text(row.sku) || `MAG-P-${id}`;
    const attrs = attrMap(row);
    const costRaw = row.cost !== undefined && row.cost !== null && row.cost !== '' ? row.cost : attrValue(attrs, ['cost', 'costo_usd', 'costo']);
    const costNum = costRaw !== '' ? Number(costRaw) : NaN;
    const product: ErpProduct = {
      sku,
      nombre: text(row.name) || `Producto ${sku}`,
      categoria: attrValue(attrs, ['categoria', 'category_name', 'categoria_nombre']) || 'General',
      laboratorio: attrValue(attrs, ['laboratorio', 'marca', 'brand', 'manufacturer']),
      presentacion: attrValue(attrs, ['presentacion', 'presentation', 'empaque']),
      precio_usd: money(row.price),
      costo_usd: Number.isFinite(costNum) ? round2(Math.max(0, costNum)) : null,
      stock_minimo: Math.max(0, Math.round(Number(attrValue(attrs, ['stock_minimo', 'min_stock']) || '0'))),
    };
    products.push(product);
    if (Number.isFinite(id)) productSkuById.set(id, sku);
    const ext = record(row.extension_attributes);
    const stockItem = record(ext.stock_item);
    if (Object.keys(stockItem).length) productStockItem.set(sku, stockItem);
  }

  /* Clientes */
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

  for (const row of customerRows) {
    const id = Number(row.id);
    const attrs = attrMap(row);
    const addresses = asArray<Record<string, unknown>>(row.addresses);
    const address = addresses.find((item) => item.default_billing === true) ?? addresses[0] ?? {};
    const name =
      text(address.company) ||
      [text(row.firstname), text(row.lastname)].filter(Boolean).join(' ').trim() ||
      text(row.email) ||
      `Cliente Magento ${id}`;
    const estado = regionName(address);
    const ciudad = text(address.city);
    const rif = attrValue(attrs, ['rif', 'taxvat', 'vat']) || text(row.taxvat) || text(address.vat);
    const metaCode = attrValue(attrs, ['codigo_cliente', 'erp_code']);
    const account: ErpAccount = {
      codigo: metaCode || `MAG-${id}`,
      nombre: name,
      cod_entidad: attrValue(attrs, ['cod_entidad', 'cod_sicm']) || matchEntityCode(rif, name),
      rif: rif || null,
      estado,
      ciudad,
      zona: [estado, ciudad].filter(Boolean).join(' / '),
      telefono: text(address.telephone) || null,
      email: text(row.email) || null,
      vendedor_id: attrValue(attrs, ['vendedor_id']) || 'sin_asignar',
      vendedor_nombre: attrValue(attrs, ['vendedor', 'vendedor_nombre']) || 'Sin vendedor',
      credito_limite_usd: Math.max(0, Number(attrValue(attrs, ['credito_limite_usd', 'credit_limit']) || '0') || 0),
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
    const id = Number(row.entity_id ?? row.id);
    const numero = text(row.increment_id) || String(id);
    const customerId = Number(row.customer_id);
    const statusRaw = text(row.status) || 'pending';
    const status = statusRaw.toLowerCase();
    const billing = record(row.billing_address);
    const billingName =
      text(billing.company) ||
      [text(row.customer_firstname) || text(billing.firstname), text(row.customer_lastname) || text(billing.lastname)]
        .filter(Boolean)
        .join(' ')
        .trim() ||
      text(row.customer_email) ||
      text(billing.email) ||
      `Cliente Magento ${id}`;
    const email = text(row.customer_email) || text(billing.email);

    let account = Number.isFinite(customerId) && customerId > 0 ? accountById.get(customerId) : undefined;
    if (!account) {
      const key = customerId > 0 ? `id:${customerId}` : `guest:${(email || billingName).toLowerCase()}`;
      account = guestAccounts.get(key);
      if (!account) {
        const estado = regionName(billing);
        const ciudad = text(billing.city);
        const rif = text(billing.vat) || text(billing.rif);
        account = pushAccount({
          codigo: customerId > 0 ? `MAG-${customerId}` : `MAG-G-${guestAccounts.size + 1}`,
          nombre: billingName,
          cod_entidad: matchEntityCode(rif, billingName),
          rif: rif || null,
          estado,
          ciudad,
          zona: [estado, ciudad].filter(Boolean).join(' / '),
          telefono: text(billing.telephone) || null,
          email: email || null,
          vendedor_id: 'sin_asignar',
          vendedor_nombre: 'Sin vendedor',
          credito_limite_usd: 0,
          activo: true,
        });
        guestAccounts.set(key, account);
        if (customerId > 0) accountById.set(customerId, account);
      }
    }

    const fecha = dayKey(row.created_at) || todayKey();
    const lineas: ErpOrderLine[] = asArray<Record<string, unknown>>(row.items).map((item) => {
      const productId = Number(item.product_id);
      const sku =
        text(item.sku) ||
        (Number.isFinite(productId) ? productSkuById.get(productId) : '') ||
        `MAG-P-${Number.isFinite(productId) ? productId : item.item_id}`;
      const cantidad = Math.max(0, Math.round(num(item.qty_ordered ?? item.qty)));
      const total = Math.max(0, num(item.row_total));
      const precio = num(item.price) || (cantidad > 0 ? total / cantidad : 0);
      return {
        sku,
        producto: text(item.name) || products.find((product) => product.sku === sku)?.nombre || sku,
        cantidad,
        precio_unitario_usd: round2(precio),
        total_usd: round2(total || cantidad * precio),
      };
    }).filter((line) => line.cantidad > 0);
    if (!lineas.length) continue;

    const totalUsd = money(row.grand_total ?? row.base_grand_total);
    const fullyPaidStatus = status === 'complete' || status === 'closed';
    const declaredPaid = row.total_paid !== undefined ? num(row.total_paid) : row.total_invoiced !== undefined ? num(row.total_invoiced) : 0;
    const paidUsd = fullyPaidStatus ? totalUsd : money(Math.min(totalUsd, declaredPaid));
    const isCancelled = ['canceled', 'cancelled', 'fraud', 'paypal_canceled_reversal'].includes(status);
    const invoiceNumber = `MAG-${numero}`;

    orders.push({
      id: `MAG-${id}`,
      numero,
      codigo_cliente: account.codigo,
      cliente_nombre: account.nombre,
      fecha,
      estado: magentoOrderState(statusRaw),
      vendedor_id: account.vendedor_id,
      vendedor_nombre: account.vendedor_nombre,
      lineas,
      total_usd: totalUsd,
      moneda: text(row.order_currency_code) || 'USD',
      tasa: null,
      notas: text(row.customer_note),
    });

    if (isCancelled) continue;
    const payment = record(row.payment);
    if (paidUsd > 0) {
      payments.push({
        id: `MAG-PAY-${id}`,
        codigo_cliente: account.codigo,
        cliente_nombre: account.nombre,
        fecha: dayKey(row.updated_at) || fecha,
        monto_usd: paidUsd,
        monto_ves: null,
        tasa: null,
        metodo: text(payment.method) || text(payment.title) || 'Magento',
        factura_id: invoiceNumber,
        referencia: numero,
      });
    }
    const saldo = round2(Math.max(0, totalUsd - paidUsd));
    if (saldo > 0) {
      receivables.push({
        id: `MAG-CXC-${id}`,
        codigo_cliente: account.codigo,
        cliente_nombre: account.nombre,
        numero_factura: invoiceNumber,
        fecha_emision: fecha,
        fecha_vencimiento: addDays(fecha, cfg.dueDays),
        monto_usd: totalUsd,
        abonado_usd: paidUsd,
        saldo_usd: saldo,
        vendedor_id: account.vendedor_id,
        vendedor_nombre: account.vendedor_nombre,
      });
    }
  }

  /* Inventario: MSI source-items o stock_item del producto */
  const inventory: ErpInventoryLot[] = [];
  try {
    const sourceRows = await searchAll(cfg, 'inventory/source-items', 100);
    for (const row of sourceRows) {
      const sku = text(row.sku);
      if (!sku) continue;
      const cantidad = Math.max(0, Math.round(num(row.quantity)));
      if (cantidad <= 0) continue;
      const product = products.find((item) => item.sku === sku);
      const source = text(row.source_code) || 'default';
      inventory.push({
        sku,
        producto: product?.nombre ?? sku,
        lote: `MAG-${source}`,
        cantidad,
        reservado: 0,
        fecha_vencimiento: null,
        almacen: source,
        costo_unitario_usd: product?.costo_usd ?? null,
        stock_minimo: product?.stock_minimo ?? null,
      });
    }
  } catch (error) {
    warnings.push(`Inventario MSI no disponible: ${error instanceof Error ? error.message : 'error'}. Se usó stock_item del producto.`);
    for (const product of products) {
      const stock = productStockItem.get(product.sku);
      if (!stock) continue;
      const qty = num(stock.qty);
      if (qty <= 0) continue;
      inventory.push({
        sku: product.sku,
        producto: product.nombre,
        lote: `MAG-${product.sku}`,
        cantidad: Math.round(qty),
        reservado: 0,
        fecha_vencimiento: null,
        almacen: 'default',
        costo_unitario_usd: product.costo_usd,
        stock_minimo: product.stock_minimo,
      });
    }
  }
  if (!inventory.length) {
    for (const product of products) {
      const stock = productStockItem.get(product.sku);
      if (!stock) continue;
      const qty = num(stock.qty);
      if (qty <= 0) continue;
      inventory.push({
        sku: product.sku,
        producto: product.nombre,
        lote: `MAG-${product.sku}`,
        cantidad: Math.round(qty),
        reservado: 0,
        fecha_vencimiento: null,
        almacen: 'default',
        costo_unitario_usd: product.costo_usd,
        stock_minimo: product.stock_minimo,
      });
    }
  }

  assertSnapshotReady({ cuentas: accounts, productos: products, pedidos: orders } as ErpSnapshot);
  const snapshot = emptySnapshot(`magento:${cfg.host}`, `magento-${Date.now()}`);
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

export const magentoConnector: Connector = {
  def,
  test: testMagento,
  fetchSnapshot: fetchMagentoSnapshot,
};
