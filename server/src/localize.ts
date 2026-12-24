/**
 * Capa de neutralización de vocabulario de la fuente de datos.
 * El frontend y las respuestas del BFF usan términos de negocio neutros
 * («envíos», «entidad», «mercado») en lugar de los nombres internos de la fuente.
 */

const KEY_MAP: Record<string, string> = {
  guias: 'envios',
  total_guias: 'total_envios',
  guias_mias: 'envios_mios',
  guias_total: 'envios_total',
  guias_mercado: 'envios_mercado',
  nro_guia: 'nro_envio',
  guia: 'envio',
  guias_recientes: 'envios_recientes',
  guias_per_minute: 'envios_por_minuto',
  latest_guias: 'latest_envios',
  prev_guias: 'prev_envios',
  guias_change_pct: 'envios_change_pct',
  cod_sicm: 'cod_entidad',
  cod_sicm_origen: 'cod_origen',
  cod_sicm_destino: 'cod_destino',
  cod_sicms: 'cod_entidades',
  scraping_state_total: 'registros_estado',
  scraper: 'monitor',
};

/** Campos de texto libre que pueden contener vocabulario de la fuente. */
const TEXT_KEYS = new Set([
  'methodology',
  'disclaimer',
  'detail',
  'error',
  'message',
  'tier_label',
  'documentos',
  'nota_metodologica',
  'descripcion',
  'lastError',
  'staleWarning',
  'criterio',
  'alcance',
  'observacion',
]);

const TEXT_REPLACEMENTS: Array<[RegExp, string]> = [
  [/Guía no encontrada/gi, 'Envío no encontrado'],
  [/Guía no encontrado/gi, 'Envío no encontrado'],
  [/Actividad SICM observada/gi, 'Actividad de mercado observada'],
  [/actividad mensual SICM/gi, 'actividad mensual en el mercado'],
  [/actividad mensual observada SICM/gi, 'actividad mensual observada en el mercado'],
  [/observad([ao]s?)\s+(en\s+)?SICM/gi, 'observado en el mercado'],
  [/guías de movilización/gi, 'envíos'],
  [/guías únicas/gi, 'envíos únicos'],
  [/guías observadas/gi, 'envíos observados'],
  [/guías emitidas/gi, 'envíos emitidos'],
  [/guías recibidas/gi, 'envíos recibidos'],
  [/las guías\b/gi, 'los envíos'],
  [/una guía\b/gi, 'un envío'],
  [/la guía\b/gi, 'el envío'],
  [/\bguías\b/gi, 'envíos'],
  [/\bguía\b/gi, 'envío'],
  [/\bGuia\b/g, 'Envío'],
  [/\bguia\b/gi, 'envío'],
  [/\bSICM\b/g, 'mercado'],
  [/\bSicm\b/g, 'mercado'],
  [/\bscraper\b/gi, 'recolector'],
  [/\bDuckDB\b/gi, 'almacén local'],
  [/\bPharmax\b/gi, 'la plataforma'],
];

const VALUE_MAP: Record<string, Record<string, string>> = {
  factor: { total_guias: 'total_envios' },
};

export function localizeText(input: string): string {
  let output = input;
  for (const [pattern, replacement] of TEXT_REPLACEMENTS) {
    output = output.replace(pattern, replacement);
  }
  return output;
}

export function localizePayload<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => localizePayload(item)) as unknown as T;
  }
  if (value !== null && typeof value === 'object') {
    const output: Record<string, unknown> = {};
    for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
      const mappedKey = KEY_MAP[key] ?? key;
      if (typeof raw === 'string' && TEXT_KEYS.has(key)) {
        output[mappedKey] = localizeText(raw);
      } else if (typeof raw === 'string' && VALUE_MAP[key]?.[raw]) {
        output[mappedKey] = VALUE_MAP[key][raw];
      } else {
        output[mappedKey] = localizePayload(raw);
      }
    }
    return output as T;
  }
  return value;
}
