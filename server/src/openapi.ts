/* Especificación OpenAPI 3.0 de la API pública v1 de Updata. */

function jsonResponse(description: string) {
  return {
    description,
    content: { 'application/json': { schema: { type: 'object' } } },
  };
}

const pathParam = (name: string) => ({ name, in: 'path', required: true, schema: { type: 'string' } });

export function buildOpenApiSpec() {
  const port = Number(process.env.PORT || 8787);
  return {
    openapi: '3.0.3',
    info: {
      title: 'Updata API',
      version: '1.0.0',
      description:
        'API REST de Updata para inteligencia comercial, licencias manuales con créditos diarios por usuario, datos ERP, tasas BCV y asistente IA por organización. Autenticación con claves Bearer upd_live_… o encabezado x-api-key. También acepta sesión web por cookie para rutas /api/*.',
    },
    servers: [{ url: `${process.env.APP_PUBLIC_URL || `http://localhost:${port}`}/api`, description: 'BFF local' }],
    tags: [
      { name: 'Sistema', description: 'Estado y documentación' },
      { name: 'API v1', description: 'API pública autenticada por clave con scopes' },
      { name: 'Autenticación', description: 'Sesión web, recuperación y 2FA' },
      { name: 'Administración', description: 'Organizaciones, licencias, usuarios y créditos diarios' },
      { name: 'Webhooks', description: 'Suscripciones de eventos salientes' },
    ],
    components: {
      securitySchemes: {
        ApiKeyBearer: { type: 'http', scheme: 'bearer', bearerFormat: 'upd_live_…' },
        ApiKeyHeader: { type: 'apiKey', in: 'header', name: 'x-api-key' },
        CookieSession: { type: 'apiKey', in: 'cookie', name: 'atlas_session' },
      },
      schemas: {
        Error: {
          type: 'object',
          properties: { error: { type: 'string' }, code: { type: 'string' } },
        },
      },
    },
    paths: {
      '/health': { get: { tags: ['Sistema'], summary: 'Estado del BFF', responses: { '200': jsonResponse('OK') } } },
      '/openapi.json': { get: { tags: ['Sistema'], summary: 'Especificación OpenAPI', responses: { '200': jsonResponse('Especificación') } } },
      '/auth/login': {
        post: {
          tags: ['Autenticación'],
          summary: 'Inicia sesión (puede devolver desafío 2FA)',
          requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['email', 'password'], properties: { email: { type: 'string' }, password: { type: 'string' } } } } } },
          responses: { '200': jsonResponse('Usuario o desafío 2FA'), '401': jsonResponse('Credenciales inválidas'), '423': jsonResponse('Cuenta bloqueada') },
        },
      },
      '/auth/2fa/verify': { post: { tags: ['Autenticación'], summary: 'Verifica código 2FA o recuperación', responses: { '200': jsonResponse('Sesión iniciada') } } },
      '/auth/forgot': { post: { tags: ['Autenticación'], summary: 'Solicita enlace de recuperación', responses: { '200': jsonResponse('Solicitud recibida') } } },
      '/auth/reset': { post: { tags: ['Autenticación'], summary: 'Restablece contraseña con token', responses: { '200': jsonResponse('Contraseña actualizada') } } },
      '/v1/me': { get: { tags: ['API v1'], summary: 'Información de la clave, organización y scopes', security: [{ ApiKeyBearer: [] }, { ApiKeyHeader: [] }], responses: { '200': jsonResponse('Clave y organización') } } },
      '/v1/catalog/facets': { get: { tags: ['API v1'], summary: 'Facetas del catálogo', security: [{ ApiKeyBearer: [] }, { ApiKeyHeader: [] }], responses: { '200': jsonResponse('Facetas') } } },
      '/v1/catalog/entities': {
        get: {
          tags: ['API v1'],
          summary: 'Búsqueda paginada de entidades',
          security: [{ ApiKeyBearer: [] }, { ApiKeyHeader: [] }],
          parameters: [
            { name: 'q', in: 'query', schema: { type: 'string' } },
            { name: 'tipo', in: 'query', schema: { type: 'string' } },
            { name: 'estado', in: 'query', schema: { type: 'string' } },
            { name: 'segmento', in: 'query', schema: { type: 'string', enum: ['comercial'] } },
            { name: 'page', in: 'query', schema: { type: 'integer', default: 1 } },
            { name: 'pageSize', in: 'query', schema: { type: 'integer', default: 25, maximum: 100 } },
            { name: 'sort', in: 'query', schema: { type: 'string', enum: ['name', 'name_desc', 'cod', 'relevance'] } },
          ],
          responses: { '200': jsonResponse('Entidades con contactos protegidos') },
        },
      },
      '/v1/catalog/entities/{cod}': { get: { tags: ['API v1'], summary: 'Ficha de entidad', security: [{ ApiKeyBearer: [] }, { ApiKeyHeader: [] }], parameters: [pathParam('cod')], responses: { '200': jsonResponse('Entidad') } } },
      '/v1/catalog/entities/{cod}/intel': { get: { tags: ['API v1'], summary: 'Inteligencia de entidad', security: [{ ApiKeyBearer: [] }, { ApiKeyHeader: [] }], parameters: [pathParam('cod')], responses: { '200': jsonResponse('Inteligencia') } } },
      '/v1/credits': { get: { tags: ['API v1'], summary: 'Créditos y plan de la organización', security: [{ ApiKeyBearer: [] }, { ApiKeyHeader: [] }], responses: { '200': jsonResponse('Bolsa de créditos') } } },
      '/v1/credits/reveal': {
        post: {
          tags: ['API v1'],
          summary: 'Revela contacto consumiendo créditos',
          security: [{ ApiKeyBearer: [] }, { ApiKeyHeader: [] }],
          requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['cod_entidad'], properties: { cod_entidad: { type: 'string' }, field: { type: 'string', enum: ['pack', 'email', 'telefonos', 'direccion', 'contacto'] } } } } } },
          responses: { '200': jsonResponse('Datos revelados') },
        },
      },
      '/v1/rates/bcv': { get: { tags: ['API v1'], summary: 'Tasas oficiales BCV', security: [{ ApiKeyBearer: [] }, { ApiKeyHeader: [] }], responses: { '200': jsonResponse('Tasas BCV') } } },
      '/v1/erp/status': { get: { tags: ['API v1'], summary: 'Estado del ERP', security: [{ ApiKeyBearer: [] }, { ApiKeyHeader: [] }], responses: { '200': jsonResponse('Estado') } } },
      '/v1/erp/snapshot': { get: { tags: ['API v1'], summary: 'Snapshot normalizado del ERP', security: [{ ApiKeyBearer: [] }, { ApiKeyHeader: [] }], responses: { '200': jsonResponse('Snapshot') } } },
      '/v1/erp/dashboard': { get: { tags: ['API v1'], summary: 'Tablero gerencial', security: [{ ApiKeyBearer: [] }, { ApiKeyHeader: [] }], responses: { '200': jsonResponse('Tablero') } } },
      '/ai/status': { get: { tags: ['Sistema'], summary: 'Estado del asistente IA', security: [{ CookieSession: [] }], responses: { '200': jsonResponse('Estado') } } },
      '/ai/chat': { post: { tags: ['Sistema'], summary: 'Consulta en lenguaje natural', security: [{ CookieSession: [] }], responses: { '200': jsonResponse('Respuesta') } } },
      '/ai/history': { get: { tags: ['Sistema'], summary: 'Historial de conversación IA', security: [{ CookieSession: [] }], responses: { '200': jsonResponse('Mensajes') } } },
      '/notifications': { get: { tags: ['Sistema'], summary: 'Notificaciones del usuario', security: [{ CookieSession: [] }], responses: { '200': jsonResponse('Notificaciones') } } },
      '/admin/tenants': {
        get: { tags: ['Administración'], summary: 'Lista organizaciones y licencia sugerida', security: [{ CookieSession: [] }], responses: { '200': jsonResponse('Organizaciones') } },
        post: {
          tags: ['Administración'],
          summary: 'Crea una organización con licencia manual (usuarios y créditos diarios por usuario)',
          security: [{ CookieSession: [] }],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['name'],
                  properties: {
                    name: { type: 'string' },
                    slug: { type: 'string' },
                    maxUsers: { type: 'integer', minimum: 1, maximum: 500 },
                    dailyCreditsPerUser: { type: 'integer', minimum: 1, maximum: 10000 },
                  },
                },
              },
            },
          },
          responses: { '201': jsonResponse('Organización creada'), '422': jsonResponse('Datos inválidos') },
        },
      },
      '/admin/tenants/{id}/license': {
        patch: {
          tags: ['Administración'],
          summary: 'Ajusta la licencia manual de una organización',
          security: [{ CookieSession: [] }],
          parameters: [pathParam('id')],
          responses: { '200': jsonResponse('Licencia actualizada'), '422': jsonResponse('Datos inválidos') },
        },
      },
      '/admin/credits': { get: { tags: ['Administración'], summary: 'Licencia, consumo diario por usuario, tarifas y salvaguardas', security: [{ CookieSession: [] }], responses: { '200': jsonResponse('Resumen de licencia y créditos') } } },
      '/admin/credits/company': { patch: { tags: ['Administración'], summary: 'Reinicia el consumo diario de la organización', security: [{ CookieSession: [] }], responses: { '200': jsonResponse('Consumo reiniciado') } } },
      '/admin/credits/costs': { patch: { tags: ['Administración'], summary: 'Actualiza tarifas de créditos por dato', security: [{ CookieSession: [] }], responses: { '200': jsonResponse('Tarifas actualizadas') } } },
      '/admin/webhooks': { get: { tags: ['Webhooks'], summary: 'Lista webhooks de la organización', security: [{ CookieSession: [] }], responses: { '200': jsonResponse('Webhooks') } } },
      '/admin/webhooks/{id}/test': { post: { tags: ['Webhooks'], summary: 'Envía evento de prueba', security: [{ CookieSession: [] }], parameters: [pathParam('id')], responses: { '200': jsonResponse('Entrega') } } },
    },
  };
}
