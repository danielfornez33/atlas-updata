import type { CostTable, PremiumField } from './types';

export const PREMIUM_FIELDS: PremiumField[] = ['email', 'telefonos', 'direccion', 'contacto'];

export const PREMIUM_LABELS: Record<PremiumField, string> = {
  email: 'Correo electrónico',
  telefonos: 'Teléfono',
  direccion: 'Dirección',
  contacto: 'Persona de contacto',
};

export const PREMIUM_SHORT: Record<PremiumField, string> = {
  email: 'Correo',
  telefonos: 'Teléfono',
  direccion: 'Dirección',
  contacto: 'Contacto',
};

/** Los datos de contacto de visitadores médicos cuestan el doble de créditos. */
export function isVisitadorMedicoType(tipo: string | null | undefined): boolean {
  const normalized = String(tipo ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
  return normalized === 'visitadores medicos';
}

export function costMultiplierFor(
  tipo: string | null | undefined,
  multipliers?: { visitadoresMedicos?: number } | null,
): number {
  if (!isVisitadorMedicoType(tipo)) return 1;
  return multipliers?.visitadoresMedicos ?? 2;
}

export function fieldCostFor(
  costs: CostTable | undefined,
  field: PremiumField,
  multiplier = 1,
): number {
  return (costs?.[field] ?? 0) * multiplier;
}

export function packCostFor(
  costs: CostTable | undefined,
  lockedFields: string[],
  multiplier = 1,
): number {
  if (!costs) return 0;
  const valid = lockedFields.filter((field): field is PremiumField => (PREMIUM_FIELDS as string[]).includes(field));
  if (!valid.length) return 0;
  const sum = valid.reduce((acc, field) => acc + (costs[field] ?? 0), 0);
  return Math.min(costs.pack ?? sum, sum) * multiplier;
}

export function isPremiumField(value: string): value is PremiumField {
  return (PREMIUM_FIELDS as string[]).includes(value);
}
