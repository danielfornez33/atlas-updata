import { odooConnector } from './odoo.js';
import { woocommerceConnector } from './woocommerce.js';
import { magentoConnector } from './magento.js';
import { erpnextConnector } from './erpnext.js';
import { dolibarrConnector } from './dolibarr.js';
import { sapb1Connector } from './sapb1.js';
import { sapS4Connector } from './sap_s4.js';
import type { Connector, ConnectorDef, ConnectorId } from './types.js';

export const CONNECTORS: Connector[] = [
  odooConnector,
  woocommerceConnector,
  magentoConnector,
  erpnextConnector,
  dolibarrConnector,
  sapb1Connector,
  sapS4Connector,
];

const CONNECTOR_MAP = new Map<string, Connector>(CONNECTORS.map((connector) => [connector.def.id, connector]));

export const CONNECTOR_IDS: ConnectorId[] = CONNECTORS.map((connector) => connector.def.id);

export function getConnector(id: string): Connector | null {
  return CONNECTOR_MAP.get(id) ?? null;
}

export function listConnectorDefs(): ConnectorDef[] {
  return CONNECTORS.map((connector) => ({
    ...connector.def,
    fields: connector.def.fields.map((field) => ({ ...field, options: field.options?.map((opt) => ({ ...opt })) })),
    notes: [...connector.def.notes],
  }));
}

export type { Connector, ConnectorDef, ConnectorId, ConnectorConfig } from './types.js';
export { ConnectorError } from './types.js';
