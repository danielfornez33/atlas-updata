import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { registerStore, saveRegistered } from './persistence.js';

/* ------------------------------------------------------------------ */
/* Filtro maestro de catálogo: oculta entidades no comerciales          */
/* ------------------------------------------------------------------ */

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, '../data');
const FILTER_FILE = path.join(DATA_DIR, 'master_filter.json');

export interface CatalogMasterFilterConfig {
  enabled: boolean;
  excludedTypes: string[];
  excludeKeywords: string[];
  excludedCodes: string[];
  updatedAt: string;
  updatedBy: string;
}

export const DEFAULT_MASTER_FILTER: CatalogMasterFilterConfig = {
  enabled: true,
  excludedTypes: [
    // Entes públicos, programas y red primaria/ambulatoria del sector público
    'Entes Gubernamentales',
    'Programas',
    'Barrio Adentro Modulos Populares',
    'Barrio Adentro CAT',
    'Consultorio Popular Tipo I (C.P.T.I)',
    'Consultorio Popular Tipo II (C.P.T.II)',
    'Consultorio Popular Tipo III (C.P.T.III)',
    'Consultorio Odontologico Popular (C.O.P.)',
    'Centro de Diagnostico Integral (C.D.I.)',
    'ASIC',
    'Ambulatorio Urbano Tipo II',
    'Ambulatorio Urbano Tipo III',
    'Ambulatorio Urbano Clinicas Populares',
    'Ambulatorio Tipo I IVSS',
    'Ambulatorio Tipo II IVSS',
    'Ambulatorio Tipo III IVSS',
    'Hospital IVSS Tipo I',
    'Hospital IVSS Tipo II',
    'Hospital IVSS Tipo III',
    'Hospital IVSS Tipo IV',
    'Despacho',
    'Inst. Reg y Control de Muestras',
    'Opticas Populares (O.P.)',
    'Centro de Vacunación',
    'Centro de Acopio (Temporal)',
    'Sala de Rehabilitacion Integral',
  ],
  excludeKeywords: [
    'JIPANA',
    'CONSALUD',
    'MINISTERIO',
    'ALCALDIA',
    'GOBERNACION',
    'GOBIERNO',
    'IVSS',
    'I.V.S.S',
    'MPPS',
    'MPPPS',
    'INSALUD',
    'IPASME',
    'BARRIO ADENTRO',
    '0800SALUDYA',
    'CLINICA POPULAR',
    'MISION MILAGRO',
    'MISION MEDICA',
    'BASE DE MISIONES',
    'FUNDACION MISION',
    'HOSPITAL MILITAR',
    'AMBULATORIO MILITAR',
    'SERVICIO AUTONOMO',
    'INSTITUTO AUTONOMO',
    'INSTITUTO VENEZOLANO',
    'GUARDIA NACIONAL',
    'FUERZAS ARMADAS',
    'POLICIA',
    'BOMBEROS',
    'CONSEJO FEDERAL',
    'SUNAD',
    'PDVSA',
    'CORPOELEC',
    'CANTV',
    'VENALUM',
  ],
  excludedCodes: [],
  updatedAt: '',
  updatedBy: 'sistema',
};

function normalizeText(value: unknown): string {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanList(value: unknown, maxItems: number, maxLength: number): string[] {
  const raw = Array.isArray(value) ? value : [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of raw) {
    const text = String(item ?? '').replace(/\s+/g, ' ').trim().slice(0, maxLength);
    if (!text) continue;
    const key = text.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(text);
    if (result.length >= maxItems) break;
  }
  return result;
}

function defaultsWithoutMeta(): Pick<CatalogMasterFilterConfig, 'enabled' | 'excludedTypes' | 'excludeKeywords' | 'excludedCodes'> {
  return {
    enabled: DEFAULT_MASTER_FILTER.enabled,
    excludedTypes: [...DEFAULT_MASTER_FILTER.excludedTypes],
    excludeKeywords: [...DEFAULT_MASTER_FILTER.excludeKeywords],
    excludedCodes: [...DEFAULT_MASTER_FILTER.excludedCodes],
  };
}

function normalizeConfig(input: unknown, fallback?: CatalogMasterFilterConfig): CatalogMasterFilterConfig {
  const raw = (input && typeof input === 'object' ? input : {}) as Partial<CatalogMasterFilterConfig>;
  const fallbackConfig = fallback ?? { ...DEFAULT_MASTER_FILTER, updatedAt: new Date().toISOString() };
  return {
    enabled: raw.enabled === undefined ? fallbackConfig.enabled : raw.enabled === true,
    excludedTypes: raw.excludedTypes === undefined ? [...fallbackConfig.excludedTypes] : cleanList(raw.excludedTypes, 200, 120),
    excludeKeywords: raw.excludeKeywords === undefined ? [...fallbackConfig.excludeKeywords] : cleanList(raw.excludeKeywords, 300, 120),
    excludedCodes: raw.excludedCodes === undefined ? [...fallbackConfig.excludedCodes] : cleanList(raw.excludedCodes, 5000, 40),
    updatedAt: typeof raw.updatedAt === 'string' && raw.updatedAt ? raw.updatedAt : fallbackConfig.updatedAt,
    updatedBy: typeof raw.updatedBy === 'string' && raw.updatedBy ? raw.updatedBy : fallbackConfig.updatedBy,
  };
}

function loadConfig(): CatalogMasterFilterConfig {
  try {
    if (fs.existsSync(FILTER_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(FILTER_FILE, 'utf8')) as Partial<CatalogMasterFilterConfig>;
      return normalizeConfig(parsed, { ...DEFAULT_MASTER_FILTER, updatedAt: new Date().toISOString() });
    }
  } catch (error) {
    console.warn('[master-filter] no se pudo leer master_filter.json, se usan valores sugeridos:', (error as Error).message);
  }
  const initial = normalizeConfig(DEFAULT_MASTER_FILTER, { ...DEFAULT_MASTER_FILTER, updatedAt: new Date().toISOString() });
  initial.updatedAt = new Date().toISOString();
  return initial;
}

let config: CatalogMasterFilterConfig = loadConfig();

registerStore('catalog_filter', {
  get: () => ({ ...config, excludedTypes: [...config.excludedTypes], excludeKeywords: [...config.excludeKeywords], excludedCodes: [...config.excludedCodes] }),
  set: (data) => {
    const raw = data && typeof data === 'object' ? data : {};
    config = normalizeConfig(raw, config);
  },
});

function persist(): void {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmp = `${FILTER_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(config, null, 2));
    fs.renameSync(tmp, FILTER_FILE);
    saveRegistered('catalog_filter');
  } catch (error) {
    console.warn('[master-filter] no se pudo guardar master_filter.json:', (error as Error).message);
  }
}

// Garantiza el archivo para respaldos desde el primer arranque.
if (!fs.existsSync(FILTER_FILE)) {
  try {
    persist();
  } catch {
    // memoria es suficiente si no hay permisos
  }
}

export function getMasterFilter(): CatalogMasterFilterConfig {
  return {
    ...config,
    excludedTypes: [...config.excludedTypes],
    excludeKeywords: [...config.excludeKeywords],
    excludedCodes: [...config.excludedCodes],
  };
}

export function getSuggestedMasterFilter(): CatalogMasterFilterConfig {
  return {
    ...DEFAULT_MASTER_FILTER,
    ...defaultsWithoutMeta(),
    updatedAt: config.updatedAt,
    updatedBy: config.updatedBy,
  };
}

export function getMasterFilterRevision(): string {
  return JSON.stringify([
    config.enabled,
    config.excludedTypes.map(normalizeText).sort(),
    config.excludeKeywords.map(normalizeText).sort(),
    config.excludedCodes.map(normalizeText).sort(),
  ]);
}

export function updateMasterFilter(input: Record<string, unknown>, actorName: string): CatalogMasterFilterConfig {
  const next: CatalogMasterFilterConfig = {
    enabled: input.enabled === undefined ? config.enabled : input.enabled === true,
    excludedTypes: input.excludedTypes === undefined ? config.excludedTypes : cleanList(input.excludedTypes, 200, 120),
    excludeKeywords: input.excludeKeywords === undefined ? config.excludeKeywords : cleanList(input.excludeKeywords, 300, 120),
    excludedCodes: input.excludedCodes === undefined ? config.excludedCodes : cleanList(input.excludedCodes, 5000, 40),
    updatedAt: new Date().toISOString(),
    updatedBy: actorName || 'administrador',
  };
  config = normalizeConfig(next, config);
  persist();
  return getMasterFilter();
}

export function resetMasterFilter(actorName: string): CatalogMasterFilterConfig {
  config = {
    ...DEFAULT_MASTER_FILTER,
    excludedTypes: [...DEFAULT_MASTER_FILTER.excludedTypes],
    excludeKeywords: [...DEFAULT_MASTER_FILTER.excludeKeywords],
    excludedCodes: [...DEFAULT_MASTER_FILTER.excludedCodes],
    updatedAt: new Date().toISOString(),
    updatedBy: actorName || 'administrador',
  };
  persist();
  return getMasterFilter();
}

export function isExcludedByMasterFilter(
  entity: { cod_sicm?: unknown; razon_social?: unknown; tipo?: unknown },
  overrideConfig?: CatalogMasterFilterConfig,
): boolean {
  const active = overrideConfig ?? config;
  if (!active.enabled) return false;
  const code = String(entity.cod_sicm ?? '').trim();
  if (code && active.excludedCodes.some((value) => value.trim() === code)) return true;
  const tipo = normalizeText(entity.tipo ?? '');
  if (tipo && active.excludedTypes.some((value) => normalizeText(value) === tipo)) return true;
  const name = normalizeText(entity.razon_social ?? '');
  if (name && active.excludeKeywords.some((keyword) => {
    const normalized = normalizeText(keyword);
    return normalized.length > 0 && name.includes(normalized);
  })) return true;
  return false;
}
