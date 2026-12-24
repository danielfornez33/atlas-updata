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
import { ConnectorError } from './types.js';
import type {
  ErpAccount,
  ErpOrder,
  ErpOrderLine,
  ErpPayment,
  ErpProduct,
  ErpReceivable,
  ErpSnapshot,
} from '../erp.js';

const def: ConnectorDef = {
  id: 'sap_s4',
  name: 'SAP S/4HANA',
  tagline: 'SAP S/4HANA y SAP S/4HANA Cloud (OData V2 / V4)',
  description:
    'Conecta SAP S/4HANA mediante las APIs OData estándar (Business Partner, Product, Sales Order, Billing Document y Accounting Document Item). Compatible con autenticación Basic u OAuth 2.0.',
  fields: [
    {
      key: 'url',
      label: 'URL base de SAP S/4HANA',
      type: 'url',
      required: true,
      placeholder: 'https://mi-s4hana.sap.com',
      help: 'Dominio del sistema o gateway. Si incluyes /sap/opu/odata/sap se usa tal cual; si pegas una URL de servicio /API_… se recorta automáticamente.',
    },
    {
      key: 'authType',
      label: 'Método de autenticación',
      type: 'select',
      required: true,
      defaultValue: 'basic',
      options: [
        { value: 'basic', label: 'Basic (usuario de comunicación / contraseña)' },
        { value: 'oauth', label: 'OAuth 2.0 (client credentials)' },
      ],
      help: 'En SAP S/4HANA Cloud suele usarse OAuth 2.0; en sistemas on-premise suele usarse Basic.',
    },
    {
      key: 'username',
      label: 'Usuario de comunicación',
      type: 'text',
      required: true,
      when: { key: 'authType', value: 'basic' },
      placeholder: 'INTEGRACION_SAP',
      help: 'Usuario con autorizaciones de lectura para las APIs OData de socios de negocio, productos, pedidos y facturación.',
    },
    {
      key: 'password',
      label: 'Contraseña / clave del usuario',
      type: 'password',
      required: true,
      secret: true,
      when: { key: 'authType', value: 'basic' },
      placeholder: '••••••••••••',
      help: 'Se cifra en el servidor y nunca se devuelve al navegador.',
    },
    {
      key: 'tokenUrl',
      label: 'URL del token OAuth 2.0',
      type: 'url',
      required: true,
      when: { key: 'authType', value: 'oauth' },
      placeholder: 'https://mi-tenant.authentication.eu10.hana.ondemand.com/oauth/token',
      help: 'Endpoint completo de token de SAP BTP / S/4HANA Cloud para el flujo client_credentials.',
    },
    {
      key: 'clientId',
      label: 'Client ID',
      type: 'text',
      required: true,
      when: { key: 'authType', value: 'oauth' },
      placeholder: 'sb-••••••••••••••••••••••••',
      help: 'ID del cliente OAuth 2.0 de la comunicación con SAP S/4HANA.',
    },
    {
      key: 'clientSecret',
      label: 'Client Secret',
      type: 'password',
      required: true,
      secret: true,
      when: { key: 'authType', value: 'oauth' },
      placeholder: '••••••••••••••••••••••••',
      help: 'Secreto del cliente OAuth 2.0. Se almacena cifrado y nunca se muestra.',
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
      help: 'Se usa como vencimiento estimado si la API de facturación no devuelve fecha de vencimiento.',
    },
  ],
  notes: [
    'Autenticación Basic u OAuth 2.0 (client_credentials). El token se solicita en cada sincronización y no se persiste.',
    'Usa las APIs OData estándar: API_BUSINESS_PARTNER, API_PRODUCT_SRV, API_SALES_ORDER_SRV, API_BILLING_DOCUMENT_SRV y API_OPLACCTGDOCITEMCUBE_SRV.',
    'La cartera y los cobros se leen de la cubo de partidas contables (A_OperationalAcctgDocItemCube) si está activo; si no, los documentos de facturación se usan como cartera abierta.',
    'El inventario por lote/almacén no se consulta en esta versión para no depender de servicios adicionales; puede complementarse con el snapshot push.',
    'Se soportan respuestas OData V2 (d.results / __next) y OData V4 (value / @odata.nextLink). Los importes se asumen en USD.',
  ],
};

interface SapS4Config {
  gateway: string;
  host: string;
  authType: 'basic' | 'oauth';
  authHeader: string;
  dueDays: number;
}

interface OdataOptions {
  maxPages: number;
  expand?: string;
  filter?: string;
  orderBy?: string;
}

function normalizeGateway(raw: string): { gateway: string; host: string } {
  let base = raw.trim().replace(/\/+$/, '');
  let host = base;
  try {
    host = new URL(base).host;
  } catch {
    // se conserva la cadena original
  }
  const apiIndex = base.search(/\/API_[^/]+/i);
  if (apiIndex >= 0) base = base.slice(0, apiIndex);
  if (/\/sap\/opu\/odata\/sap$/i.test(base)) return { gateway: base, host };
  if (/\/sap\/opu\/odata$/i.test(base)) return { gateway: `${base}/sap`, host };
  if (/\/sap\/opu$/i.test(base)) return { gateway: `${base}/odata/sap`, host };
  return { gateway: `${base}/sap/opu/odata/sap`, host };
}

async function resolveConfig(config: ConnectorConfig): Promise<SapS4Config> {
  const rawUrl = requireField(getPublic(config, 'url'), 'URL base de SAP S/4HANA');
  const { gateway, host } = normalizeGateway(rawUrl);
  const authType = getPublic(config, 'authType') === 'oauth' ? 'oauth' : 'basic';
  const dueRaw = Number(getPublic(config, 'dueDays') || '30');
  const dueDays = Number.isFinite(dueRaw) && dueRaw > 0 && dueRaw <= 180 ? Math.round(dueRaw) : 30;
  let authHeader: string;
  if (authType === 'oauth') {
    const tokenUrl = requireField(getPublic(config, 'tokenUrl'), 'URL del token OAuth 2.0');
    const clientId = requireField(getPublic(config, 'clientId'), 'Client ID');
    const clientSecret = requireSecret(config, 'clientSecret', 'Client Secret');
    const { data } = await fetchJson<Record<string, unknown>>(tokenUrl, {
      method: 'POST',
      headers: {
        Authorization: basicAuth(clientId, clientSecret),
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({ grant_type: 'client_credentials' }).toString(),
    });
    const token = text(record(data).access_token);
    if (!token) throw new ConnectorError('SAP S/4HANA no devolvió un token OAuth válido.');
    authHeader = `Bearer ${token}`;
  } else {
    const username = requireField(getPublic(config, 'username'), 'Usuario de comunicación');
    const password = requireSecret(config, 'password', 'Contraseña / clave del usuario');
    authHeader = basicAuth(username, password);
  }
  return { gateway, host, authType, authHeader, dueDays };
}

function odataUrl(gateway: string, service: string, entity: string, skip: number, options: OdataOptions): string {
  const parts = [`$top=100`, `$skip=${skip}`, `$format=json`];
  if (options.expand) parts.push(`$expand=${encodeURIComponent(options.expand)}`);
  if (options.filter) parts.push(`$filter=${encodeURIComponent(options.filter)}`);
  if (options.orderBy) parts.push(`$orderby=${encodeURIComponent(options.orderBy)}`);
  return `${gateway}/${service}/${entity}?${parts.join('&')}`;
}

function parseOdataResponse(raw: unknown): { items: Array<Record<string, unknown>>; next: string } {
  const root = record(raw);
  if (Array.isArray(root.value)) {
    return {
      items: (root.value as unknown[]).map((item) => record(item)),
      next: text(root['@odata.nextLink']) || text(root['odata.nextLink']),
    };
  }
  const d = record(root.d);
  if (Array.isArray(d.results)) {
    return {
      items: (d.results as unknown[]).map((item) => record(item)),
      next: text(d.__next) || text(root['@odata.nextLink']) || text(root['odata.nextLink']),
    };
  }
  if (Array.isArray(root.d)) {
    return { items: (root.d as unknown[]).map((item) => record(item)), next: '' };
  }
  return { items: [], next: '' };
}

async function odataList(
  cfg: SapS4Config,
  service: string,
  entity: string,
  options: OdataOptions,
): Promise<Array<Record<string, unknown>>> {
  const rows: Array<Record<string, unknown>> = [];
  let url = odataUrl(cfg.gateway, service, entity, 0, options);
  for (let page = 0; page < options.maxPages; page += 1) {
    const { data } = await fetchJson<unknown>(url, {
      headers: { Authorization: cfg.authHeader, Accept: 'application/json' },
    });
    const parsed = parseOdataResponse(data);
    rows.push(...parsed.items);
    if (parsed.next) {
      try {
        url = new URL(parsed.next, url).toString();
      } catch {
        url = parsed.next;
      }
      continue;
    }
    if (parsed.items.length < 100) break;
    url = odataUrl(cfg.gateway, service, entity, (page + 1) * 100, options);
  }
  return rows;
}

function navCollection(value: unknown): Array<Record<string, unknown>> {
  if (Array.isArray(value)) return value.map((item) => record(item));
  const obj = record(value);
  if (Array.isArray(obj.results)) return (obj.results as unknown[]).map((item) => record(item));
  return [];
}

function isBlocked(value: unknown): boolean {
  return value === true || value === 'X' || value === 'true' || value === '1';
}

function isS4BillingCancelled(value: unknown): boolean {
  return value === true || value === 'X' || value === 'true' || value === '1';
}

function s4OrderState(row: Record<string, unknown>): string {
  const process = text(row.OverallSDProcessStatus).toUpperCase();
  const delivery = text(row.OverallDeliveryStatus).toUpperCase();
  if (process === 'C') return delivery === 'C' ? 'entregado' : 'facturado';
  if (process === 'B' || delivery === 'B') return 'en proceso';
  if (process === 'A' || !process) return 'pendiente';
  return process.toLowerCase();
}

function compareS4Price(a: Record<string, unknown>, b: Record<string, unknown>): number {
  const listRank = (value: unknown) => (text(value).toUpperCase() === 'A' || text(value) === '01' ? 0 : 1);
  return listRank(a.PriceListType ?? a.ConditionType) - listRank(b.PriceListType ?? b.ConditionType);
}

export async function testSapS4(config: ConnectorConfig): Promise<ConnectorTestResult> {
  const cfg = await resolveConfig(config);
  const rows = await odataList(cfg, 'API_BUSINESS_PARTNER', 'A_BusinessPartner', { maxPages: 1 });
  return {
    ok: true,
    message: `Conexión SAP S/4HANA verificada (${cfg.authType === 'oauth' ? 'OAuth 2.0' : 'Basic'}).`,
    details: { host: cfg.host, authType: cfg.authType, sampleBusinessPartners: rows.length },
  };
}

export async function fetchSapS4Snapshot(config: ConnectorConfig): Promise<ConnectorSnapshotResult> {
  const cfg = await resolveConfig(config);
  const warnings: string[] = [];

  const [partnerRows, productRows, orderRows, billingRows, arResult] = await Promise.all([
    odataList(cfg, 'API_BUSINESS_PARTNER', 'A_BusinessPartner', { maxPages: 50 }),
    odataList(cfg, 'API_PRODUCT_SRV', 'A_Product', { maxPages: 35 }),
    odataList(cfg, 'API_SALES_ORDER_SRV', 'A_SalesOrder', { maxPages: 85, expand: 'to_Item' }),
    odataList(cfg, 'API_BILLING_DOCUMENT_SRV', 'A_BillingDocument', { maxPages: 150 }).catch((error) => {
      warnings.push(`Facturación SAP S/4HANA (API_BILLING_DOCUMENT_SRV): ${error instanceof Error ? error.message : 'no disponible'}`);
      return [] as Array<Record<string, unknown>>;
    }),
    odataList(cfg, 'API_OPLACCTGDOCITEMCUBE_SRV', 'A_OperationalAcctgDocItemCube', {
      maxPages: 100,
      filter: "FinancialAccountType eq 'D'",
    })
      .then((rows) => ({ rows, ok: true as const }))
      .catch((error) => ({
        rows: [] as Array<Record<string, unknown>>,
        ok: false as const,
        error: error instanceof Error ? error.message : 'no disponible',
      })),
  ]);

  if (!arResult.ok) {
    warnings.push(
      `Cartera contable SAP S/4HANA (API_OPLACCTGDOCITEMCUBE_SRV): ${arResult.error}. Se usaron documentos de facturación como cartera abierta.`,
    );
  }

  /* Socios de negocio */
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

  // Direcciones opcionales (algunos sistemas exponen la entidad de direcciones).
  let addressByPartner = new Map<string, Record<string, unknown>>();
  try {
    const addressRows = await odataList(cfg, 'API_BUSINESS_PARTNER', 'A_BusinessPartnerAddress', { maxPages: 50 });
    for (const row of addressRows) {
      const bp = text(row.BusinessPartner);
      if (!bp) continue;
      const current = addressByPartner.get(bp);
      if (!current || (!text(current.CityName) && text(row.CityName))) {
        addressByPartner.set(bp, row);
      }
    }
  } catch {
    addressByPartner = new Map();
  }

  for (const row of partnerRows) {
    const code = text(row.BusinessPartner);
    if (!code) continue;
    const directAddress = navCollection(row.to_BusinessPartnerAddress)[0];
    const address = directAddress ?? addressByPartner.get(code) ?? {};
    const nombre =
      text(row.BusinessPartnerFullName) ||
      text(row.OrganizationBPName1) ||
      [text(row.FirstName), text(row.LastName)].filter(Boolean).join(' ').trim() ||
      code;
    const rif = text(row.TaxNumber1) || text(row.TaxNumber2) || text(row.TaxNumber3) || text(row.InternationalLocationNumber1);
    const estado = text(address.Region) || text(address.Country);
    const ciudad = text(address.CityName);
    const account: ErpAccount = {
      codigo: code,
      nombre,
      cod_entidad: matchEntityCode(rif, nombre),
      rif: rif || null,
      estado,
      ciudad,
      zona: [estado, ciudad].filter(Boolean).join(' / '),
      telefono: text(address.PhoneNumber) || text(row.PhoneNumber) || null,
      email: text(address.EmailAddress) || text(row.EmailAddress) || null,
      vendedor_id: 'sin_asignar',
      vendedor_nombre: 'Sin vendedor',
      credito_limite_usd: 0,
      activo: !isBlocked(row.BusinessPartnerIsBlocked),
    };
    pushAccount(account);
    accountByCode.set(code, account);
  }

  const ensureAccount = (rawCode: unknown, rawName?: unknown): ErpAccount => {
    const code = text(rawCode);
    const existing = code ? accountByCode.get(code) : undefined;
    if (existing) return existing;
    const fallbackCode = code || `S4-C-${accounts.length + 1}`;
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

  /* Productos y precios de venta */
  const products: ErpProduct[] = [];
  const productBySku = new Map<string, ErpProduct>();
  for (const row of productRows) {
    const sku = text(row.Product);
    if (!sku) continue;
    const product: ErpProduct = {
      sku,
      nombre: text(row.ProductDescription) || text(row.Product) || sku,
      categoria: text(row.ProductGroup) || text(row.ProductType) || 'General',
      laboratorio: text(row.Brand) || text(row.BrandName) || '',
      presentacion: text(row.BaseUnit) || '',
      precio_usd: 0,
      costo_usd: row.ProductStandardCost !== undefined && row.ProductStandardCost !== null && row.ProductStandardCost !== ''
        ? round2(Math.max(0, num(row.ProductStandardCost)))
        : null,
      stock_minimo: 0,
    };
    products.push(product);
    productBySku.set(sku, product);
  }
  try {
    const priceRows = await odataList(cfg, 'API_PRODUCT_SRV', 'A_ProductSalesPrice', { maxPages: 50 });
    const grouped = new Map<string, Array<Record<string, unknown>>>();
    for (const row of priceRows) {
      const sku = text(row.Product);
      if (!sku) continue;
      const list = grouped.get(sku) ?? [];
      list.push(row);
      grouped.set(sku, list);
    }
    for (const [sku, list] of grouped) {
      const product = productBySku.get(sku);
      if (!product) continue;
      const chosen = list
        .slice()
        .sort(compareS4Price)
        .find((price) => num(price.SalesPriceAmount ?? price.ProductSalePriceAmount ?? price.Price) > 0);
      if (chosen) {
        product.precio_usd = round2(num(chosen.SalesPriceAmount ?? chosen.ProductSalePriceAmount ?? chosen.Price));
      }
    }
  } catch (error) {
    warnings.push(`Precios de venta SAP S/4HANA (API_PRODUCT_SRV/A_ProductSalesPrice): ${error instanceof Error ? error.message : 'no disponibles'}`);
  }

  /* Pedidos de venta */
  const orders: ErpOrder[] = [];
  for (const row of orderRows) {
    const orderNo = text(row.SalesOrder);
    if (!orderNo) continue;
    const rawItems = navCollection(row.to_Item);
    const lineas: ErpOrderLine[] = rawItems
      .map((item) => {
        const sku = text(item.Material) || text(item.SalesOrderItem);
        const cantidad = Math.max(0, Math.round(num(item.OrderQuantity ?? item.RequestedQuantity ?? item.ConfdDelivQtyInOrderQtyUnit)));
        const totalRaw = num(item.NetAmount);
        const priceRaw = num(item.NetPriceAmount);
        const precio = priceRaw || (cantidad > 0 && totalRaw > 0 ? totalRaw / cantidad : 0);
        return {
          sku,
          producto: text(item.SalesOrderItemText) || productBySku.get(sku)?.nombre || sku,
          cantidad,
          precio_unitario_usd: round2(precio),
          total_usd: round2(Math.max(0, totalRaw || cantidad * precio)),
        };
      })
      .filter((line) => line.cantidad > 0 && line.sku);
    if (!lineas.length) continue;
    const account = ensureAccount(row.SoldToParty);
    const total = row.TotalNetAmount !== undefined && row.TotalNetAmount !== null
      ? num(row.TotalNetAmount)
      : lineas.reduce((sum, line) => sum + line.total_usd, 0);
    const sellerName = text(row.CreatedByUser);
    orders.push({
      id: `S4-SO-${orderNo}`,
      numero: orderNo,
      codigo_cliente: account.codigo,
      cliente_nombre: account.nombre,
      fecha: dayKey(row.SalesOrderDate ?? row.CreationDate) || todayKey(),
      estado: s4OrderState(row),
      vendedor_id: sellerName ? `sap_s4_user_${sellerName.toLowerCase().replace(/[^a-z0-9]+/g, '_')}` : 'sin_asignar',
      vendedor_nombre: sellerName || 'Sin vendedor',
      lineas,
      total_usd: round2(Math.max(0, total)),
      moneda: text(row.TransactionCurrency) || 'USD',
      tasa: null,
      notas: text(row.PurchaseOrderByCustomer) || text(row.SalesOrderType),
    });
  }

  /* Cartera y cobros: cubo contable o facturación como respaldo */
  let receivables: ErpReceivable[] = [];
  let payments: ErpPayment[] = [];
  const arRows = arResult.ok
    ? arResult.rows.filter((row) => text(row.Customer) && Math.abs(num(row.AmountInTransactionCurrency ?? row.AmountInCompanyCodeCurrency ?? row.Amount)) > 0)
    : [];

  if (arRows.length > 0) {
    for (const row of arRows) {
      const account = ensureAccount(row.Customer);
      const amount = round2(Math.abs(num(row.AmountInTransactionCurrency ?? row.AmountInCompanyCodeCurrency ?? row.Amount)));
      if (amount <= 0) continue;
      const dc = text(row.DebitCreditCode).toUpperCase();
      const docNo = text(row.AccountingDocument) || text(row.AccountingDocumentID);
      const itemNo = text(row.AccountingDocumentItem) || text(row.AccountingDocumentItemID);
      const posting = dayKey(row.PostingDate ?? row.DocumentDate) || todayKey();
      const clearingDate = text(row.ClearingDate);
      if (dc === 'H') {
        payments.push({
          id: `S4-PAY-${text(row.CompanyCode) || 'CC'}-${text(row.FiscalYear) || ''}-${docNo}-${itemNo}`,
          codigo_cliente: account.codigo,
          cliente_nombre: account.nombre,
          fecha: posting,
          monto_usd: amount,
          monto_ves: null,
          tasa: null,
          metodo: 'SAP S/4HANA',
          factura_id: text(row.ClearingAccountingDocument) || null,
          referencia: [docNo, itemNo].filter(Boolean).join('/') || 'SAP S/4HANA',
        });
      } else if (!clearingDate) {
        const due = dayKey(row.DueDate ?? row.NetDueDate) || addDays(posting, cfg.dueDays);
        receivables.push({
          id: `S4-AR-${text(row.CompanyCode) || 'CC'}-${text(row.FiscalYear) || ''}-${docNo}-${itemNo}`,
          codigo_cliente: account.codigo,
          cliente_nombre: account.nombre,
          numero_factura: docNo || `S4-${itemNo}`,
          fecha_emision: posting,
          fecha_vencimiento: due,
          monto_usd: amount,
          abonado_usd: 0,
          saldo_usd: amount,
          vendedor_id: account.vendedor_id,
          vendedor_nombre: account.vendedor_nombre,
        });
      }
    }
  } else if (billingRows.length > 0) {
    const billingReceivables: ErpReceivable[] = [];
    for (const row of billingRows) {
      if (isS4BillingCancelled(row.BillingDocumentIsCancelled)) continue;
      const docNo = text(row.BillingDocument);
      if (!docNo) continue;
      const total = round2(Math.max(0, num(row.TotalNetAmount ?? row.BillingDocumentNetAmount)));
      if (total <= 0) continue;
      const account = ensureAccount(row.SoldToParty ?? row.PayerParty);
      const emision = dayKey(row.BillingDocumentDate) || todayKey();
      const due = dayKey(row.DueDate ?? row.PaymentDueDate) || addDays(emision, cfg.dueDays);
      billingReceivables.push({
        id: `S4-BILL-${docNo}`,
        codigo_cliente: account.codigo,
        cliente_nombre: account.nombre,
        numero_factura: docNo,
        fecha_emision: emision,
        fecha_vencimiento: due,
        monto_usd: total,
        abonado_usd: 0,
        saldo_usd: total,
        vendedor_id: account.vendedor_id,
        vendedor_nombre: account.vendedor_nombre,
      });
    }
    receivables = billingReceivables;
  }

  assertSnapshotReady({ cuentas: accounts, productos: products, pedidos: orders } as ErpSnapshot);
  const snapshot = emptySnapshot(`sap_s4:${cfg.host}`, `sap_s4-${Date.now()}`);
  snapshot.cuentas = accounts;
  snapshot.productos = products;
  snapshot.pedidos = orders;
  snapshot.cuentas_por_cobrar = receivables;
  snapshot.cobros = payments;
  snapshot.inventario = [];

  return {
    snapshot,
    warnings,
    details: {
      authType: cfg.authType,
      cuentas: accounts.length,
      productos: products.length,
      pedidos: orders.length,
      cuentas_por_cobrar: receivables.length,
      cobros: payments.length,
      inventario: 0,
      accountingRows: arRows.length,
    },
  };
}

export const sapS4Connector: Connector = {
  def,
  test: testSapS4,
  fetchSnapshot: fetchSapS4Snapshot,
};
