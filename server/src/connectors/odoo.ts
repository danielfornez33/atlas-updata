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
import { ConnectorError } from './types.js';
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
  id: 'odoo',
  name: 'Odoo',
  tagline: 'Odoo Community / Enterprise (XML-RPC y JSON-RPC)',
  description:
    'Conecta tu base Odoo mediante la API externa (JSON-RPC). Sincroniza clientes, productos, pedidos de venta, facturas, cobros e inventario.',
  fields: [
    {
      key: 'url',
      label: 'URL de la instancia Odoo',
      type: 'url',
      required: true,
      placeholder: 'https://miempresa.odoo.com',
      help: 'Sin barra final. Ej.: https://erp.midrogueria.com o https://miempresa.odoo.com',
    },
    {
      key: 'database',
      label: 'Base de datos',
      type: 'text',
      required: true,
      placeholder: 'mi_empresa_prod',
      help: 'Nombre de la base de datos de Odoo. En Odoo.sh o SaaS suele aparecer en la URL.',
    },
    {
      key: 'username',
      label: 'Usuario / correo',
      type: 'text',
      required: true,
      placeholder: 'integraciones@midrogueria.com',
      help: 'Usuario con acceso de lectura a contactos, ventas, facturación e inventario.',
    },
    {
      key: 'apiKey',
      label: 'API Key o contraseña',
      type: 'password',
      required: true,
      secret: true,
      placeholder: '••••••••••••',
      help: 'Genera una API Key en Odoo: Preferencias → Seguridad de la cuenta → Claves de API. Se cifra y nunca se muestra.',
    },
  ],
  notes: [
    'Requiere activar el acceso API externa (API Keys) en el usuario de Odoo.',
    'Los pedidos se leen de sale.order y sus líneas; las cuentas por cobrar de account.move (facturas de cliente contabilizadas).',
    'Los cobros se leen de account.payment (pagos recibidos de clientes) cuando el modelo está disponible.',
    'El inventario se agrupa por producto, lote y ubicación desde stock.quant.',
  ],
};

interface OdooConfig {
  url: string;
  database: string;
  username: string;
  apiKey: string;
}

function readConfig(config: ConnectorConfig): OdooConfig {
  const url = requireField(getPublic(config, 'url'), 'URL de la instancia Odoo').replace(/\/+$/, '');
  return {
    url,
    database: requireField(getPublic(config, 'database'), 'Base de datos'),
    username: requireField(getPublic(config, 'username'), 'Usuario / correo'),
    apiKey: requireSecret(config, 'apiKey', 'API Key o contraseña'),
  };
}

async function jsonRpc<T = unknown>(cfg: OdooConfig, service: string, method: string, args: unknown[]): Promise<T> {
  const { data } = await fetchJson<Record<string, unknown>>(`${cfg.url}/jsonrpc`, {
    method: 'POST',
    body: JSON.stringify({
      jsonrpc: '2.0',
      method: 'call',
      params: { service, method, args },
      id: Date.now(),
    }),
  });
  const body = record(data);
  if (body.error) {
    const err = record(body.error);
    const dataObj = record(err.data);
    const message = text(dataObj.message) || text(err.message) || 'Error de Odoo';
    throw new ConnectorError(`Odoo: ${message.slice(0, 240)}`);
  }
  return body.result as T;
}

async function authenticate(cfg: OdooConfig): Promise<number> {
  const uid = await jsonRpc<unknown>(cfg, 'common', 'authenticate', [cfg.database, cfg.username, cfg.apiKey]);
  if (typeof uid !== 'number' || !Number.isFinite(uid) || uid <= 0) {
    throw new ConnectorError('Odoo rechazó las credenciales (usuario, API key o base de datos incorrectos).');
  }
  return uid;
}

async function executeKw<T = unknown>(
  cfg: OdooConfig,
  uid: number,
  model: string,
  method: string,
  args: unknown[] = [],
  kwargs: Record<string, unknown> = {},
): Promise<T> {
  return jsonRpc<T>(cfg, 'object', 'execute_kw', [cfg.database, uid, cfg.apiKey, model, method, args, kwargs]);
}

async function searchRead<T = Record<string, unknown>>(
  cfg: OdooConfig,
  uid: number,
  model: string,
  domains: unknown[][],
  fieldSets: string[][],
  kwargs: Record<string, unknown> = {},
): Promise<T[]> {
  let lastError: unknown;
  for (const fields of fieldSets) {
    try {
      const result = await executeKw<unknown>(cfg, uid, model, 'search_read', [domains[0] ?? []], {
        fields,
        ...kwargs,
      });
      return asArray<T>(result);
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError instanceof Error ? lastError : new ConnectorError(`Odoo: no se pudo leer ${model}.`);
}

function relationName(value: unknown): string {
  if (Array.isArray(value) && value.length > 1) return text(value[1]);
  return typeof value === 'string' ? value : '';
}

function relationId(value: unknown): number | null {
  if (Array.isArray(value) && value.length > 0) {
    const id = Number(value[0]);
    return Number.isFinite(id) ? id : null;
  }
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  return null;
}

function odooOrderState(status: string): string {
  const map: Record<string, string> = {
    draft: 'borrador',
    sent: 'enviado',
    sale: 'facturado',
    done: 'entregado',
    cancel: 'anulado',
  };
  return map[status.toLowerCase()] ?? (status || 'pendiente');
}

export async function testOdoo(config: ConnectorConfig): Promise<ConnectorTestResult> {
  const cfg = readConfig(config);
  const uid = await authenticate(cfg);
  return {
    ok: true,
    message: `Conexión Odoo verificada (usuario autenticado, UID ${uid}).`,
    details: { database: cfg.database, username: cfg.username, uid },
  };
}

export async function fetchOdooSnapshot(config: ConnectorConfig): Promise<ConnectorSnapshotResult> {
  const cfg = readConfig(config);
  const uid = await authenticate(cfg);
  const warnings: string[] = [];

  const stateRows = await searchRead(cfg, uid, 'res.country.state', [[]], [['id', 'name']], { limit: 1000 }).catch(
    () => [] as Array<Record<string, unknown>>,
  );
  const stateNames = new Map<number, string>();
  for (const row of stateRows) {
    const id = Number(row.id);
    if (Number.isFinite(id) && text(row.name)) stateNames.set(id, text(row.name));
  }

  const [partnerRows, productRows, orderRows, invoiceRows, paymentRows, quantRows] = await Promise.all([
    searchRead(cfg, uid, 'res.partner', [[['active', '=', true]]], [
      ['id', 'name', 'ref', 'vat', 'street', 'city', 'state_id', 'phone', 'email', 'user_id', 'credit_limit', 'customer_rank', 'vendor_rank', 'is_company', 'active'],
      ['id', 'name', 'ref', 'vat', 'street', 'city', 'state_id', 'phone', 'email', 'user_id', 'is_company', 'active'],
    ], { limit: 5000, order: 'id asc' }),
    searchRead(cfg, uid, 'product.product', [[]], [
      ['id', 'name', 'default_code', 'list_price', 'standard_price', 'categ_id', 'barcode', 'qty_available'],
      ['id', 'name', 'default_code', 'list_price', 'standard_price', 'categ_id'],
    ], { limit: 3000, order: 'id asc' }),
    searchRead(cfg, uid, 'sale.order', [[]], [
      ['id', 'name', 'partner_id', 'date_order', 'state', 'amount_total', 'currency_id', 'user_id', 'order_line', 'note'],
      ['id', 'name', 'partner_id', 'date_order', 'state', 'amount_total', 'currency_id', 'order_line'],
    ], { limit: 8000, order: 'date_order desc' }),
    searchRead(cfg, uid, 'account.move', [[['move_type', 'in', ['out_invoice', 'out_refund']]]], [
      ['id', 'name', 'partner_id', 'invoice_date', 'invoice_date_due', 'amount_total', 'amount_residual', 'state', 'move_type', 'currency_id'],
      ['id', 'name', 'partner_id', 'invoice_date', 'invoice_date_due', 'amount_total', 'amount_residual', 'state'],
    ], { limit: 15000, order: 'invoice_date desc' }).catch((error) => {
      warnings.push(`Facturas Odoo: ${error instanceof Error ? error.message : 'no disponibles'}`);
      return [] as Array<Record<string, unknown>>;
    }),
    searchRead(cfg, uid, 'account.payment', [[['payment_type', '=', 'inbound']]], [
      ['id', 'name', 'partner_id', 'date', 'amount', 'currency_id', 'payment_type', 'partner_type', 'state', 'ref', 'memo'],
      ['id', 'name', 'partner_id', 'date', 'amount', 'payment_type', 'partner_type', 'state', 'ref'],
    ], { limit: 15000, order: 'date desc' }).catch((error) => {
      warnings.push(`Cobros Odoo: ${error instanceof Error ? error.message : 'no disponibles'}`);
      return [] as Array<Record<string, unknown>>;
    }),
    searchRead(cfg, uid, 'stock.quant', [[]], [
      ['id', 'product_id', 'location_id', 'lot_id', 'quantity', 'reserved_quantity'],
      ['id', 'product_id', 'location_id', 'quantity', 'reserved_quantity'],
    ], { limit: 10000 }).catch((error) => {
      warnings.push(`Inventario Odoo: ${error instanceof Error ? error.message : 'no disponible'}`);
      return [] as Array<Record<string, unknown>>;
    }),
  ]);

  /* Cuentas (res.partner) */
  const accounts: ErpAccount[] = [];
  const accountById = new Map<number, ErpAccount>();
  const usedCodes = new Set<string>();
  for (const row of partnerRows) {
    if (row.active === false) continue;
    const customerRank = num(row.customer_rank);
    const vendorRank = num(row.vendor_rank);
    if (customerRank === 0 && vendorRank > 0) continue;
    const id = Number(row.id);
    const estado = stateNames.get(relationId(row.state_id) ?? -1) ?? relationName(row.state_id);
    const ciudad = text(row.city);
    const nombre = text(row.name) || `Cliente Odoo ${id}`;
    const ref = text(row.ref);
    let codigo = ref || `ODOO-${id}`;
    if (usedCodes.has(codigo)) codigo = `${codigo}-${id}`;
    usedCodes.add(codigo);
    const sellerName = relationName(row.user_id);
    const account: ErpAccount = {
      codigo,
      nombre,
      cod_entidad: matchEntityCode(text(row.vat), nombre),
      rif: text(row.vat) || null,
      estado,
      ciudad,
      zona: [estado, ciudad].filter(Boolean).join(' / '),
      telefono: text(row.phone) || null,
      email: text(row.email) || null,
      vendedor_id: sellerName ? `odoo_user_${sellerName.toLowerCase().replace(/\s+/g, '_')}` : 'sin_asignar',
      vendedor_nombre: sellerName || 'Sin vendedor',
      credito_limite_usd: Math.max(0, num(row.credit_limit)),
      activo: row.active !== false,
    };
    accounts.push(account);
    accountById.set(id, account);
  }

  /* Productos */
  const products: ErpProduct[] = [];
  const productSkuById = new Map<number, string>();
  for (const row of productRows) {
    const id = Number(row.id);
    const sku = text(row.default_code) || `ODOO-P-${id}`;
    const product: ErpProduct = {
      sku,
      nombre: text(row.name) || `Producto ${sku}`,
      categoria: relationName(row.categ_id) || 'General',
      laboratorio: '',
      presentacion: '',
      precio_usd: Math.max(0, num(row.list_price)),
      costo_usd: row.standard_price !== undefined && row.standard_price !== null ? Math.max(0, num(row.standard_price)) : null,
      stock_minimo: 0,
    };
    products.push(product);
    productSkuById.set(id, sku);
  }

  /* Líneas de pedidos */
  const orderIds = orderRows.map((row) => Number(row.id)).filter((id) => Number.isFinite(id));
  const linesByOrder = new Map<number, Array<Record<string, unknown>>>();
  if (orderIds.length) {
    const lineRows = await searchRead(cfg, uid, 'sale.order.line', [[['order_id', 'in', orderIds]]], [
      ['id', 'order_id', 'product_id', 'name', 'product_uom_qty', 'price_unit', 'discount', 'price_subtotal'],
      ['id', 'order_id', 'name', 'product_uom_qty', 'price_unit'],
    ], { limit: 25000 }).catch((error) => {
      warnings.push(`Líneas de pedidos Odoo: ${error instanceof Error ? error.message : 'no disponibles'}`);
      return [] as Array<Record<string, unknown>>;
    });
    for (const line of lineRows) {
      const orderId = relationId(line.order_id) ?? Number(line.order_id);
      if (!Number.isFinite(orderId)) continue;
      const list = linesByOrder.get(orderId) ?? [];
      list.push(line);
      linesByOrder.set(orderId, list);
    }
  }

  const orders: ErpOrder[] = [];
  for (const row of orderRows) {
    const id = Number(row.id);
    const partnerId = relationId(row.partner_id);
    const account = partnerId !== null ? accountById.get(partnerId) : undefined;
    const rawLines = linesByOrder.get(id) ?? [];
    const lineas: ErpOrderLine[] = rawLines.map((line) => {
      const productId = relationId(line.product_id);
      const sku = (productId !== null ? productSkuById.get(productId) : '') || `ODOO-L-${Number(line.id)}`;
      const cantidad = Math.max(0, Math.round(num(line.product_uom_qty)));
      const precio = Math.max(0, num(line.price_unit));
      const discount = num(line.discount);
      const total = line.price_subtotal !== undefined ? num(line.price_subtotal) : round2(cantidad * precio * (1 - discount / 100));
      return {
        sku,
        producto: text(line.name) || products.find((p) => p.sku === sku)?.nombre || sku,
        cantidad,
        precio_unitario_usd: round2(precio),
        total_usd: round2(Math.max(0, total)),
      };
    }).filter((line) => line.cantidad > 0);
    if (!lineas.length) continue;
    const sellerName = relationName(row.user_id);
    const cuenta = account ?? {
      codigo: `ODOO-C-${partnerId ?? id}`,
      nombre: `Cliente Odoo ${partnerId ?? id}`,
    };
    if (!account) {
      // Pedido de un contacto que no vino en la lista de clientes: se crea una cuenta mínima.
      const synthetic: ErpAccount = {
        codigo: cuenta.codigo,
        nombre: cuenta.nombre,
        cod_entidad: null,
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
      if (!usedCodes.has(synthetic.codigo)) {
        usedCodes.add(synthetic.codigo);
        accounts.push(synthetic);
      }
    }
    orders.push({
      id: `ODOO-SO-${id}`,
      numero: text(row.name) || `SO${id}`,
      codigo_cliente: cuenta.codigo,
      cliente_nombre: cuenta.nombre,
      fecha: dayKey(row.date_order) || todayKey(),
      estado: odooOrderState(text(row.state)),
      vendedor_id: sellerName ? `odoo_user_${sellerName.toLowerCase().replace(/\s+/g, '_')}` : 'sin_asignar',
      vendedor_nombre: sellerName || 'Sin vendedor',
      lineas,
      total_usd: round2(row.amount_total !== undefined ? num(row.amount_total) : lineas.reduce((sum, line) => sum + line.total_usd, 0)),
      moneda: relationName(row.currency_id) || 'USD',
      tasa: null,
      notas: text(row.note),
    });
  }

  /* Cuentas por cobrar y cobros */
  const receivables: ErpReceivable[] = [];
  for (const row of invoiceRows) {
    if (text(row.state) !== 'posted') continue;
    const isRefund = text(row.move_type) === 'out_refund';
    const partnerId = relationId(row.partner_id);
    const account = partnerId !== null ? accountById.get(partnerId) : undefined;
    if (!account) continue;
    const total = Math.max(0, num(row.amount_total));
    const residual = Math.max(0, num(row.amount_residual));
    if (isRefund || residual <= 0) continue;
    const emision = dayKey(row.invoice_date) || todayKey();
    const vencimiento = dayKey(row.invoice_date_due) || emision;
    receivables.push({
      id: `ODOO-MOVE-${Number(row.id)}`,
      codigo_cliente: account.codigo,
      cliente_nombre: account.nombre,
      numero_factura: text(row.name) || String(row.id),
      fecha_emision: emision,
      fecha_vencimiento: vencimiento,
      monto_usd: round2(total),
      abonado_usd: round2(Math.max(0, total - residual)),
      saldo_usd: round2(residual),
      vendedor_id: account.vendedor_id,
      vendedor_nombre: account.vendedor_nombre,
    });
  }

  const payments: ErpPayment[] = [];
  for (const row of paymentRows) {
    if (row.state === 'canceled' || row.state === 'draft' || row.state === 'rejected') continue;
    const partnerId = relationId(row.partner_id);
    const account = partnerId !== null ? accountById.get(partnerId) : undefined;
    if (!account) continue;
    payments.push({
      id: `ODOO-PAY-${Number(row.id)}`,
      codigo_cliente: account.codigo,
      cliente_nombre: account.nombre,
      fecha: dayKey(row.date) || todayKey(),
      monto_usd: round2(Math.max(0, num(row.amount))),
      monto_ves: null,
      tasa: null,
      metodo: text(row.memo) || text(row.ref) || 'Odoo Payment',
      factura_id: null,
      referencia: text(row.name) || text(row.ref) || String(row.id),
    });
  }

  /* Inventario desde stock.quant */
  const inventory: ErpInventoryLot[] = [];
  for (const row of quantRows) {
    const productId = relationId(row.product_id);
    if (productId === null) continue;
    const sku = productSkuById.get(productId);
    if (!sku) continue;
    const cantidad = Math.max(0, Math.round(num(row.quantity)));
    if (cantidad <= 0) continue;
    const product = products.find((item) => item.sku === sku);
    const locationName = relationName(row.location_id) || 'Almacén principal';
    const lotName = relationName(row.lot_id) || `ODOO-${locationName}`;
    inventory.push({
      sku,
      producto: product?.nombre ?? sku,
      lote: lotName,
      cantidad,
      reservado: Math.min(cantidad, Math.max(0, Math.round(num(row.reserved_quantity)))),
      fecha_vencimiento: null,
      almacen: locationName,
      costo_unitario_usd: product?.costo_usd ?? null,
      stock_minimo: product?.stock_minimo ?? null,
    });
  }

  assertSnapshotReady({ cuentas: accounts, productos: products, pedidos: orders } as ErpSnapshot);
  let host = cfg.url;
  try {
    host = new URL(cfg.url).host;
  } catch {
    // se conserva el valor original
  }
  const snapshot = emptySnapshot(`odoo:${host}`, `odoo-${Date.now()}`);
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
      uid,
      cuentas: accounts.length,
      productos: products.length,
      pedidos: orders.length,
      cuentas_por_cobrar: receivables.length,
      cobros: payments.length,
      inventario: inventory.length,
    },
  };
}

export const odooConnector: Connector = {
  def,
  test: testOdoo,
  fetchSnapshot: fetchOdooSnapshot,
};
