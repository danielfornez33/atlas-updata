import type { ErpSnapshot } from '../erp.js';

export type ConnectorId = 'odoo' | 'woocommerce' | 'magento' | 'erpnext' | 'dolibarr' | 'sapb1' | 'sap_s4';

export interface ConnectorFieldDef {
  key: string;
  label: string;
  type: 'url' | 'text' | 'password' | 'select' | 'boolean';
  required?: boolean;
  secret?: boolean;
  placeholder?: string;
  help?: string;
  options?: Array<{ value: string; label: string }>;
  defaultValue?: string | boolean;
  /** El campo solo aplica cuando otro campo público tiene el valor indicado. */
  when?: { key: string; value: string };
}

export interface ConnectorDef {
  id: ConnectorId;
  name: string;
  tagline: string;
  description: string;
  docsUrl?: string;
  fields: ConnectorFieldDef[];
  notes: string[];
}

export interface ConnectorConfig {
  publicConfig: Record<string, string | boolean>;
  secrets: Record<string, string>;
}

export interface ConnectorTestResult {
  ok: boolean;
  message: string;
  details?: Record<string, unknown>;
}

export interface ConnectorSnapshotResult {
  snapshot: ErpSnapshot;
  warnings: string[];
  details?: Record<string, unknown>;
}

export interface Connector {
  def: ConnectorDef;
  test(config: ConnectorConfig): Promise<ConnectorTestResult>;
  fetchSnapshot(config: ConnectorConfig): Promise<ConnectorSnapshotResult>;
}

export class ConnectorError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConnectorError';
  }
}
