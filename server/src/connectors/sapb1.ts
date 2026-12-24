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
  id: 'sapb1',
  name: 'SAP Business One',
  tagline: 'SAP Business One Service Layer (OData / REST)',
  description:
    'Conecta tu SAP Business One mediante el Service Layer. Inicia sesión con compañía y usuario, y sincroniza socios de negocio, artículos, pedidos de venta, facturas, cobros e inventario.',
  fields: [
    {
      key: 'url',
      label: 'URL del Service Layer',
      type: 'url',
      required: true,
      placeholder: 'https://sap.midrogueria.com:50000/b1s/v1',
      help: 'Si omites /b1s/v1 al final, se agrega automáticamente.',
    },
    {
      key: 'companyDb',
      label: 'Base de datos de la compañía',
      type: 'text',
      required: true,
      placeholder: 'SBO_MIDROGUERIA',
      help: 'CompanyDB de SAP Business One. Distingue mayúsculas y minúsculas.',
    },
    {
      key: 'username',
      label: 'Usuario del Service Layer',
      type: 'text',
      required: true,
      placeholder: 'integraciones',
      help: 'Usuario de SAP Business One con permisos de lectura sobre socios de negocio, artículos, ventas, facturación e inventario.',
    },
    {
      key: 'password',
      label: 'Contraseña del usuario',
      type: 'password',
      required: true,
      secret: true,
      placeholder: '••••••••••••',
      help: 'Se usa solo en el servidor para abrir la sesión del Service Layer y se almacena cifrada.',
    },
  ],
  notes: [
    'Autenticación por sesión del Service Layer (POST /Login); la cookie B1SESSION nunca se envía al navegador.',
    'Lee socios de negocio de tipo cliente (CardType C), artículos, pedidos de venta, facturas y cobros (IncomingPayments).',
    'Las cuentas por cobrar se calculan con DocTotal y PaidToDate de las facturas abiertas no canceladas.',
    'El inventario se arma con ItemWarehouseInfoCollection por almacén; si no viene detalle, usa QuantityOnStock.',
    'Los importes se asumen en USD.',
  ],
};

interface SapB1Config {
  base: string;
  host: string;
  companyDb: string;
  username: string;
  password: string;
}

interface SapB1Session {
  cookie: string;
  sessionId: string;
}

function normalizeServiceUrl(raw: string): { base: string; host: string } {
  let base = raw.trim().replace(/\/+$/, '');
  let host = base;
  try {
    host = new URL(base).host;
  } catch {
    // se conserva la cadena original
  }
  if (/\/b1s\/v\d+$/i.test(base)) return { base, host };
  if (/\/b1s$/i.test(base)) base = `${base}/v1`;
  else base = `${base}/b1s/v1`;
  return { base, host };
}

function readConfig(config: ConnectorConfig): SapB1Config {
  const rawUrl = requireField(getPublic(config, 'url'), 'URL del Service Layer');
  const { base, host } = normalizeServiceUrl(rawUrl);
  return {
    base,
    host,
    companyDb: requireField(getPublic(config, 'companyDb'), 'Base de datos de la compañía'),
    username: requireField(getPublic(config, 'username'), 'Usuario del Service Layer'),
    password: requireSecret(config, 'password', 'Contraseña del usuario'),
  };
}

function extractCookieHeader(headers: Headers): string {
  const anyHeaders = headers as Headers & { getSetCookie?: () => string[] };
  const list = typeof anyHeaders.getSetCookie === 'function' ? anyHeaders.getSetCookie() : [];
  const rawList = list.length ? list : [headers.get('set-cookie') ?? ''].filter(Boolean);
  const cookies = new Map<string, string>();
  for (const raw of rawList) {
    for (const part of raw.split(/,(?=\s*[A-Za-z0-9_-]+=)/)) {
      const match = /^\s*([^=;\s]+)=([^;,\s]*)/.exec(part);
      if (match) cookies.set(match[1], match[2]);
    }
  }
  return [...cookies.entries()].map(([key, value]) => `${key}=${value}`).join('; ');
}

async function login(cfg: SapB1Config): Promise<SapB1Session> {
  const { data, headers } = await fetchJson<unknown>(`${cfg.base}/Login`, {
    method: 'POST',
    body: JSON.stringify({ CompanyDB: cfg.companyDb, UserName: cfg.username, Password: cfg.password }),
  });
  const body = record(data);
  const sessionId = text(body.SessionId);
  const cookieHeader = extractCookieHeader(headers);
  const cookie = cookieHeader || (sessionId ? `B1SESSION=${sessionId}` : '');
  if (!cookie && !sessionId) {
    throw new ConnectorError('SAP Business One no devolvió una sesión válida (revisa compañía, usuario y contraseña).');
  }
  return { cookie: cookie || `B1SESSION=${sessionId}`, sessionId };
}

async function logout(cfg: SapB1Config, session: SapB1Session): Promise<void> {
  try {
    await fetchJson(`${cfg.base}/Logout`, {
      method: 'POST',
      headers: { Cookie: session.cookie },
    });
  } catch {
    // el cierre de sesión es best-effort
  }
}

async function apiGetAbsolute<T = unknown>(cfg: SapB1Config, session: SapB1Session, url: string): Promise<T> {
  const { data } = await fetchJson<T>(url, {
    headers: { Cookie: session.cookie, Prefer: 'odata.maxpagesize=100' },
  });
  return data;
}

function resolveUrl(cfg: SapB1Config, raw: string): string {
  if (/^https?:\/\//i.test(raw)) return raw;
  try {
    return new URL(raw, `${cfg.base}/`).toString();
  } catch {
    return `${cfg.base}/${raw.replace(/^\/+/, '')}`;
  }
}

function collection(value: unknown): Array<Record<string, unknown>> {
  if (Array.isArray(value)) return value.map((item) => record(item));
  const obj = record(value);
  if (Array.isArray(obj.results)) return (obj.results as unknown[]).map((item) => record(item));
  return [];
}

async function odataList(
  cfg: SapB1Config,
  session: SapB1Session,
  resource: string,
  maxPages: number,
): Promise<Array<Record<string, unknown>>> {
  const pageSize = 100;
  const rows: Array<Record<string, unknown>> = [];
  let url = `${resource}${resource.includes('?') ? '&' : '?'}$top=${pageSize}&$skip=0`;
  for (let page = 0; page < maxPages; page += 1) {
    const data = await apiGetAbsolute<unknown>(cfg, session, resolveUrl(cfg, url));
    const body = record(data);
    const batch = asArray<Record<string, unknown>>(body.value);
    rows.push(...batch.map((item) => record(item)));
    const next = text(body['@odata.nextLink']);
    if (next) {
      url = next;
      continue;
    }
    if (batch.length < pageSize) break;
    url = `${resource}${resource.includes('?') ? '&' : '?'}$top=${pageSize}&$skip=${(page + 1) * pageSize}`;
  }
  return rows;
}

function sellerInfo(codeValue: unknown): { id: string; nombre: string } {
  const code = text(codeValue);
  const numeric = Number(code);
  if (code && Number.isFinite(numeric) && numeric > 0) {
    return { id: `sapb1_sp_${numeric}`, nombre: `Vendedor SAP #${numeric}` };
  }
  if (code && code !== '-1') {
    return { id: `sapb1_sp_${code.toLowerCase().replace(/\s+/g, '_')}`, nombre: code };
  }
  return { id: 'sin_asignar', nombre: 'Sin vendedor' };
}

function isCancelled(row: Record<string, unknown>): boolean {
  const value = row.Cancelled;
  return value === true || value === 'tYES' || value === 'YES' || value === 1 || value === '1';
}

function itemPrice(row: Record<string, unknown>): number {
  for (const price of collection(row.ItemPrices)) {
    const amount = num(price.Price);
    if (amount > 0) return round2(amount);
  }
  const direct = num(row.Price);
  return round2(Math.max(0, direct));
}

function b1OrderState(row: Record<string, unknown>): string {
  if (isCancelled(row)) return 'anulado';
  const docStatus = text(row.DocStatus).toUpperCase();
  if (docStatus === 'C') return 'cerrado';
  if (docStatus === 'O') return 'pendiente';
  return docStatus ? docStatus.toLowerCase() : 'pendiente';
}

export async function testSapB1(config: ConnectorConfig): Promise<ConnectorTestResult> {
  const cfg = readConfig(config);
  const session = await login(cfg);
  try {
    const data = await apiGetAbsolute<unknown>(cfg, session, resolveUrl(cfg, 'BusinessPartners?$top=1&$skip=0'));
    const rows = asArray<Record<string, unknown>>(record(data).value);
    return {
      ok: true,
      message: `Conexión SAP Business One verificada (${cfg.companyDb}).`,
      details: { companyDb: cfg.companyDb, host: cfg.host, businessPartnersSample: rows.length },
    };
  } finally {
    await logout(cfg, session);
  }
}

export async function fetchSapB1Snapshot(config: ConnectorConfig): Promise<ConnectorSnapshotResult> {
  const cfg = readConfig(config);
  const warnings: string[] = [];
  const session = await login(cfg);
  try {
    const [partnerRows, itemRows, orderRows, invoiceRows, paymentResult] = await Promise.all([
      odataList(cfg, session, 'BusinessPartners', 50),
      odataList(cfg, session, 'Items', 35),
      odataList(cfg, session, 'Orders', 85),
      odataList(cfg, session, 'Invoices', 150),
      odataList(cfg, session, 'IncomingPayments', 150).then(
        (rows) => ({ rows, ok: true as const }),
        (error) => ({
          rows: [] as Array<Record<string, unknown>>,
          ok: false as const,
          error: error instanceof Error ? error.message : 'no disponible',
        }),
      ),
    ]);

    if (!paymentResult.ok) {
      warnings.push(`Cobros SAP B1 (IncomingPayments): ${paymentResult.error}. Se derivaron de las facturas con PaidToDate.`);
    }

    /* Socios de negocio (clientes) */
    const accounts: ErpAccount[] = [];
    const accountByCode = new Map<string, ErpAccount>();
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
    for (const row of partnerRows) {
      const cardType = text(row.CardType).toUpperCase();
      if (cardType === 'S') continue;
      const cardCode = text(row.CardCode);
      if (!cardCode) continue;
      const nombre = text(row.CardName) || cardCode;
      const estado = text(row.State) || text(row.StateCode);
      const ciudad = text(row.City);
      const rif = text(row.FederalTaxID) || text(row.VatID) || text(row.LicTradNum);
      const seller = sellerInfo(row.SalesPersonCode);
      const account: ErpAccount = {
        codigo: cardCode,
        nombre,
        cod_entidad: matchEntityCode(rif, nombre),
        rif: rif || null,
        estado,
        ciudad,
        zona: [estado, ciudad].filter(Boolean).join(' / '),
        telefono: text(row.Phone1) || text(row.Phone2) || text(row.Cellular) || null,
        email: text(row.EmailAddress) || text(row.Email) || null,
        vendedor_id: seller.id,
        vendedor_nombre: seller.nombre,
        credito_limite_usd: Math.max(0, num(row.CreditLimit)),
        activo: true,
      };
      pushAccount(account);
      accountByCode.set(cardCode, account);
    }

    const ensureAccount = (rawCode: unknown, rawName?: unknown): ErpAccount => {
      const code = text(rawCode);
      const existing = code ? accountByCode.get(code) : undefined;
      if (existing) return existing;
      const fallbackCode = code || `SAPB1-C-${accounts.length + 1}`;
      const nombre = text(rawName) || fallbackCode;
      const account = pushAccount({
        codigo: fallbackCode,
        nombre,
        cod_entidad: matchEntityCode(null, nombre),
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
      });
      accountByCode.set(fallbackCode, account);
      return account;
    };

    /* Artículos e inventario */
    const products: ErpProduct[] = [];
    const productBySku = new Map<string, ErpProduct>();
    const inventory: ErpInventoryLot[] = [];
    for (const row of itemRows) {
      const sku = text(row.ItemCode);
      if (!sku) continue;
      const groupCode = text(row.ItemsGroupCode);
      const product: ErpProduct = {
        sku,
        nombre: text(row.ItemName) || sku,
        categoria: groupCode ? `Grupo ${groupCode}` : text(row.ItemGroup) || 'General',
        laboratorio: text(row.U_Laboratorio) || text(row.Manufacturer) || '',
        presentacion: text(row.SalesUnit) || text(row.InventoryUOM) || text(row.UoMGroupEntry) || '',
        precio_usd: itemPrice(row),
        costo_usd: row.AvgStdPrice !== undefined && row.AvgStdPrice !== null && row.AvgStdPrice !== '' ? round2(Math.max(0, num(row.AvgStdPrice))) : null,
        stock_minimo: Math.max(0, Math.round(num(row.MinimumInventory ?? row.MinInventory ?? row.MinimalStock))),
      };
      products.push(product);
      productBySku.set(sku, product);

      const warehouses = collection(row.ItemWarehouseInfoCollection);
      if (warehouses.length) {
        for (const wh of warehouses) {
          const warehouse = text(wh.WarehouseCode) || 'Principal';
          inventory.push({
            sku,
            producto: product.nombre,
            lote: `SAPB1-${warehouse}`,
            cantidad: Math.max(0, Math.round(num(wh.InStock))),
            reservado: Math.max(0, Math.round(num(wh.Committed))),
            fecha_vencimiento: null,
            almacen: warehouse,
            costo_unitario_usd: product.costo_usd,
            stock_minimo: wh.MinimalStock !== undefined && wh.MinimalStock !== null ? Math.round(num(wh.MinimalStock)) : product.stock_minimo || null,
          });
        }
      } else if (row.QuantityOnStock !== undefined && row.QuantityOnStock !== null && row.QuantityOnStock !== '') {
        inventory.push({
          sku,
          producto: product.nombre,
          lote: 'SAPB1-PRINCIPAL',
          cantidad: Math.max(0, Math.round(num(row.QuantityOnStock))),
          reservado: 0,
          fecha_vencimiento: null,
          almacen: 'Principal',
          costo_unitario_usd: product.costo_usd,
          stock_minimo: product.stock_minimo || null,
        });
      }
    }

    /* Pedidos de venta */
    const orders: ErpOrder[] = [];
    for (const row of orderRows) {
      const docEntry = text(row.DocEntry);
      const docNum = text(row.DocNum) || docEntry;
      const account = ensureAccount(row.CardCode, row.CardName);
      const rawLines = collection(row.DocumentLines);
      const lineas: ErpOrderLine[] = rawLines
        .map((line) => {
          const productId = text(line.ItemCode) || text(line.ProductCode);
          const sku = productId || `SAPB1-L-${text(line.LineNum) || '?'}`;
          const cantidad = Math.max(0, Math.round(num(line.Quantity)));
          const precio = num(line.UnitPrice);
          const total = line.LineTotal !== undefined && line.LineTotal !== null ? num(line.LineTotal) : cantidad * precio;
          return {
            sku,
            producto: text(line.ItemDescription) || productBySku.get(sku)?.nombre || sku,
            cantidad,
            precio_unitario_usd: round2(precio),
            total_usd: round2(Math.max(0, total)),
          };
        })
        .filter((line) => line.cantidad > 0);
      if (!lineas.length) continue;
      const seller = sellerInfo(row.SalesPersonCode ?? account.vendedor_id.replace(/^sapb1_sp_/, ''));
      const total = row.DocTotal !== undefined && row.DocTotal !== null ? num(row.DocTotal) : lineas.reduce((sum, line) => sum + line.total_usd, 0);
      orders.push({
        id: `SAPB1-ORDER-${docEntry || docNum}`,
        numero: docNum,
        codigo_cliente: account.codigo,
        cliente_nombre: text(row.CardName) || account.nombre,
        fecha: dayKey(row.DocDate) || todayKey(),
        estado: b1OrderState(row),
        vendedor_id: account.vendedor_id !== 'sin_asignar' ? account.vendedor_id : seller.id,
        vendedor_nombre: account.vendedor_nombre !== 'Sin vendedor' ? account.vendedor_nombre : seller.nombre,
        lineas,
        total_usd: round2(Math.max(0, total)),
        moneda: text(row.DocCurrency) || 'USD',
        tasa: null,
        notas: text(row.Comments) || text(row.Remarks),
      });
    }

    /* Facturas: CxC y cobros derivados si no hay IncomingPayments */
    const receivables: ErpReceivable[] = [];
    const payments: ErpPayment[] = [];
    for (const row of invoiceRows) {
      if (isCancelled(row)) continue;
      const account = ensureAccount(row.CardCode, row.CardName);
      const total = round2(Math.max(0, num(row.DocTotal)));
      const paid = round2(Math.max(0, Math.min(total, num(row.PaidToDate))));
      const saldo = round2(Math.max(0, total - paid));
      const numero = text(row.DocNum) || text(row.DocEntry);
      const emision = dayKey(row.DocDate) || todayKey();
      const vencimiento = dayKey(row.DocDueDate) || emision;
      if (saldo > 0) {
        receivables.push({
          id: `SAPB1-INV-${text(row.DocEntry) || numero}`,
          codigo_cliente: account.codigo,
          cliente_nombre: text(row.CardName) || account.nombre,
          numero_factura: numero,
          fecha_emision: emision,
          fecha_vencimiento: vencimiento,
          monto_usd: total,
          abonado_usd: paid,
          saldo_usd: saldo,
          vendedor_id: account.vendedor_id,
          vendedor_nombre: account.vendedor_nombre,
        });
      }
      if (!paymentResult.ok && paid > 0) {
        payments.push({
          id: `SAPB1-INVPAY-${text(row.DocEntry) || numero}`,
          codigo_cliente: account.codigo,
          cliente_nombre: text(row.CardName) || account.nombre,
          fecha: vencimiento || emision,
          monto_usd: paid,
          monto_ves: null,
          tasa: null,
          metodo: 'SAP Business One',
          factura_id: numero,
          referencia: numero,
        });
      }
    }
    if (paymentResult.ok) {
      for (const row of paymentResult.rows) {
        const account = ensureAccount(row.CardCode, row.CardName);
        const transfer = num(row.TransferSum);
        const cash = num(row.CashSum);
        const total = num(row.DocTotal) || transfer + cash;
        if (total <= 0) continue;
        const invoiceRef = collection(row.PaymentInvoices)[0];
        const facturaId = text(invoiceRef?.InvoiceNumber ?? invoiceRef?.DocNum ?? invoiceRef?.DocEntry) || null;
        payments.push({
          id: `SAPB1-PAY-${text(row.DocEntry) || text(row.DocNum)}`,
          codigo_cliente: account.codigo,
          cliente_nombre: text(row.CardName) || account.nombre,
          fecha: dayKey(row.DocDate) || todayKey(),
          monto_usd: round2(Math.abs(total)),
          monto_ves: null,
          tasa: null,
          metodo: text(row.Remarks) || (transfer > 0 ? 'Transferencia' : cash > 0 ? 'Efectivo' : 'SAP Business One'),
          factura_id: facturaId,
          referencia: text(row.TransferReference) || text(row.DocNum) || text(row.DocEntry),
        });
      }
    }

    assertSnapshotReady({ cuentas: accounts, productos: products, pedidos: orders } as ErpSnapshot);
    const snapshot = emptySnapshot(`sapb1:${cfg.host}`, `sapb1-${Date.now()}`);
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
        companyDb: cfg.companyDb,
        cuentas: accounts.length,
        productos: products.length,
        pedidos: orders.length,
        cuentas_por_cobrar: receivables.length,
        cobros: payments.length,
        inventario: inventory.length,
      },
    };
  } finally {
    await logout(cfg, session);
  }
}

export const sapb1Connector: Connector = {
  def,
  test: testSapB1,
  fetchSnapshot: fetchSapB1Snapshot,
};
