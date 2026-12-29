# Updata — Datos · Análisis · Asesoría

Aplicación full-stack para explorar empresas del sector farmacéutico, priorizar cuentas y monitorear el mercado con
herramientas de inteligencia de negocio. Combina un **directorio y CRM ligero estilo Apollo** (búsqueda, enriquecimiento,
listas, pipeline y watchlist) con una **terminal analítica estilo Bloomberg/Palantir** (KPIs, rankings, red de relaciones,
scoring, riesgo de cartera, alertas y trazabilidad de envíos), todo sobre una interfaz **Fluent Design** con temas
**claro, oscuro y automático**, con identidad visual Updata y acento de marca `#4ce829`.

> La aplicación consume una fuente de datos externa a través de un **BFF local**: la clave de acceso nunca se expone en el
> navegador y el vocabulario de la fuente se neutraliza en las respuestas para presentar términos de negocio («envíos»,
> «entidades», «mercado»).

---

## Módulos principales

| Módulo | Ruta | Qué aporta |
|---|---|---|
| **Terminal de mercado** | `/` | KPIs del último mes, serie histórica completa (backfill 2015→2026), ventanas de 3/6/12/24 meses o rango de fechas personalizado, líderes del mercado, geografía, categorías y distribución de estatus. |
| **Directorio de empresas** | `/empresas` | Explorador comercial con búsqueda y filtros por tipo/estado (solo actores comerciales autorizados), estado activo/inactivo por recepción de envíos (45 días), selección múltiple, exportación CSV, watchlist, comparador y listas. |
| **Ficha 360** | `/empresas/:cod` | Datos maestros, señales operativas, score y benchmark por rol, tendencia, red de contrapartes, productos/proveedores, cartera y riesgo. |
| **Inteligencia de negocios** | `/inteligencia-negocio` | Módulo ejecutivo **solo para el administrador** (`admin.bi.view`): insights automáticos del mercado nacional, evolución histórica, variación mensual/interanual, estacionalidad, líderes, productos, categorías, territorio, scores por tier, resiliencia, nodos críticos, monopolio por estado, composición del catálogo y exportación CSV de la serie. |
| **Monitor de productos** | `/monitor-productos` | Analítica de productos sobre el snapshot ERP de la organización con contexto del mercado SICM: resumen ejecutivo, comparador de precios por canal/plaza, histórico de precios, inventario y cobertura, alertas de precio, monitor de ventas, ventas diarias, scorecard de canales y descuentos. |
| **Screener** | `/screener` | Ranking filtrable por tier, estado, score y búsqueda; orden por volumen, frecuencia o contrapartes; exportación CSV. |
| **Mapa de red** | `/red` | Grafo interactivo de relaciones proveedor/comprador con intensidad por envíos y tamaño por unidades. |
| **Oportunidades** | `/oportunidades` | Prospección por zona, share of wallet y oportunidades de venta cruzada. |
| **Radar de riesgo** | `/riesgo` | Resiliencia de suministro (HHI), nodos críticos, concentración por estado, riesgo de fuga y caídas de producto. |
| **Comparador** | `/comparador` | Hasta 4 empresas lado a lado: scoring, ranking frente a pares, componentes, tendencia y señales. |
| **Mi día** | `/mi-dia` | Panel personal del vendedor: agenda, prioridades, ruta de hoy, clientes en riesgo, meta/comisión, cobranza y accesos rápidos. Funciona con última copia local si se pierde señal. |
| **CRM de ventas** | `/crm` (alias `/listas`) | CRM completo para fuerza de ventas en campo: pipeline Kanban, agenda de visitas, actividades, rendimiento, **metas y comisiones**, **historial 360 unificado**, listas de prospección y contacto premium con créditos. |
| **Ruta de campo** | `/campo` | Módulo offline-first para vendedores B2B de calle en Venezuela: cartera y rutero priorizado con mapa/ETA, prospectos con foto, check-in/out con geocerca, evidencia (fotos con sello, firma, voz), cobranza multimoneda, crédito, inventario local, importación CSV y tablero de supervisión con comentarios. |
| **Pedidos y cotizaciones** | `/pedidos` | **Módulo opcional por organización** (apagado por defecto). Carrito local de cotizaciones y pedidos con catálogo local, escáner de códigos, firma, PDF imprimible, WhatsApp y cola offline cifrada. No escribe en el ERP ni lo reemplaza. |
| **Visitadores médicos** | `/visitadores` | Ranking de todos los visitadores médicos del catálogo por actividad como destino (12 meses) y detalle de su relación comercial con droguerías, distribuidores, laboratorios y otros. |
| **Inteligencia de farmacias** | `/drogueria` | Vista para droguerías: farmacias objetivo priorizadas, share of wallet, oportunidades de venta cruzada y clientes en riesgo, cruzando analítica de mercado con la cartera del ERP. |
| **Tablero gerencial** | `/gerencia` | KPIs de dirección: ventas, cobranza, cartera y aging, farmacias activas, inventario y vencimientos, alertas accionables y aporte de campo/CRM. Se alimenta del snapshot normalizado del ERP. |
| **Alertas & watchlist** | `/alertas` | Empresas vigiladas y constructor de reglas (score, caída de unidades, baja actividad, tier) con evaluación automática. |
| **Explorador de envíos** | `/envios` | Consulta de un envío por número con trazabilidad completa (origen, destino, productos, lotes, cantidades) y explorador por rango de fechas/estatus, limitado a flujos entre actores comerciales autorizados. |
| **Datos & cobertura** | `/datos` | Estado del recolector, cobertura analítica, distribuciones, telemetría de caché, gobernanza y advertencias metodológicas. |
| **Administración** | `/admin` | Administración SaaS multi-tenant: **Organizaciones** (crear/editar empresa, licencia, estado y jerarquía Gerente → Supervisor → Vendedores), **Filtro maestro de catálogo** (ocultar entidades gubernamentales o no comerciales por tipo, palabra clave o código), usuarios por organización, roles, matriz de permisos granulares, overrides individuales, cambio de contraseña, registro de actividad, **Licencias y créditos** e **Integraciones ERP** (conectores nativos Odoo, WooCommerce, Magento, ERPNext, Dolibarr, SAP Business One y SAP S/4HANA; credenciales cifradas, clave push, droguería origen, snapshot y estado de sincronización por organización). |

Extras transversales:

- **Ticker de mercado** siempre visible con indicadores y variaciones.
- **Command palette** (`Ctrl/⌘ + K`) para buscar empresas, páginas y abrir envíos por número.
- **Bandeja de comparación flotante** con persistencia local (máx. 4 empresas).
- **Exportación CSV** en directorio, screener, listas y envíos.
- **Alertas y listas persistentes** en el servidor local.
- **Tema claro / oscuro / sistema** desde la barra superior, persistido en `localStorage` (`atlas:theme`) y aplicado antes
  del primer pintado para evitar parpadeos.
- **Diseño Fluent**: tipografía Segoe UI Variable (con Inter como respaldo), superficies tipo Mica/Acrylic, tarjetas con
  elevación sutil, controles con radio 4 px, navegación con indicador de selección y estados de foco accesibles.
- **Sidebar colapsable y accesible**: se contrae a una barra de iconos con tooltips desde el botón del borde o con
  `Ctrl/⌘ + B`; el estado se recuerda en `localStorage` (`atlas:sidebar-collapsed`). En móvil se comporta como panel
  deslizable.
- **Accesos rápidos «Mi día»**: tarjeta destacada en el sidebar y botón en la barra superior con el conteo de actividades
  pendientes/atrasadas (badge rojo), accesos directos a **Nueva actividad** (`Alt+N`) y **Nueva oportunidad**, y atajo
  `Alt+M` para abrir Mi día desde cualquier pantalla. El sidebar muestra las **tasas oficiales BCV** (Dólar USD y Euro) con actualización automática y caché local; el estado de la fuente de datos sigue disponible en «Datos & cobertura».
- **SaaS multiusuario**: inicio de sesión obligatorio, sesiones con cookie `HttpOnly`, roles y permisos granulares por
  módulo/función, overrides individuales, redacción de datos de contacto sin permiso y auditoría de accesos y cambios.
- **App de teléfono instalable (PWA)**: manifiesto general de Updata con `start_url: /`, modo `standalone`, atajos a
  Terminal/Directorio/Mi día/Rutero, service worker `updata-shell-v5`, botón **Instalar app en tu teléfono** (con guía para
  iPhone/iPad), barra de navegación inferior en móvil (Inicio, Directorio, Mi día, Ruta y Más), drawer táctil, safe areas
  (`viewport-fit=cover` y `env(safe-area-inset-*)`), aviso de modo sin conexión, inputs sin zoom en iOS y tablas desplazables.
- **API pública v1 para otras aplicaciones**: claves por organización (`upd_live_…`) con permisos granulares, hash SHA-256,
  rate limit por clave, cartera de contactos protegida por créditos y endpoints REST JSON documentados en Administración → API para apps.
- **Aislamiento multi-tenant completo**: usuarios, créditos, ERP, API keys, CRM, Ruta de campo, listas, watchlist y reglas quedan
  separados por organización (`tenantContext` + almacenes `{ tenants: { … } }`), con migración automática del formato anterior.
- **Seguridad de cuentas**: recuperación de contraseña por correo, invitaciones con activación, 2FA TOTP con códigos de recuperación,
  bloqueo temporal tras 5 intentos fallidos, verificación de origen CSRF, cabeceras CSP/HSTS/X-Frame-Options y sesiones revocables.
- **Licencias manuales**: el superadministrador define al crear cada organización la cantidad de usuarios permitidos y el máximo
  de créditos diarios por usuario, con valores sugeridos por la plataforma. El pricing y las licencias se gestionan manualmente:
  no hay mensualidad automática, facturación ni pasarelas de pago.
- **Notificaciones y webhooks**: campana de notificaciones por usuario, eventos ERP y de claves API, y webhooks salientes
  firmados con HMAC-SHA256 (`X-Updata-Signature`), con reintentos y bitácora de entregas.
- **Documentación API**: OpenAPI 3.0 en `/api/openapi.json` y visor básico en `/api/docs`.
- **Persistencia PostgreSQL y caché compartida Redis**: todo el estado de la plataforma (usuarios/sesiones, organizaciones,
  licencias, créditos diarios, CRM, campo, ERP, API keys, notificaciones, webhooks, correo, push, IA) se guarda como documentos JSONB
  en PostgreSQL (`updata_documents`), con escritura debounce y respaldo automático en archivos JSON locales. Las consultas a la
  fuente se cachean en memoria (L1) y en Redis (L2 persistente) con TTLs configurables (`CACHE_TTL_MULTIPLIER`, por defecto 2).
  Si PostgreSQL o Redis no están disponibles, la app sigue funcionando con archivos JSON y caché en memoria.
- **Operación**: sincronización ERP automática programable (`ERP_AUTO_SYNC_MINUTES`), Dockerfile, docker-compose con
  PostgreSQL y Redis, scripts de respaldo/restauración y registro de consumo/costo del asistente IA por usuario.
- **Asistente IA económico**: botón flotante en la esquina inferior derecha del panel que abre un chat en lenguaje natural con OpenRouter y modelos de bajo costo (por defecto
  `google/gemini-2.0-flash-lite-001`), sin modelos de última generación; si no hay clave o OpenRouter falla, responde en
  modo local determinista con costo $0. Incluye límites diarios por usuario/organización, tope de tokens de salida,
  historial acotado y estimación de costo por consulta.

---

## Arquitectura

```text
atlas-updata/
├─ server/                  BFF Express + TypeScript (tsx)
│  ├─ src/apiKeys.ts        API pública v1: claves por organización, scopes, hash SHA-256 y rate limit
│  ├─ src/ai.ts             Asistente IA económico: OpenRouter, respaldo local, cuotas, tokens y costo estimado
│  ├─ src/aiHistory.ts      Historial de conversaciones IA por organización y usuario
│  ├─ src/tenantContext.ts  Contexto asíncrono de organización para aislar todos los módulos
│  ├─ src/mailer.ts         Correo transaccional SMTP o bandeja local (mail_outbox.json)
│  ├─ src/notifications.ts  Centro de notificaciones por usuario y organización
│  ├─ src/webhooks.ts       Webhooks salientes con firma HMAC y registro de entregas
│  ├─ src/openapi.ts        Especificación OpenAPI 3.0 de la API
│  ├─ src/scheduler.ts      Sincronización automática programada de conectores ERP
│  ├─ src/source.ts         Cliente HTTP, caché L1 en memoria + L2 Redis, deduplicación, reintentos y concurrencia
│  ├─ src/redisCache.ts     Cliente Redis y caché L2 persistente de respuestas de la fuente
│  ├─ src/persistence.ts    Documentos JSONB en PostgreSQL por colección con hidratación y escritura debounce
│  ├─ src/catalog.ts        Sincronización y búsqueda del catálogo (32.882 entidades)
│  ├─ src/localize.ts       Capa de vocabulario neutro (claves y textos)
│  ├─ src/workspace.ts      Persistencia local: listas, watchlist y reglas
│  ├─ src/auth.ts           Usuarios, roles, permisos, sesiones y auditoría
│  ├─ src/commerce.ts       Licencias manuales, créditos diarios por usuario, revelaciones y salvaguardas
│  ├─ src/crm.ts            Pipeline, oportunidades, agenda y actividades
│  ├─ src/field.ts          Rutero, visitas con geocerca, prospectos, cobranza, crédito e inventario
│  ├─ src/erp.ts            Integración ERP multi-tenant: snapshot normalizado, conectores, ingesta, claves y agregaciones gerenciales
│  ├─ src/tenants.ts        Organizaciones: licencia de usuarios, créditos diarios por usuario y aislamiento
│  ├─ src/secrets.ts        Cifrado AES-256-GCM de credenciales de conectores en reposo
│  ├─ src/connectors/       Adaptadores ERP nativos: Odoo, WooCommerce, Magento, ERPNext, Dolibarr, SAP Business One y SAP S/4HANA
│  ├─ src/rates.ts          Tasas oficiales BCV (Dólar y Euro) con caché y respaldo local
│  ├─ src/alerts.ts         Motor de evaluación de alertas
│  └─ src/api.ts            Rutas del BFF, proxy analítico y manejo de errores
├─ web/                     Frontend React 19 + Vite + Tailwind v4
│  └─ src/
│     ├─ pages/             Vistas principales (incluye Drogueria y Gerencia)
│     ├─ components/        Shell, UI, grafo, command palette, modales
│     ├─ context/           Estado global (workspace, ticker, comparador, toasts)
│     └─ lib/               Cliente API, tipos, formato y constantes
└─ package.json             Workspaces + scripts raíz
```

### Flujo de datos

1. El **frontend** llama únicamente a `/api/*` del BFF local.
2. El **BFF** añade la clave de la fuente a las peticiones salientes, aplica caché con TTL y deduplicación en vuelo, y
   reintenta con backoff + `Retry-After` ante `429/5xx/timeouts`.
3. El **catálogo de entidades** se sincroniza en páginas de 5.000 registros y se persiste en disco (`server/data/cache/`),
   de modo que búsquedas, filtros y facetas son locales e instantáneas.
4. Las respuestas pasan por `localizePayload()`: las claves y textos de la fuente se traducen a vocabulario de negocio
   (`envios`, `cod_entidad`, `cod_origen`, `cod_destino`, etc.). El frontend solo conoce esos nombres neutros.
5. **Listas, watchlist y reglas** se guardan en `server/data/workspace.json`.

### Decisiones técnicas

- **React 19 + Vite + TypeScript + Tailwind CSS v4** con sistema de tokens Fluent Design en variables CSS (`:root` para
  claro, `[data-theme="dark"]` para oscuro) y cifras tabulares.
- **Recharts** para series, dispersión y tooltips; **SVG + d3-force** para el grafo de relaciones. Los colores de datos y
  gráficos se resuelven con variables CSS por tema.
- **Backend Express 4** con `tsx`; sin base de datos externa: JSON local + caché en memoria/disco. El módulo de campo usa
  JSON local (`server/data/field.json`) y adjuntos en `server/data/uploads/` servidos solo por endpoint autenticado.
- **PWA offline-first** para `/campo`: service worker con caché del shell, IndexedDB con bóveda y cola cifrada AES-GCM,
  compresión de fotos en cliente y sincronización por lotes idempotente.
- Caché del BFF: estado 60 s, resumen 120 s, overview 5 min, analítica 10 min, catálogo 6 h.
- Solo se permiten **operaciones de lectura** contra la fuente; no se exponen acciones de escritura/control.

---

## SaaS: usuarios, roles y permisos

Todas las rutas `/api/*` (salvo `GET /api/health` y el flujo de autenticación) exigen una sesión activa. El acceso se
controla con **31 permisos granulares** agrupados por módulo y función.

### Roles del sistema

| Rol | Permisos por defecto | Alcance |
|---|---:|---|
| **Superadministrador** | 31 / 31 | Control total. Rol fijo: siempre conserva todos los permisos. Gestiona usuarios, roles, créditos, integraciones ERP y auditoría. |
| **Gerente** | 24 / 31 | Todos los módulos de negocio, exportaciones, CRM, alertas, **Ruta de campo** (incluida supervisión), **tablero gerencial** e **inteligencia de farmacias**, y **consulta** de licencia, consumo diario de créditos del equipo. Sin gestión de usuarios, licencias ni integraciones. |
| **Supervisor de ventas** | 22 / 31 | Terminal, screener, red, directorio, oportunidades, riesgo, comparador, CRM de todo el equipo (`crm.view_all`), alertas, envíos y **Ruta de campo** (operar y supervisar rutas, cobertura, crédito e inventario). |
| **Vendedor** | 12 / 31 | Terminal, directorio, datos de contacto (con créditos), fichas 360, oportunidades, comparador, su propio CRM, alertas y **Ruta de campo** (operación offline de su cartera). |

Los permisos de cada rol se pueden editar desde **Administración → Roles y permisos** (salvo el rol Superadministrador).
Además, al crear o editar un usuario se pueden definir **overrides individuales** por permiso con tres estados:
heredar del rol, permitir o denegar. El permiso efectivo se calcula en el servidor en cada petición.

### Catálogo de permisos

| Módulo | Permisos |
|---|---|
| Mercado | `dashboard.view`, `screener.view`, `screener.export`, `network.view` |
| Directorio y empresas | `directory.view`, `directory.export`, `contacts.view`, `companies.view` |
| Inteligencia comercial | `opportunities.view`, `risk.view`, `compare.view` |
| Operación | `crm.view`, `crm.view_all`, `crm.manage`, `crm.export`, `alerts.view`, `alerts.manage`, `field.view`, `field.manage`, `field.supervise`, `shipments.view`, `shipments.export` |
| Sistema | `data.view` |
| Administración | `admin.users.view`, `admin.users.manage`, `admin.roles.manage`, `admin.audit.view`, `admin.credits.view`, `admin.credits.manage`, `admin.integrations.view`, `admin.integrations.manage` |

### Controles de seguridad y comportamiento

- **Sesiones**: cookie `atlas_session` `HttpOnly`, `SameSite=Lax`, `Path=/`, TTL de 12 h, token aleatorio de 32 bytes
  almacenado como hash SHA-256 en `server/data/auth.json`.
- **Contraseñas**: hash `scrypt` con salt único por usuario; mínimo 8 caracteres. Cada usuario puede cambiar su propia
  contraseña desde el menú de cuenta (se renuevan sus sesiones).
- **Autorización en servidor**: cada endpoint del BFF valida el permiso requerido (403 con permiso faltante). El frontend
  oculta navegación, botones y acciones no permitidas y muestra una vista de «Sin acceso» si se navega a una ruta protegida.
- **Datos de contacto premium**: sin `contacts.view` el BFF redacta `email`, `telefonos`, `direccion` y `contacto`. Con el
  permiso, los campos siguen bloqueados hasta que el usuario los revele con créditos; las respuestas incluyen
  `locked_fields` para que la interfaz muestre el costo y el botón de revelado. Los endpoints de administración no se redactan.
- **Protecciones**: no se puede eliminar ni desactivar al último superadministrador activo, ni eliminar la propia cuenta,
  ni modificar el rol Superadministrador.
- **Auditoría**: se registran los últimos 500 eventos (inicios/cierres de sesión, intentos fallidos, cambios de contraseña,
  altas/bajas/ediciones de usuarios y cambios de permisos de roles) visibles en **Administración → Actividad**.
- **Workspace compartido**: listas, watchlist y reglas son del espacio de trabajo de la organización. El BFF solo devuelve
  las secciones para las que el usuario tiene permiso de lectura.

### Cuentas de demostración

Se crean automáticamente al primer arranque (si `server/data/auth.json` no existe):

| Rol | Nombre | Email | Contraseña |
|---|---|---|---|
| Superadministrador | Sofía Ramírez | `admin@atlas.local` | `AtlasAdmin#2026` |
| Gerente | Carlos Mendoza | `gerente@atlas.local` | `AtlasDemo#2026` |
| Supervisor de ventas | Laura Gómez | `supervisor@atlas.local` | `AtlasDemo#2026` |
| Vendedor | Diego Pérez | `vendedor@atlas.local` | `AtlasDemo#2026` |

En la pantalla de inicio de sesión puedes pulsar una cuenta demo para cargar sus credenciales. Todas las cuentas demo
pertenecen a la organización inicial **Droguería Vitalclinic** (`tnt_default`), con una licencia manual de 10 usuarios,
80 créditos diarios por usuario y datos desbloqueados compartidos para todo el equipo. Para restablecer el estado inicial de
usuarios, roles, licencias, créditos, CRM, campo, organizaciones, integración ERP y auditoría: detén el servidor,
elimina `server/data/auth.json`, `server/data/commerce.json`, `server/data/crm.json`, `server/data/field.json`,
`server/data/erp.json`, `server/data/tenants.json`, `server/data/api_keys.json`, `server/data/ai_usage.json`,
`server/data/ai_chats.json`, `server/data/notifications.json`, `server/data/webhooks.json`,
`server/data/mail_outbox.json` y `server/data/.integration-secret` (junto con la carpeta `server/data/uploads/`), y vuelve a
iniciarlo. La cartera de cada vendedor se arma con las oportunidades del CRM asignadas a
su usuario, las listas compartidas, sus rutas y sus visitas. El snapshot ERP de demostración se regenera automáticamente al
primer acceso.

### Filtro maestro de catálogo configurable

El superadministrador puede gestionar **Administración → Filtro maestro** para ocultar entidades que no representan una realidad
comercial del mercado (por ejemplo entidades gubernamentales o programas como JIPANA/CONSALUD):

- Interruptor global activado por defecto.
- **Tipos de entidad excluidos** con conteos y buscador; por defecto incluye entes gubernamentales, programas, red pública
  primaria y ambulatoria (`Consultorio Popular Tipo I/II/III`, `Consultorio Odontológico Popular`, `ASIC`, `CDI`,
  `Ambulatorio Urbano`/`IVSS`, `Hospital IVSS Tipo I–IV`, `Barrio Adentro`), despachos oficiales, centros de vacunación,
  centros de acopio, ópticas populares y salas de rehabilitación integral pública.
- **Palabras clave por razón social** (sin distinguir mayúsculas ni acentos); por defecto `JIPANA`, `CONSALUD`,
  ministerios, alcaldías, gobernaciones, gobierno, `IVSS`/`I.V.S.S`, `MPPS`, `MPPPS`, `INSALUD`, `IPASME`, `Barrio Adentro`,
  `0800SALUDYA`, `Clínica Popular`, misiones sociales, hospitales/ambulatorios militares, organismos de seguridad y empresas
  estatales, además de `PDVSA`, `CORPOELEC`, `CANTV` y `VENALUM`.
- **Códigos de entidad excluidos** para ocultar registros puntuales.
- Vista previa de entidades ocultas y conteo por tipo; cambios auditados como `catalog_filter.update`.
- El filtro se aplica a búsquedas del Directorio, facetas, resumen de mercado, conteos y rankings del catálogo, detección de
  ubicaciones, fichas de entidad, visitadores médicos, API v1 y contexto del asistente IA. No modifica el catálogo original
  del proveedor ni los datos del ERP de las organizaciones.

### Multi-tenant por droguería

- **Organizaciones**: cada droguería es un tenant (`server/data/tenants.json`). Los usuarios llevan `tenantId` y solo ven
  usuarios, licencia (cantidad de usuarios y créditos diarios por usuario), créditos consumidos y configuración ERP de su
  organización. El superadministrador crea y edita organizaciones desde **Administración → Organizaciones** (`POST /api/admin/tenants` y `PATCH /api/admin/tenants/:id` con nombre, slug, estado, `maxUsers`, `dailyCreditsPerUser` y carrito opcional), y desde ahí crea el **Gerente**, **Supervisor** y **Vendedores** de cada organización (la pestaña **Usuarios** incluye un selector de organización para el superadmin). También puede ajustar la licencia desde **Licencias y créditos**. Las rutas administrativas aceptan `tenantId` por query/body solo para superadmin; cualquier otro rol que intente apuntar a otra organización recibe `403`.
- **Aislamiento ERP**: cada tenant tiene su propio bloque en `server/data/erp.json`: `settings` (droguería origen,
  snapshot, metadatos y hash de clave de integración), `snapshot` normalizado y `connections` por conector. Las credenciales
  de cada conector se cifran con AES-256-GCM usando `INTEGRATION_SECRET` (variable de entorno) o una clave local de 32 bytes
  en `server/data/.integration-secret`; nunca se devuelven al navegador ni se guardan en claro.
- **Aislamiento de créditos**: `server/data/commerce.json` mantiene por organización el registro de datos desbloqueados,
  contadores diarios, consumo diario por usuario (`dailyByUser`) y salvaguardas; las transacciones llevan `tenantId`. Los
  movimientos de una droguería no alteran los créditos ni los datos de otra.
- **Claves push por tenant**: `POST /api/integrations/erp/snapshot` busca la clave `upd_erp_…` entre todas las
  organizaciones, resuelve su tenant y guarda el snapshot solo allí. La clave se guarda como hash SHA-256 y se muestra una
  única vez.

---

## CRM para fuerzas de ventas en campo

El módulo **CRM de ventas** (`/crm`) está pensado para vendedores que trabajan en la calle y para sus supervisores:

- **Pipeline Kanban**: etapas Prospección → Contactado → Calificado → Propuesta → Negociación → Ganado / Perdido. Las
  tarjetas se arrastran entre columnas o se editan desde el panel lateral; muestran monto, probabilidad, prioridad,
  responsable, cierre esperado y la próxima actividad pendiente (resaltada si está atrasada).
- **Oportunidades**: monto estimado, probabilidad, prioridad, fecha de cierre, productos de interés, notas, motivo de
  pérdida y responsable. Los vendedores solo ven y editan su propia cartera; quienes tienen `crm.view_all` (Gerente,
  Supervisor) ven todo el equipo, filtran por responsable y pueden reasignar oportunidades y actividades.
- **Agenda / Mi día**: navegación por día con actividades atrasadas, del día seleccionado, próximos 7 días y futuras.
  Tipos: visita presencial, llamada, WhatsApp, correo, seguimiento y nota. Permite completar una actividad registrando su
  resultado, reprogramarla, editarla o eliminarla. En móvil las tarjetas se apilan y las acciones quedan accesibles.
- **Actividades**: historial filtrable por texto, estado, tipo y responsable, con resultados registrados.
- **Rendimiento**: pipeline abierto, pronóstico ponderado, ventas ganadas, tasa de conversión, ticket promedio, esfuerzo
  del equipo (visitas, actividades completadas, pendientes y atrasadas), embudo por etapa y ranking por responsable.
- **Panel lateral de oportunidad**: ficha de la empresa, contacto premium con botones de **revelar con créditos** y enlaces
  directos `tel:`, `mailto:` y WhatsApp cuando el dato está desbloqueado; formulario completo de la oportunidad e historial
  de actividades.
- **Listas**: se conserva la gestión de listas de prospección integrada como pestaña del CRM (`/crm?tab=listas`).
- **Integración con la ficha 360**: botón «Añadir a CRM» que abre la creación de oportunidad con la empresa precargada.
- **Visibilidad por rol**: sin `crm.view_all`, el backend filtra oportunidades y actividades al usuario autenticado; con
  `crm.view_all` se habilita la vista de equipo y la reasignación.

## Ruta de campo offline-first (vendedores B2B en Venezuela)

El módulo **Ruta de campo** (`/campo`) está diseñado para vendedores B2B de calle en Venezuela (distribuidoras, consumo
masivo, repuestos, insumos y mayoristas) que necesitan autonomía total sin internet, control estricto de cobranza
multimoneda y visibilidad en tiempo real del crédito e inventario. Requiere los permisos `field.view`, `field.manage` y
`field.supervise` según el alcance.

### 1. Operación offline real

- **Cartera descargada en el dispositivo**: «Descargar cartera offline» trae clientes de la cartera (RIF, dirección
  operativa, zona, datos de contacto según créditos, historial de visitas, últimos resultados, notas y próximo paso,
  crédito, último cobro), rutero, prospectos, visitas, cobros, inventario y configuración. Se guarda cifrada en
  **IndexedDB** (`atlas-field`, almacenes `kv` y `queue`) y se muestra de inmediato aunque no haya señal.
- **Cola cifrada inteligente**: cada visita, prospecto, foto, nota de voz, cobro y ruta creada sin conexión se encola
  cifrada con **AES-GCM 256 (WebCrypto)**; si el contexto no es seguro (sin HTTPS/localhost) se degrada a base64 marcado
  y la interfaz lo advierte. La sincronización envía lotes a `POST /api/field/sync`, es **idempotente por identificador**
  (reintentar no duplica) y procesa resultados ítem por ítem: los exitosos salen de la cola, los fallidos quedan con su
  error visible y pueden reintentarse o descartarse. Se dispara al recuperar señal, al guardar con conexión, cada ~35 s en
  segundo plano si hay cola y al volver a la pestaña.
- **Ahorro de datos y batería**: las fotos se comprimen en el dispositivo con `<canvas>` (máximo 1024 px / ~340 KB en
  equipos normales; 800 px / ~210 KB con calidad reducida en gama baja detectada por `deviceMemory`, núcleos,
  `saveData` o red 2G/3G), con reducción iterativa de calidad y peso original vs. final visible. Las notas de voz usan
  `MediaRecorder` a 32 kbps y máximo 15 s. Los lotes de adjuntos se limitan a 8 fotos para respetar el cuerpo máximo del
  BFF (6 MB).
- **PWA**: `public/manifest.webmanifest` (instalable, atajos a Rutero/Cobranza/Prospectos) y `public/sw.js` (caché del
  shell `/`, `index.html`, assets y fuentes; navegación network-first con respaldo offline; las llamadas `/api/*` nunca se
  cachean). El service worker solo se registra en producción.
- **Geolocalización y GPS**: el check-in/out usa `navigator.geolocation` de alta precisión. Si el GPS falla en un cliente
  con coordenadas registradas puede usarse la referencia del local; la primera visita sin referencia fija la ubicación
  del check-in como coordenada del cliente.

### 2. Planificación y ejecución de rutas

- **Rutero diario/semanal**: navegación por fecha, progreso visitadas/planificadas por ruta y planificación en dos modos:
  - **Automática**: selecciona clientes sin visita en los últimos N días (por defecto 21, configurable 7–180), filtro
    opcional por zona, orden por antigüedad de visita y hasta 40 paradas; funciona en servidor con conexión o se calcula
    en el dispositivo y se encola sin conexión. Un supervisor puede planificar la ruta de otro vendedor con conexión.
  - **Manual**: búsqueda/filtro de clientes, selección múltiple y orden editable de paradas; también funciona sin
    conexión (la ruta se encola y se sincroniza con los mismos identificadores de parada).
- **Navegación**: enlaces directos por parada a **Google Maps** y **Waze** usando coordenadas si existen o la dirección/
  zona como búsqueda. Reordenar (subir/bajar) y eliminar rutas requiere conexión.
- **Prospectos en calle**: alta rápida con nombre, RIF, teléfono, dirección, zona, GPS (captura o coordenadas manuales),
  foto de fachada comprimida y notas. Queda disponible offline con miniatura local, estado de sincronización y acción
  inmediata para visitarlo.

### 3. Control y auditoría de visitas (check-in / check-out)

- **Geocerca verificada**: al hacer check-in se calcula la distancia Haversine contra la referencia del cliente y se
  alerta si supera el radio configurado (20–2000 m, por defecto 120 m, ajustable por un supervisor). La visita se guarda
  igualmente pero queda marcada con alerta de geocerca para supervisión. El check-out registra coordenadas y calcula la
  duración de gestión; si el GPS falla se permite reintentar o guardar sin check-out de forma explícita.
- **Resultado obligatorio**: al cerrar la visita se exige estatus **Visita efectiva** (pedido por otro canal, cotización,
  cobranza, fidelización u otra gestión) o **No venta / Sin gestión** (local cerrado, encargado ausente, exceso de
  inventario, falta de liquidez, compra a la competencia u otro), con motivos predefinidos.
- **Evidencia rápida**: hasta 2 fotos comprimidas por visita, nota de voz opcional de hasta 15 s, notas y próximo paso.
  La visita queda asociada a la parada de la ruta (se marca visitada) y al historial del cliente.
- **Cobranza multimoneda en la visita**: opcionalmente se registra un cobro en **USD, bolívares o mixto** con método
  (efectivo USD, Zelle, efectivo Bs, Pago Móvil, transferencia, punto de venta o mixto), tasa Bs/USD obligatoria cuando hay
  bolívares, referencia y nota; se calcula el equivalente en USD y puede imputarse al saldo de crédito del cliente. La
  última tasa usada se propone en el siguiente cobro.
- **Cobranza independiente**: pestaña **Cobranza** con KPIs (equivalente USD, cobrado en divisas, cobrado en Bs, pendientes
  de sincronizar), registro de cobros sin visita y tabla de cobros con estado de sincronización.
- **Crédito e inventario en tiempo real**: en la cartera y en el modal de visita se muestran cupo, saldo, disponible,
  vencimiento y estado del crédito (`sin crédito`, `al día`, `por vencer`, `vencido`, `excedido`), además de la
  disponibilidad del inventario y alertas de stock bajo. Las líneas de crédito y el inventario se ajustan desde la
  interfaz (`PATCH /api/field/credit/:cod`, `PATCH /api/field/inventory/:sku`, permiso `field.supervise`); los cobros
  aplicados al crédito reducen el saldo al sincronizarse.

### 4. Supervisión y métricas para gerencia

La pestaña **Supervisión** (permiso `field.supervise`) ofrece filtros por rango de fechas y vendedor, y muestra:

- **KPIs**: cumplimiento de ruta (paradas visitadas/planificadas), visitas efectivas vs. sin gestión, tiempo promedio de
  gestión y de traslado entre visitas, cobertura de cartera (% visitada en 21 días), clientes sin visita 21+ días,
  cobranza del período y saldo de crédito vencido/excedido.
- **Cumplimiento por vendedor y por día**: tabla con rutas, paradas planificadas/visitadas, porcentaje con barra, visitas,
  efectivas, sin gestión, tiempos promedio, alertas de geocerca, cobrado equivalente y clientes sin visita reciente.
- **Mapa de calor y cobertura**: SVG interactivo (tooltips por cliente) de clientes geolocalizados coloreado por
  antigüedad de la última visita (≤7, 8–14, 15–21, >21 días o sin visita), con anillo para alertas de geocerca y crédito
  vencido/excedido; resumen de cobertura por zona con clientes atendidos en 21 días y críticos.
- **Clientes sin visita reciente** (buscables) y **visitas recientes** con resultado, duración, alerta de geocerca, notas,
  próximo paso y evidencias (fotos y notas de voz servidas solo tras autenticación y autorización).
- **Crédito e inventario**: cartera de crédito con saldos/vencimientos/estados, cuentas en riesgo y SKUs con stock bajo o
  valorización del inventario disponible. La última descarga del tablero queda cacheada cifrada para consulta sin señal.
- **Configuración de geocerca**: radio en metros (20–2000) aplicable a nuevas visitas; los cambios quedan auditados.

### 5. API de Ruta de campo

| Método | Ruta | Uso |
|---|---|---|
| `GET` | `/api/field/bootstrap` | Cartera, rutas, prospectos, visitas, cobros, inventario, crédito y configuración del usuario (o de otro vendedor si un supervisor envía `ownerId`). |
| `POST` | `/api/field/sync` | Sincronización idempotente por lotes de rutas, adjuntos, prospectos, visitas y cobros (rate limit 30/min). |
| `POST/PATCH/DELETE` | `/api/field/routes[/:id]` | Crear, actualizar (paradas/orden/responsable) y eliminar rutas (`field.manage`). |
| `POST` | `/api/field/routes/auto` | Planificación automática por días sin visita, zona y límite. |
| `POST/PATCH` | `/api/field/prospects[/:id]` | Alta y edición de prospectos de calle. |
| `POST` | `/api/field/visits` | Registro directo de visita con check-in/out, geocerca, evidencias y cobro opcional. |
| `GET` | `/api/field/photos/:id` | Descarga autenticada de evidencias (el vendedor solo las propias; supervisión accede a las del equipo). |
| `GET` | `/api/field/supervision` | Tablero de supervisión por rango de fechas y vendedor (`field.supervise`). |
| `PATCH` | `/api/field/settings` | Radio de geocerca (`field.supervise`). |
| `PATCH` | `/api/field/credit/:cod` | Cupo, saldo, vencimiento y notas de crédito de un cliente (`field.supervise`). |
| `PATCH` | `/api/field/inventory/:sku` | Stock, reservado y precio USD de un producto (`field.supervise`). |

> **Nota de despliegue**: WebCrypto, geolocalización y service workers requieren contexto seguro (`https://` o
> `http://localhost`). En producción sirve la aplicación por HTTPS para habilitar el cifrado local y la instalación PWA.

## Kit comercial opcional y herramientas para la fuerza de ventas

Updata sigue siendo una plataforma de inteligencia y apoyo comercial: **no reemplaza el ERP del cliente ni escribe en él**.
Los módulos locales funcionan aunque la organización no tenga un ERP conectado.

- **Carrito opcional por organización**: el superadministrador activa o desactiva «Carrito de pedidos y cotizaciones» desde Administración → Licencias y créditos. Si está apagado, el módulo no aparece en menús, rutas, timeline, metas ni asistente; sus endpoints responden 404 y no se muestra ningún aviso o espacio reservado.
- **Documentos locales** (`/pedidos`): cotizaciones y pedidos con líneas, descuento, totales, datos del cliente (catálogo local o cliente manual), catálogo local de inventario, escáner de código de barras/RIF con `BarcodeDetector`, firma táctil, PDF imprimible, compartir por WhatsApp, estados (borrador, enviada, confirmada, cumplida, cancelada), cola offline cifrada y sincronización idempotente.
- **Metas y comisiones** (CRM → Metas): metas mensuales por vendedor, comisión porcentual, bono por cumplimiento y ranking. La base local usa pedidos locales confirmados cuando existen; si no, oportunidades ganadas del CRM. Es una estimación comercial, no nómina.
- **Historial 360 unificado**: el detalle de oportunidad y la ficha de empresa muestran una línea de tiempo combinada con oportunidades, actividades CRM, visitas de campo (una visita crea automáticamente una actividad completada en CRM), cobros de campo, documentos locales y, si existe ERP conectado, pedidos/facturas/cobros del ERP en modo solo lectura.
- **Ruteo inteligente y mapa**: la ruta automática prioriza cartera vencida/excedida, oportunidades abiertas y días sin visita, y ordena las paradas por cercanía GPS; el rutero muestra mapa SVG, ETA acumulado, distancia y clientes cercanos a la ruta.
- **Productividad móvil**: dictado por voz (Web Speech API cuando está disponible), fotos con sello de cliente/fecha, firma del cliente adjunta como evidencia, notas de voz de hasta 30 s, importación CSV de prospectos y catálogo local, plantillas de WhatsApp en CRM, descarga `.ics` de actividades y PDF local de documentos.
- **Notificaciones y coaching**: alertas por geocerca de visitas, comentarios de supervisión notificados al vendedor, cambios de estado de documentos locales notificados al vendedor, recordatorios diarios de agenda/atrasos por el programador y campana/push existente. El vendedor recibe un contexto propio en el asistente IA (agenda, cartera en riesgo, ruta, meta y cobranza propia) sin exponer cifras globales.

## Inteligencia de negocios (solo administrador)

Módulo ejecutivo en `/inteligencia-negocio`, protegido por el permiso `admin.bi.view` (asignado al superadministrador; no visible para gerente, supervisor ni vendedores):

- **Resumen ejecutivo**: KPIs del período, insights automáticos con tono positivo/negativo/alerta y gráfica histórica de envíos, unidades o entidades activas.
- **Mercado nacional**: serie mensual completa del rango, variación mes a mes, estacionalidad por mes calendario, tabla histórica y volúmenes totales de la fuente.
- **Actores y productos**: top 20 proveedores, top 20 destinos, top 20 productos por unidades y mezcla por categorías.
- **Riesgo y competencia**: distribución de scores/tiers para proveedores y compradores, resiliencia (HHI, dependencia crítica), nodos críticos y monopolio/dependencia por estado.
- **Territorio y catálogo**: participación por estado, HHI geográfico, composición del catálogo visible, cobertura por estado/ciudad y efecto del filtro maestro.
- **Datos y metodología**: cobertura, backfill, watermark, último refresco, distribución de estatus y tipos de entidad, notas metodológicas y trazabilidad.
- **Rangos**: 6M, 12M, 24M, histórico completo o rango personalizado `desde`/`hasta`; exportación CSV de la serie mensual.
- **API**: `GET /api/bi/overview?meses=24` · `?rango=historico` · `?desde=YYYY-MM-DD&hasta=YYYY-MM-DD` (permiso `admin.bi.view`).
- Los datos de mercado se cachean y se agregan en el servidor; respeta el filtro maestro de entidades para la sección de catálogo.

## Monitor de productos (`/monitor-productos`)

Módulo nativo de inteligencia de productos y canales, protegido por el permiso `products.view` (incluido por defecto en superadministrador, gerente y supervisor; configurable en Administración → Roles). Se alimenta del **snapshot ERP de la organización** (datos reales sincronizados o snapshot demo local claramente identificado) y complementa el resumen con el contexto de productos de mayor movimiento del mercado SICM.

- **Resumen**: KPIs de ventas, unidades, clientes, margen, valor de inventario, quiebres/riesgo, exceso y venta en riesgo a 7 días; insights automáticos; evolución mensual de ventas; top productos, canales y clientes; alertas de inventario; próximos vencimientos; alertas de precio/descuentos y top productos del mercado.
- **Comparador de precios**: matriz producto × canal/plaza con precio de lista, promedio ponderado, mínimo/máximo por plaza, dispersión, unidades y ventas; filtros por búsqueda, categoría, laboratorio y canal; orden por columnas y paginación.
- **Histórico**: evolución de precio promedio y unidades por fecha para un producto, comparando canales/plazas, con selector de rango (30/90/180/365 días).
- **Inventario y cobertura**: stock disponible, venta media diaria (últimos 30 días), cobertura en días, estados (sin stock, riesgo ≤ 7 días, normal, exceso ≥ 60 días, sin venta), bajo mínimo, valor de inventario, próximo vencimiento y venta en riesgo estimada.
- **Alertas de precio**: cambios porcentuales del precio realizado por producto y canal frente al precio anterior, con umbral configurable y resumen de subidas/bajadas.
- **Monitor de ventas**: serie mensual, variación vs período anterior equivalente, top productos, laboratorios, categorías, presentaciones y canales; métrica USD o unidades; filtros por canal, categoría y laboratorio.
- **Ventas diarias**: granularidad día/semana/mes, gráfica apilada por canal con promedio móvil de 7 días, totales del rango, mejor período, canal líder, participación por estado/plaza y ranking de clientes/tiendas con sparkline y búsqueda.
- **Scorecard de canales**: participación, crecimiento vs período anterior, clientes activos, pedidos, SKUs y ticket promedio por canal/plaza, con gráficas y tabla.
- **Descuentos**: líneas de pedido con precio unitario por debajo del precio de lista según umbral, con ahorro otorgado y detalle por producto/cliente/canal.
- **API**: `GET /api/product-monitor/summary`, `/prices`, `/history`, `/inventory`, `/price-alerts`, `/sales`, `/daily-sales`, `/scorecard` y `/discounts` (permiso `products.view`).
- **Limitaciones**: los precios y el inventario corresponden a la operación de la organización en el snapshot ERP (no a precios de competidores); el snapshot demo se muestra claramente señalizado y se reemplaza al conectar el ERP. El contexto de mercado proviene de la analítica de envíos SICM disponible en Updata.

## Inteligencia de farmacias y tablero gerencial (droguerías)

En Venezuela la **droguería** es el distribuidor mayorista que compra a laboratorios/importadores y vende a farmacias, clínicas
y ambulatorios. Sobre esa base se añadieron dos módulos que consumen la analítica de mercado y un **snapshot normalizado del
ERP** de la droguería. Los módulos transaccionales del ERP (pedidos, cuentas por cobrar, inventario) no se reimplementan:
se integran por API y alimentan la inteligencia y el tablero.

### Inteligencia de farmacias (`/drogueria`)

- **Origen configurable**: la droguería se selecciona desde Administración → Integraciones ERP (por defecto `DROGUERIA
  VITALCLINIC C.A.`, código `32330`, con datos de mercado disponibles). El origen se usa para consultar oportunidades,
  share of wallet, churn y cross-sell.
- **Farmacias objetivo**: oportunidades de la misma zona sin relación reciente, enriquecidas con tipo de entidad, prioridad
  calculada (actividad de mercado + dispersión de proveedores), búsqueda, filtro por zona/prioridad, chips de zonas con más
  oportunidad y opción de incluir otros negocios. Acciones por fila: watchlist, listas, crear oportunidad en CRM y ficha 360.
- **Share of wallet**: clientes de la droguería ordenados por **brecha de unidades** (unidades totales del cliente menos las
  despachadas por la droguería), con tier, participación, proveedores, última compra, filtros por tier y búsqueda. Marca qué
  clientes ya están en la cartera del ERP y su vendedor.
- **Ventas cruzadas**: productos que ya compran las farmacias de la cartera y que la droguería aún no despacha, con unidades
  potenciales, farmacias compradoras y acción de copiar producto para campañas.
- **Recuperar clientes**: farmacias con señales de inactividad (riesgo alto/medio/bajo, días sin compra, unidades previas,
  última compra), con filtros y acciones para contacto comercial.
- **Sugerencias priorizadas**: bloque «Qué hacer con estos datos» que resume las acciones más rentables del momento.

### Tablero gerencial (`/gerencia`)

Requiere `crm.view_all` (Gerente, Supervisor y Superadministrador). Filtros por rango de fechas (últimos 7/30/90 días o
personalizado, máximo 180 días) y ofrece:

- **KPIs**: ventas del período, pedidos y unidades, ticket promedio, cobranza, cartera total y vencida, facturas abiertas y
  vencidas, farmacias activas/totales y en riesgo, clientes nuevos, DSO aproximado, valor de inventario disponible, SKU con
  stock bajo y unidades próximas a vencer.
- **Serie diaria** de ventas vs. cobranza (USD) con tooltips, más pedidos por estado.
- **Cartera por vencimiento**: corriente, 1–30, 31–60, 61–90 y +90 días, con montos y número de facturas.
- **Alertas accionables**: cartera vencida por cliente, farmacias a reactivar, stock bajo, lotes próximos a vencer y pedidos
  pendientes de entrega/facturación, con severidad y enlaces a ficha, CRM o inventario.
- **Rendimiento por vendedor y por zona**, **top productos** por ingresos y **principales farmacias** con cartera vencida.
- **Inventario y vencimientos** con disponibilidad, mínimo, próximo vencimiento y valor.
- **Operación de campo y CRM**: visitas, efectivas, cumplimiento de ruta, cobranza de campo, alertas de geocerca y pipeline
  abierto/ganado, combinando el snapshot ERP con la actividad registrada en Updata.
- Si no hay snapshot real, usa un **snapshot de demostración** generado localmente y lo indica claramente en pantalla.

### Integración ERP multi-tenant y conectores nativos

Cada organización configura su propio ERP desde **Administración → Integraciones ERP**. La interfaz permite cambiar de
organización (superadmin), crear una nueva, guardar credenciales cifradas, probar la conexión y sincronizar el snapshot sin
escribir código. Hay siete conectores nativos: Odoo, WooCommerce, Magento, ERPNext, Dolibarr, **SAP Business One** y
**SAP S/4HANA**. Para SAP ECC / SAP ERP clásico (sin Service Layer ni OData expuesto) se recomienda usar el endpoint push
de snapshot o un middleware SAP PI/PO, SAP Integration Suite o RFC/IDoc que traduzca los documentos al contrato normalizado.

| Conector | Autenticación | Datos sincronizados |
|---|---|---|
| **Odoo** (Community / Enterprise) | JSON-RPC `common.authenticate` + `execute_kw` con base de datos, usuario y API Key | Contactos (`res.partner`), productos (`product.product`), pedidos de venta y líneas (`sale.order`), facturas/CxC (`account.move`), cobros (`account.payment`) e inventario (`stock.quant`) |
| **WooCommerce** | REST API v3 `/wp-json/wc/v3` con Consumer Key + Secret (Basic Auth) | Clientes, productos, pedidos con líneas, cuentas por cobrar de pedidos pendientes, cobros de pedidos pagados y stock por producto |
| **Magento 2 / Adobe Commerce** | REST `/rest/V1` con token Bearer | Clientes, productos, pedidos, cobros/CxC derivados del estado de pago e inventario MSI (`inventory/source-items`, con respaldo en `stock_item`) |
| **ERPNext / Frappe** | REST `/api/resource` con `Authorization: token api_key:api_secret` | Clientes, artículos, órdenes de venta con líneas, facturas de venta/CxC, pagos (`Payment Entry`) y existencias por almacén (`Bin`) |
| **Dolibarr** | REST `/api/index.php` con encabezado `DOLAPIKEY` | Terceros/clientes, productos, últimos 300 pedidos con detalle de líneas, últimas 300 facturas (CxC/cobros) y stock disponible |
| **SAP Business One** | Service Layer `/b1s/v1` con sesión `POST /Login` (CompanyDB + usuario + contraseña; cookie `B1SESSION`) | Socios de negocio cliente, artículos con precios e inventario por almacén, pedidos de venta con líneas, facturas/CxC (`DocTotal`/`PaidToDate`) y cobros (`IncomingPayments`) |
| **SAP S/4HANA / Cloud** | OData V2/V4 con **Basic** (usuario de comunicación) u **OAuth 2.0** (client credentials) | Socios de negocio y direcciones, productos con lista de precios, pedidos de venta con ítems, facturación y cartera/cobros desde `API_OPLACCTGDOCITEMCUBE_SRV` (respaldo: documentos de facturación como cartera abierta) |

- **Contrato normalizado** (`server/src/erp.ts`): los conectores traducen el ERP del cliente a `cuentas`, `productos`,
  `pedidos`, `cuentas_por_cobrar`, `cobros` e `inventario`, enlazando clientes con el catálogo por RIF o razón social
  (`matchEntityCode`). El contrato acepta alias en español o inglés, fechas `AAAA-MM-DD` o ISO y valida tamaños máximos y
  códigos únicos de cliente. La moneda de trabajo es USD.
- **Notas SAP**: SAP Business One usa el Service Layer estándar (funciona con `/b1s/v1` o `/b1s/v2`). SAP S/4HANA usa las
  APIs OData estándar `API_BUSINESS_PARTNER`, `API_PRODUCT_SRV`, `API_SALES_ORDER_SRV`, `API_BILLING_DOCUMENT_SRV` y
  `API_OPLACCTGDOCITEMCUBE_SRV`; el inventario por lote/almacén no se consulta en esta versión para no depender de servicios
  adicionales y puede complementarse con el snapshot push. Los campos de OAuth 2.0 solo se solicitan cuando el método de
  autenticación es `oauth`; con `basic` se solicitan usuario y contraseña.
- **Conexiones por conector**: `GET /api/admin/integrations/erp` devuelve el estado del tenant activo junto con las
  definiciones de conectores y el resumen de conexiones (sin secretos: solo `publicConfig`, campos obligatorios faltantes y
  marcas de credenciales configuradas). `PUT /api/admin/integrations/erp/connections/:connector` guarda configuración y
  secretos (los secretos omitidos o vacíos conservan el valor guardado), `DELETE` elimina la conexión,
  `POST .../connections/:connector/test` valida la conexión y registra el resultado, y `POST .../connections/:connector/sync`
  ejecuta el conector, ingesta el snapshot en el tenant y registra conteos, advertencias y errores. Permisos:
  `admin.integrations.view` / `admin.integrations.manage`.
- **Push universal**: `POST /api/integrations/erp/snapshot` con encabezado `x-integration-key` (o `Authorization: Bearer`)
  y el snapshot JSON. La clave se genera/rota por organización, se guarda solo como hash SHA-256 y se muestra completa una
  única vez; el tenant se deduce de la clave. Límite de 30 sincronizaciones/minuto. Cada envío reemplaza el snapshot anterior
  de esa organización de forma atómica.
- **Pull opcional**: define `ERP_SYNC_URL` (y opcionalmente `ERP_SYNC_TOKEN`) en `server/.env`; el botón «Sincronizar desde
  ERP_SYNC_URL» consulta esa URL con timeout de 25 s, aplica el mismo contrato y guarda el snapshot en la organización activa.
- **Administración general**: `GET/PATCH /api/admin/integrations/erp`, `POST /api/admin/integrations/erp/key`, `/demo` y
  `/pull`. La pestaña **Integraciones ERP** muestra estado, conteos, endpoint, clave, conectores nativos, configuración de la
  droguería origen, ejemplo de snapshot y permite restaurar los datos demo.
- **Persistencia y secretos**: `server/data/erp.json` guarda `tenants[tenantId]` con snapshot, metadatos, conexiones y
  credenciales cifradas; `server/data/tenants.json` las organizaciones; `server/data/.integration-secret` (o
  `INTEGRATION_SECRET`) la clave de cifrado. Nunca se persiste la clave de integración ni las credenciales en claro.
- **Extensible**: el mismo snapshot modela pedidos, CxC/cobros e inventario con lotes; los módulos transaccionales pueden
  conectarse después usando este contrato sin rehacer la capa de datos.

## Explorador comercial, actividad de entidades y visitadores médicos

### Universo comercial del Explorador y del Directorio

El **Explorador de envíos** (`/envios`) y el **Directorio** (`/empresas`) muestran únicamente los tipos de entidad
comerciales autorizados (19 tipos, 21.169 entidades del catálogo):

`Farmacias Comerciales`, `Droguerias`, `Farmacia Comunitaria`, `Centros de Salud`, `Consultorio Popular Tipo I/II/III`,
`Casas Naturistas`, `Persona Natural`, `Farmacias No Registradas en SACS`, `Almacenes`, `Clinicas Privadas`, `Botica`,
`Operador Logistico` (+ variante en revisión), `Distribuidores` (+ variante de reactivos y equipos), `Droguerias en
Revision` y `Medicina Veterinaria`.

- **Explorador**: solo devuelve envíos donde **origen y destino** pertenecen a esos tipos; la tabla muestra el tipo de
  cada extremo. Los filtros se aplican antes de paginar en el cliente y `hasMore` conserva la paginación de la fuente.
- **Directorio**: consulta `/catalog/entities?segmento=comercial` y facetas con `segmento=comercial`, por lo que los
  selectores de tipo/estado y los totales solo reflejan el universo comercial. El resto de buscadores de entidades de la
  app (watchlist, CRM, comparador) sigue usando el catálogo completo.

### Entidad activa / inactiva (regla de 45 días)

- Cada fila del Directorio muestra una insignia **Activa** o **Inactiva** según si la entidad **recibió** actividad
  (rol DESTINO) en los últimos **45 días**.
- El cálculo se hace en `server/src/activity.ts`: consulta la analítica de actividad por lotes de hasta 100 códigos
  visibles en la página (caché 10 min) y evalúa el último mes con recepción. La fuente reporta la actividad por mes: si
  el cierre del último mes con recepción está a 45 días o menos se considera activa; si no hay recepción en la ventana
  reciente o supera los 45 días, queda inactiva.
- Campos añadidos a la respuesta del catálogo: `activa_recepcion`, `ultima_recepcion` (AAAA-MM),
  `dias_sin_recepcion` y `actividad_regla_dias`. Si la fuente falla, la insignia se omite (`null`) sin bloquear el
  Directorio.

### Módulo de visitadores médicos (`/visitadores`)

- **Universo**: los 2.774 visitadores médicos del catálogo (`tipo = Visitadores Medicos`), accesible con permiso
  `opportunities.view`.
- **Ranking**: se consulta la actividad como DESTINO de los últimos 12 meses por lotes de 100 códigos (caché 30 min),
  se ordenan los visitadores con actividad por envíos, unidades y score, y se asigna puesto (#1…); los visitadores sin
  recepción observada se listan al final sin puesto. La vista muestra KPIs (total, cobertura de actividad, envíos,
  unidades, líder), búsqueda, filtros «Todos / Con actividad / Sin actividad» y paginación de 25 filas.
- **Detalle**: puesto y percentil del ranking, tier/score, envíos, unidades, contrapartes, primera/última actividad y
  meses activos. Incluye acciones de watchlist, lista, oportunidad CRM y ficha 360.
- **Relación comercial**: al seleccionar un visitador se consulta el grafo de contrapartes como destino en los últimos
  12 meses y se agrupa en **Droguerías y canal de distribución** (droguerías, distribuidores, operadores logísticos,
  almacenes y centros de distribución) y **Laboratorios y otros** (laboratorios, casas de representación, etc.), con
  envíos, unidades, tipo, estado y enlace a la ficha de cada contraparte. La relación corresponde a actividad
  observada en la ventana consultada.
- **API**: `GET /api/visitadores/ranking` y `GET /api/visitadores/:cod` (rate limit 60–120/min, permiso
  `opportunities.view`).

## Asistente IA económico (OpenRouter) y respaldo local

El **Asistente IA** es un botón flotante en la esquina inferior derecha del panel (visible para usuarios con permiso
`dashboard.view`; en móvil se ubica por encima de la barra de navegación inferior). Al pulsarlo abre un chat superpuesto
sin salir de la pantalla actual, permitiendo hacer preguntas en lenguaje natural sobre la operación de la organización con
respuestas breves basadas en su contexto real y con foco en **bajo costo**:

- **Proveedor**: OpenRouter (`OPENROUTER_API_KEY`) con un modelo económico configurable mediante `OPENROUTER_MODEL`
  (por defecto `google/gemini-2.0-flash-lite-001`; alternativas sugeridas: `openai/gpt-4o-mini`,
  `meta-llama/llama-3.1-8b-instruct`). No se utilizan modelos de última generación ni planes premium.
- **Modos (`AI_MODE`)**: `auto` (usa OpenRouter si hay clave y cae al respaldo local si falla), `local` (siempre
  reglas locales, costo $0) y `openrouter` (exige la clave). Sin `OPENROUTER_API_KEY`, la app funciona en modo local.
- **Contexto permitido**: licencia y créditos diarios de la organización/usuario, tasas BCV y, si el usuario tiene `crm.view_all`, el resumen
  del tablero gerencial (últimos 30 días: KPIs, top clientes/productos/vendedores, stock bajo, vencimientos y alertas).
  Si la pregunta menciona una ciudad o estado del catálogo (por ejemplo Maracaibo o Zulia), se añaden el directorio local
  de esa ubicación y el ranking de actividad de sus farmacias/droguerías; con `crm.view_all` se agregan también los clientes
  y productos vendidos del ERP ubicados allí. Si se menciona una entidad por nombre, se añade su ficha del catálogo con
  actividad como origen y destino. Sin `crm.view_all`, el asistente no recibe ni revela ventas, cartera, clientes ni
  inventario. Nunca se envían credenciales, claves API ni contactos no desbloqueados.
- **Contexto de calidad para modelos pequeños**: los hechos se envían en español legible (no JSON técnico) y, si la pregunta
  menciona un cliente o producto por nombre/código, se buscan coincidencias exactas en el snapshot y se agregan sus cifras
  (ventas del período, pedidos, cartera, stock, vencimientos) aunque no estén en el top del tablero. El prompt exige copiar
  nombres y cifras textualmente, no recalcular ni inventar, y responder exactamente lo preguntado.
- **Cadena de respaldo de modelos**: `OPENROUTER_FALLBACK_MODELS` permite probar modelos económicos alternativos ante
  `429`, `5xx`, timeout o respuesta vacía antes de caer al respaldo local (por ejemplo
  `google/gemini-2.0-flash-lite-001,openai/gpt-4o-mini`). Los errores de credenciales/saldo (`401/402/403`) no reintentan.
- **Recomendación de modelo**: un modelo de 4B parámetros como `google/gemma-3-4b-it` es ultra económico pero puede sonar
  torpe o impreciso; para respuestas más coherentes manteniendo bajo costo se recomienda `google/gemini-2.0-flash-lite-001`
  u `openai/gpt-4o-mini` (ambos de generación anterior, no premium).
- **Control de costos**: `AI_MAX_OUTPUT_TOKENS` (450 por defecto), `AI_TEMPERATURE` (0.2), `AI_MAX_HISTORY_MESSAGES` (6),
  `AI_MAX_QUESTION_CHARS` (1200), cuotas diarias `AI_DAILY_REQUESTS_PER_USER` (40) y `AI_DAILY_REQUESTS_PER_TENANT` (200),
  más el rate limit de 20 consultas/10 min por usuario. El costo estimado se calcula con `AI_INPUT_COST_PER_M` y
  `AI_OUTPUT_COST_PER_M` (o con el `usage.cost` que devuelva OpenRouter) y se acumula por usuario/tenant en
  `server/data/ai_usage.json` (sin guardar el texto de las conversaciones).
- **Respaldo local**: responde con reglas en español sobre licencia, créditos diarios, tasas BCV, ventas, cartera vencida, farmacias
  en riesgo, inventario y vendedores; indica cuando los datos son de demostración. Si OpenRouter falla en modo `auto`,
  devuelve la respuesta local con una nota del incidente (sin costo).
- **Formato de respuestas**: el widget renderiza Markdown básico de forma segura (negritas `**texto**`, cursivas, código en línea, listas y encabezados) sin mostrar los asteriscos ni usar HTML externo.
- **Endpoints web**: `GET /api/ai/status` (proveedor, modelo, límites y consumo del día) y `POST /api/ai/chat`
  (`{ question, history }`). El historial solo acepta mensajes `user`/`assistant` y se recorta en el servidor.

## Seguridad, licencias, webhooks y operación

### Cuentas y seguridad

- **Recuperación de contraseña**: `POST /api/auth/forgot` genera un enlace de un solo uso (30 min) y lo envía por SMTP o lo
  guarda en `server/data/mail_outbox.json`. En desarrollo sin SMTP devuelve `devResetUrl` para poder probar el flujo; en
  producción solo se envía por correo. `POST /api/auth/reset` cambia la contraseña y revoca sesiones activas.
- **Invitaciones**: `POST /api/admin/users/invite` crea el usuario pendiente de activación y envía un enlace (7 días); el
  usuario define su contraseña en `/activar?token=…` (`POST /api/auth/invite/accept`). La UI de Administración → Usuarios
  incluye «Invitar usuario».
- **2FA TOTP**: desde el menú de usuario → «Verificación en dos pasos» se genera una clave para Google Authenticator/Authy,
  se confirma con un código de 6 dígitos y se muestran 10 códigos de recuperación una sola vez. El login devuelve un desafío
  y `POST /api/auth/2fa/verify` valida el código TOTP o un código de recuperación antes de crear la sesión.
- **Bloqueo por intentos**: tras 5 intentos fallidos la cuenta se bloquea 15 minutos (`HTTP 423`).
- **CSRF y cabeceras**: las mutaciones con sesión web validan `Origin`/`Referer` (`ALLOWED_ORIGINS` y `APP_PUBLIC_URL`);
  todas las respuestas llevan CSP, `X-Frame-Options: DENY`, `X-Content-Type-Options`, `Referrer-Policy`,
  `Permissions-Policy` y HSTS en producción.
- **Correo**: configura `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` y `APP_PUBLIC_URL`. Sin SMTP los
  correos quedan en la bandeja local (`server/data/mail_outbox.json`) sin bloquear el flujo.

### Licencias manuales y créditos diarios

- **Sin pasarelas ni mensualidad**: se eliminaron Stripe, el módulo de facturación, las suscripciones, las facturas y los
  cobros automáticos. El pricing se gestiona manualmente mediante licencias por organización.
- **Alta de organización**: `POST /api/admin/tenants` (solo superadministrador) acepta `name`, `slug`, `maxUsers` (entero
  1–500) y `dailyCreditsPerUser` (entero 1–10.000). La UI de **Administración → Integraciones ERP** muestra los campos y el
  indicativo **Sugerido por Updata: 5 usuarios y 50 créditos diarios por usuario**, con botón «Usar sugerido».
- **Ajuste de licencia**: `PATCH /api/admin/tenants/:id/license` actualiza `maxUsers` y/o `dailyCreditsPerUser` (solo
  superadministrador). No permite fijar menos usuarios que los activos actuales.
- **Cupo de usuarios**: las cuentas activas por organización no pueden superar `maxUsers`; la validación se aplica al crear,
  invitar, reactivar o aceptar invitaciones. Los cambios quedan auditados.
- **Créditos diarios por usuario**: cada usuario dispone de su propio máximo diario (`dailyCreditsPerUser`); cada revelación
  descuenta créditos de su consumo del día y los datos desbloqueados quedan compartidos para toda la organización. El consumo
  se renueva automáticamente cada día. `GET /api/admin/credits` muestra licencia, usuarios activos, consumo por usuario,
  tarifas y salvaguardas; `PATCH /api/admin/credits/company` reinicia el consumo diario y
  `PATCH /api/admin/credits/costs` ajusta las tarifas por dato.

### Notificaciones y webhooks

- **Notificaciones** (`/api/notifications`, `read-all`, `/:id/read`): campana en la barra superior con contador, lectura y
  enlaces directos. Se generan por fallos de sincronización ERP, avisos operativos y cobertura analítica parcial (este último
  aviso se crea solo para superadministradores, como máximo una vez al día).
- **Notificaciones Push Web (VAPID)**: la campana permite activar avisos push en el dispositivo; se generan claves VAPID
  automáticamente en `server/data/vapid.json` o se configuran con `VAPID_PUBLIC_KEY`/`VAPID_PRIVATE_KEY`/`VAPID_SUBJECT`.
  Endpoints: `GET /api/push/public-key`, `POST /api/push/subscribe`, `POST /api/push/unsubscribe`. El service worker
  `updata-shell-v8` maneja `push` y `notificationclick`.
- **Webhooks** (`GET/POST /api/admin/webhooks`, `PATCH/DELETE /api/admin/webhooks/:id`, `/:id/test`, `/:id/rotate-secret`):
  suscripción por eventos (`erp.sync.ok`, `erp.sync.error`, `user.invited`, `api_key.created`, `api_key.revoked`),
  secreto cifrado con AES-GCM y mostrado una vez,
  firma HMAC-SHA256 en `X-Updata-Signature`, reintentos (3) y registro de entregas visible en **Administración → API para apps**.
- **OpenAPI**: `GET /api/openapi.json` y visor navegable en `GET /api/docs`.

### Pruebas de humo del asistente IA

- `node scripts/ai-smoke.mjs` ejecuta una batería de preguntas contra el BFF (ranking por ciudad, conteos,
  ventas, clientes, cartera vencida, productos, licencia/créditos, tasas BCV, vencimientos, seguridad y permisos
  por rol). Usa `UPDATA_API_URL` y credenciales demo por defecto; devuelve código de salida 1 si alguna prueba falla.
- Tener en cuenta el rate limit de 20 consultas/10 min por usuario al repetir la batería.
- Durante el desarrollo se validó también el modo local (`AI_MODE=local`) y se ajustaron respuestas para no afirmar
  que falta información de una ubicación cuando el catálogo local sí la contiene.

### Sincronización ERP automática y operación

- **Auto-sync**: `ERP_AUTO_SYNC_MINUTES` (0 = desactivado) y `SCHEDULER_TICK_MS` (60 s por defecto). El programador revisa
  cada tenant y sincroniza los conectores configurados cuyo último intento supere el intervalo; registra fallos en la
  conexión, notifica a los administradores y emite webhooks. También existe `POST /api/admin/integrations/erp/sync-all`.
- **Asistente IA**: historial persistente por usuario/tenant (`GET/DELETE /api/ai/history`), consumo y costo diario por
  organización en `GET /api/admin/ai/usage` y panel de consumo en Administración → API para apps.
- **Salud y contenedores**: `GET /api/health` y `GET /api/meta` (incluye estado de PostgreSQL, Redis, caché L1/L2 y
  telemetría de consultas a la fuente). Incluye `Dockerfile`, `docker-compose.yml` con servicios `updata`, `postgres` y
  `redis` (volúmenes persistentes) y scripts `./scripts/backup.sh` / `./scripts/restore.sh`.
- **PostgreSQL**: define `DATABASE_URL` para activar la persistencia principal (tabla `updata_documents` con una fila JSONB
  por colección). `DB_SAVE_DEBOUNCE_MS` (30 ms por defecto) agrupa escrituras y `DB_POOL_MAX` limita el pool. La conexión se
  valida al arrancar; si falla, se usan los JSON de `server/data`. `./scripts/backup.sh [destino]` respalda los archivos
  de `server/data` y, si `DATABASE_URL` está configurado, genera también un dump de PostgreSQL con `pg_dump`; para restaurar:
  `./scripts/restore.sh <archivo.tar.gz> [dump]`. También puedes respaldar manualmente con `pg_dump "$DATABASE_URL" > updata.sql`.
- **Caché de consultas a la fuente**: cada respuesta de la API de origen se guarda primero en memoria y luego en Redis
  (`REDIS_URL`, claves `updata:source:*` con expiración). Las peticiones concurrentes idénticas se deduplican y los TTLs base
  se ajustan con `CACHE_TTL_MULTIPLIER` (por defecto `2`: estado 2 min, resumen 4 min, overview 10 min, analítica 20 min).
  `GET /api/meta` muestra hits/misses de Redis y de la caché en memoria.
- **Arranque local con Docker**: levanta PostgreSQL/Redis con `docker run` o `docker compose up -d postgres redis` y copia
  `DATABASE_URL`/`REDIS_URL` a `server/.env`. Para el stack completo: `docker compose up -d --build`.
- **Variables de producción**: `APP_PUBLIC_URL`, `COOKIE_SECURE=true`, `TRUST_PROXY=true`, `ALLOWED_ORIGINS`, `DATABASE_URL`,
  `REDIS_URL` y SMTP. Revisa `.env.example` y `server/.env.example`.

---

## App de teléfono (PWA) y API pública v1

### Instalación y experiencia móvil

- **PWA general**: `web/public/manifest.webmanifest` usa `start_url: /`, `display: standalone`, iconos 192/512/maskable y
  atajos de aplicación (Terminal, Directorio, Mi día y Rutero). El service worker `web/public/sw.js` (`updata-shell-v5`)
  cachea el shell y los recursos estáticos; las llamadas `/api/*` siempre van por red (el módulo de campo mantiene su cola
  cifrada en IndexedDB).
- **Instalación**: en Chrome/Edge/Android aparece el botón **Instalar app en tu teléfono** en el menú lateral cuando el
  navegador emite `beforeinstallprompt`; en iPhone/iPad el mismo botón muestra la guía *Safari → Compartir → Añadir a
  pantalla de inicio*. En modo instalado la app se abre a pantalla completa y respeta las safe areas del dispositivo.
- **Navegación móvil**: barra inferior fija (`Inicio`, `Directorio`, `Mi día`, `Ruta`, `Más`) con badges de tareas
  pendientes; `Más` abre el drawer lateral con todas las secciones, tasas BCV, selector de tema e instalación.
- **Ajustes táctiles**: `viewport-fit=cover`, inputs de 16 px en móvil para evitar el zoom de iOS, botones con área táctil
  mínima, overscroll desactivado, aviso de sin conexión, toasts y bandeja de comparación por encima de la barra inferior.
- **Login móvil**: la pantalla de acceso se adapta a una columna, con cuentas demo y selector de tema accesibles.

### API pública v1 (`/api/v1`)

Pensada para que aplicaciones móviles, integradores, Power BI/hojas de cálculo u otros sistemas consuman Updata sin usar la
sesión web. Las claves se gestionan en **Administración → API para apps** (permisos `admin.integrations.view/manage`), se
muestran completas una única vez y se guardan solo como hash SHA-256 en `server/data/api_keys.json`.

- **Autenticación**: `Authorization: Bearer upd_live_…` o `x-api-key: upd_live_…`. Cada clave pertenece a una organización
  (tenant) y solo permite los scopes concedidos. Límite por clave: 180 req/min base, con límites específicos por endpoint
  (por ejemplo 10 revelaciones/min y 30 envíos ERP/min). Errores JSON con `code` (`INVALID_API_KEY`, `INSUFFICIENT_SCOPE`, `RATE_LIMITED`, etc.).
- **Scopes**: `catalog:read`, `contacts:reveal`, `credits:read`, `erp:read`, `erp:write`, `rates:read`.
- **Datos de contacto protegidos**: `/catalog/entities` y las fichas devuelven los campos de contacto solo si la
  organización ya los desbloqueó; el resto queda en `null` con `locked_fields`. Para revelarlos se usa `POST /credits/reveal`,
  que consume los créditos diarios de la clave dentro de la licencia de la organización y queda auditado (`api_key.reveal`).

| Método | Ruta | Scope | Descripción |
|---|---|---|---|
| `GET` | `/api/v1/me` | — | Clave (sin secreto), organización y versión de API. |
| `GET` | `/api/v1/catalog/facets` | `catalog:read` | Facetas de tipos/estados (`segmento=comercial` opcional). |
| `GET` | `/api/v1/catalog/entities` | `catalog:read` | Búsqueda paginada (`q`, `tipo`, `estado`, `segmento`, `page`, `pageSize`, `sort`); consume la cuota diaria de catálogo de la plataforma. |
| `GET` | `/api/v1/catalog/entities/:cod` | `catalog:read` | Ficha de entidad con contactos protegidos. |
| `GET` | `/api/v1/catalog/entities/:cod/intel` | `catalog:read` | Inteligencia de mercado (`meses=1..36`). |
| `GET` | `/api/v1/credits` | `credits:read` | Licencia, créditos diarios por usuario, consumo y movimientos. |
| `POST` | `/api/v1/credits/reveal` | `contacts:reveal` | Revela un contacto (`{ cod_entidad, field }`), cobrando créditos. |
| `GET` | `/api/v1/rates/bcv` | `rates:read` | Tasas oficiales BCV (Dólar y Euro). |
| `GET` | `/api/v1/erp/status` | `erp:read` | Estado del snapshot ERP de la organización y conexiones (sin secretos). |
| `GET` | `/api/v1/erp/snapshot` | `erp:read` | Snapshot normalizado del ERP. |
| `GET` | `/api/v1/erp/dashboard` | `erp:read` | Tablero gerencial (`from`, `to`, máximo 180 días). |
| `POST` | `/api/v1/erp/snapshot` | `erp:write` | Envía/reemplaza el snapshot normalizado del ERP de la organización. |

- **Administración**: `GET/POST /api/admin/api-keys`, `PATCH/DELETE /api/admin/api-keys/:id` y
  `POST /api/admin/api-keys/:id/rotate`. Las operaciones aceptan `tenantId` para superadmin; las claves de otra organización
  no se pueden listar, rotar ni eliminar. Acciones auditadas: `api_key.create`, `api_key.update`, `api_key.rotate`,
  `api_key.delete`, `api_key.reveal`, `api_key.erp_sync`.
- **Ejemplo**:

```bash
curl -H "Authorization: Bearer upd_live_…" \
  "http://localhost:8787/api/v1/catalog/entities?segmento=comercial&page=1&pageSize=10"
```

---

## Licencias manuales, créditos diarios y datos premium

El pricing y las licencias se gestionan **manualmente por el superadministrador**, sin mensualidad automática ni pasarelas de
pago. Cada organización recibe una licencia con dos parámetros:

- **Cantidad de usuarios (`maxUsers`)**: máximo de cuentas activas permitidas (1–500). Se valida al crear, invitar, reactivar
  o aceptar invitaciones; no se puede reducir por debajo de los usuarios activos actuales.
- **Máximo de créditos diarios por usuario (`dailyCreditsPerUser`)**: presupuesto diario individual (1–10.000) para revelar
  datos premium. Se renueva cada día de forma automática. Los campos desbloqueados quedan disponibles para toda la
  organización (cobro único por entidad).

Al crear una organización, la interfaz muestra el indicativo de la plataforma **Sugerido por Updata: 5 usuarios y 50 créditos
diarios por usuario** (botón «Usar sugerido»). El valor por defecto histórico de la organización demo es 10 usuarios y 80
créditos diarios por usuario.

- **Campos premium**: teléfono (`2` créditos), correo (`3`), dirección (`1`), persona de contacto (`2`) y pack de ficha
  completa (`6`, nunca más que la suma de los campos bloqueados). Las tarifas son configurables por un administrador con
  `admin.credits.manage`.
- **Tarifa ×2 para visitadores médicos**: los datos de contacto (`email`, `telefonos`, `direccion`, `contacto` y `pack`) de
  entidades de tipo `Visitadores Medicos` cuestan el doble de la tarifa base (por defecto: correo 6, teléfono 4, dirección 2,
  contacto 4 y ficha completa 12). El backend aplica el multiplicador en `POST /api/credits/reveal` y la interfaz muestra el
  costo efectivo en Directorio, Ficha 360, CRM, Ruta de campo y el módulo de Visitadores médicos.
- **Límites diarios**: cada usuario no puede superar su máximo diario de créditos; la plataforma mantiene además salvaguardas
  diarias de catálogo (20.000 filas), exportación (3.000 filas) y tope de 500 revelaciones por usuario/día.
- **Administración**: `Administración → Licencias y créditos` permite al superadministrador crear/ajustar `maxUsers` y
  `dailyCreditsPerUser` de cualquier organización, y a los administradores con `admin.credits.manage` reiniciar el consumo
  diario y ajustar tarifas por dato. Muestra consumo de hoy por usuario, restante, revelaciones, salvaguardas y movimientos.
  El superadministrador también define la licencia al crear una organización en **Administración → Integraciones ERP**.
- **API**: `GET /api/credits/me`, `POST /api/credits/reveal`, `GET /api/admin/credits`,
  `PATCH /api/admin/credits/company`, `PATCH /api/admin/credits/costs`, `GET/POST /api/admin/tenants` y
  `PATCH /api/admin/tenants/:id/license`. El alta de organización y el ajuste de licencia son exclusivos del superadministrador.

## Salvaguardas anti-scraping y control de exportaciones

Controles implementados en el BFF (además de la autenticación obligatoria y los permisos por rol):

- **PII con costo y límite**: los campos premium nunca salen en las respuestas si no están desbloqueados; cada revelación
  cuesta créditos del máximo diario del usuario y está limitada por minuto (8), por día (tope de 500 revelaciones) y por su
  presupuesto diario de licencia.
- **Cuota diaria de catálogo**: cada búsqueda descuenta filas de la cuota diaria de la plataforma (20.000) y el
  tamaño de página máximo es 100. Un scraping masivo del catálogo agota la cuota y devuelve `429`.
- **Rate limiting por usuario**: 300 peticiones/minuto generales, 45 búsquedas de catálogo/minuto, 90 consultas de
  entidades/minuto, 60 consultas de envíos/minuto, 30 sincronizaciones de campo/minuto, 30 sincronizaciones ERP/minuto, 40 consultas de
  inteligencia de droguería/minuto, 8 revelaciones/minuto, 20 exportaciones/hora y 20 intentos de login cada 10 minutos por IP. Los excesos devuelven `429` con `Retry-After` y se registran en auditoría.
- **Exportaciones controladas**: ningún endpoint devuelve el catálogo completo. Las descargas CSV se generan en el cliente
  solo para la página visible (máx. 200 filas por solicitud), previa autorización del BFF (`POST /api/security/export`),
  con cuota diaria de la plataforma, permiso específico por módulo (`*.export`) y un `trace_id` por exportación que se añade como
  columna `_export_trace` y queda registrado en la auditoría de créditos.
- **Auditoría**: se registran accesos, intentos fallidos, límites excedidos, revelaciones, exportaciones, cambios de
  usuarios/roles/licencias y eventos de CRM relevantes.
- **Límites realistas**: estas medidas disuaden y encarecen el scraping automatizado y la exportación masiva, pero ninguna
  API puede impedir por completo que un usuario autorizado copie manualmente datos o tome capturas. Para datos regulados,
  complementa con acuerdos de uso, rotación de credenciales y revisión periódica de la auditoría.

## Puesta en marcha

Requisitos: Node.js 20+ (probado con Node 22) y npm.

```bash
npm install
```

Configura las credenciales de la fuente en `server/.env` (puedes copiar `.env.example` a `server/.env`):

```env
SOURCE_API_KEY=tu_clave_de_acceso
SOURCE_BASE_URL=https://tu-fuente/api
PORT=8787
CATALOG_TTL_MIN=360
```

> `server/.env` está en `.gitignore`. No subas la clave al repositorio ni la pongas en el frontend.

### Desarrollo

```bash
npm run dev
```

- Frontend (Vite con proxy a `/api`): <http://localhost:5173>
- BFF: <http://localhost:8787>

### Producción local

```bash
npm run build   # compila el frontend en web/dist
npm start       # sirve frontend + API en http://localhost:8787
```

### Scripts

| Script | Descripción |
|---|---|
| `npm run dev` | Levanta BFF (watch) y Vite en paralelo. |
| `npm run build` | Typecheck y build de producción del frontend. |
| `npm start` | Inicia el BFF y sirve `web/dist` si existe. |
| `npm run typecheck` | Verificación de tipos de server y web. |

---

## API del BFF (resumen)

| Método | Ruta | Uso |
|---|---|---|
| `GET` | `/api/health` | Liveness del BFF. |
| `GET` | `/api/meta` | Diagnóstico: configuración, caché, catálogo y upstream. |
| `GET` | `/api/ticker` | Indicadores resumidos para la barra superior. |
| `GET` | `/api/terminal?meses=` · `/api/terminal?desde=&hasta=` · `/api/terminal?rango=historico` | Datos agregados de la terminal (resumen, serie, rankings, cobertura). Acepta ventana relativa en meses, rango histórico por fechas o la serie histórica completa. |
| `GET` | `/api/datos` | Estado del recolector, cobertura, distribuciones y métricas de caché. |
| `GET` | `/api/catalog/facets` | Facetas de tipo/estado y total del catálogo. |
| `GET` | `/api/catalog/entities` | Búsqueda paginada y filtrada del catálogo local (`segmento=comercial` limita a los 19 tipos comerciales; incluye `activa_recepcion`, `ultima_recepcion` y `dias_sin_recepcion`). |
| `GET` | `/api/catalog/lookup?codes=` | Resolución de códigos a entidades. |
| `GET` | `/api/entities/:cod/intel?meses=` | Ficha agregada: entidad, analítica, scores y benchmarks de ambos roles. |
| `GET` | `/api/entities/compare?codes=&meses=` | Comparación de hasta 6 entidades. |
| `GET` | `/api/envios` | Listado de envíos por rango/estatus entre actores comerciales autorizados, con nombres y tipos de origen y destino. |
| `GET` | `/api/envios/:nro` | Trazabilidad completa de un envío. |
| `GET` | `/api/market/*` | Proxy de lectura con caché hacia consultas analíticas (rutas permitidas). |
| `GET/POST/PATCH/DELETE` | `/api/lists`, `/api/watchlist`, `/api/rules` | Persistencia del workspace (listas, pipeline, watchlist, reglas). |
| `GET` | `/api/alerts/evaluate` | Evalúa reglas activas sobre la watchlist y devuelve métricas + alertas (requiere `alerts.view`). |
| `GET` | `/api/credits/me` | Licencia, créditos diarios del usuario, consumo de hoy, tarifas, límites y movimientos. |
| `POST` | `/api/credits/reveal` | Revela un campo premium (`email`, `telefonos`, `direccion`, `contacto` o `pack`) cobrando créditos. |
| `POST` | `/api/security/export` | Autoriza una exportación CSV, valida cuota diaria y devuelve el `traceId`. |
| `GET` | `/api/crm/data` | Oportunidades, actividades, etapas y responsables visibles para el usuario. |
| `POST/PATCH/DELETE` | `/api/crm/deals`, `/api/crm/activities` | Gestión de oportunidades y agenda/actividades del CRM. |
| `GET/POST/PATCH` | `/api/field/bootstrap`, `/api/field/sync`, `/api/field/*` | Operación de campo offline-first: cartera, rutero, visitas, prospectos, evidencias, supervisión, cobranza, crédito e inventario. |
| `GET` | `/api/visitadores/ranking` | Ranking de visitadores médicos por actividad como destino en los últimos 12 meses (`opportunities.view`). |
| `GET` | `/api/visitadores/:cod` | Detalle del visitador: posición, métricas y relación comercial agrupada en canal de distribución y otros. |
| `GET` | `/api/drogueria/intel` | Inteligencia de farmacias: oportunidades priorizadas, share of wallet, cross-sell y clientes en riesgo para la droguería configurada. |
| `GET` | `/api/gerencia/dashboard?from=&to=` | Tablero gerencial: KPIs, serie ventas/cobranza, aging, alertas, vendedores, zonas, productos, clientes, inventario y aporte de campo/CRM (`crm.view_all`). |
| `POST` | `/api/integrations/erp/snapshot` | Ingesta del snapshot normalizado del ERP autenticada con `x-integration-key` o Bearer; la clave resuelve el tenant destino. |
| `GET/PATCH` | `/api/admin/integrations/erp` | Estado de la integración del tenant activo (`tenantId` opcional para superadmin), conteos, origen, conectores disponibles y conexiones. |
| `POST` | `/api/admin/integrations/erp/key`, `/demo`, `/pull` | Generar/rotar clave del tenant, restaurar snapshot demo y sincronizar desde un ERP configurado. |
| `PUT/DELETE` | `/api/admin/integrations/erp/connections/:connector` | Guardar/eliminar configuración y credenciales cifradas de Odoo, WooCommerce, Magento, ERPNext, Dolibarr, SAP Business One o SAP S/4HANA para el tenant activo. |
| `POST` | `/api/admin/integrations/erp/connections/:connector/test`, `/sync` | Probar la conexión guardada o sincronizar el ERP del tenant activo e ingestar su snapshot normalizado. |
| `GET/PATCH` | `/api/admin/catalog-filter` | Consultar y actualizar el filtro maestro de catálogo (tipos, palabras clave y códigos excluidos; solo superadmin para modificar). |
| `GET/POST` | `/api/admin/tenants` | Listar organizaciones (superadmin ve todas) y crear una nueva organización con `maxUsers` y `dailyCreditsPerUser` (solo superadmin). |
| `PATCH` | `/api/admin/tenants/:id` | Editar nombre, slug, estado activo, licencia (`maxUsers`, `dailyCreditsPerUser`) y carrito opcional de una organización (solo superadmin). |
| `PATCH` | `/api/admin/tenants/:id/license` | Ajustar `maxUsers` y `dailyCreditsPerUser` de una organización (solo superadmin). |
| `GET/PATCH` | `/api/admin/credits`, `/api/admin/credits/company`, `/api/admin/credits/costs` | Licencia, consumo diario por usuario, reinicio de consumo y tarifas de datos (`admin.credits.view/manage`). |
| `GET` | `/api/rates/bcv` | Tasas oficiales BCV de Dólar (USD) y Euro (EUR) en bolívares, con caché de 15 minutos y respaldo en disco (`server/data/rates.json`). |
| `GET` | `/api/ai/status` | Estado del asistente: proveedor activo, modelo económico, límites, consumo diario y costo estimado. |
| `POST` | `/api/ai/chat` | Pregunta en lenguaje natural al asistente (OpenRouter económico o respaldo local sin costo). |
| `GET/POST/PATCH/DELETE` | `/api/admin/api-keys`, `/api/admin/api-keys/:id`, `/api/admin/api-keys/:id/rotate` | Gestión de claves de la API pública v1 por organización (`admin.integrations.view/manage`). |
| `*` | `/api/v1/*` | API pública v1 autenticada con `Authorization: Bearer upd_live_…` o `x-api-key`, con scopes por clave y datos aislados por organización. |
| `POST` | `/api/auth/login` | Inicia sesión (o devuelve desafío 2FA) y crea la cookie de sesión. |
| `POST` | `/api/auth/2fa/verify` | Verifica código TOTP o de recuperación y crea la sesión. |
| `POST` | `/api/auth/forgot`, `/auth/reset` | Solicita enlace de recuperación y restablece contraseña con token. |
| `POST` | `/api/auth/invite/accept` | Activa una invitación y define la contraseña. |
| `GET` | `/api/auth/me` | Devuelve el usuario autenticado y sus permisos efectivos. |
| `POST` | `/api/auth/logout` | Cierra la sesión activa. |
| `POST` | `/api/auth/password` | Cambio de contraseña del usuario autenticado. |
| `POST` | `/api/auth/2fa/setup`, `/2fa/enable`, `/2fa/disable` | Configurar, activar o desactivar verificación en dos pasos TOTP. |
| `GET` | `/api/notifications` y `POST /api/notifications/read-all`, `/:id/read` | Centro de notificaciones del usuario. |
| `GET/POST/PATCH/DELETE` | `/api/admin/webhooks`, `/:id/test`, `/:id/rotate-secret` | Webhooks salientes firmados y bitácora de entregas (`admin.integrations.view/manage`). |
| `GET` | `/api/openapi.json`, `/api/docs` | Especificación OpenAPI 3.0 y documentación navegable. |
| `GET/DELETE` | `/api/ai/history`, `/api/admin/ai/usage` | Historial IA del usuario y reporte de consumo/costo por organización. |
| `POST` | `/api/admin/integrations/erp/sync-all` | Sincroniza todos los conectores configurados del tenant activo. |
| `GET/POST/PATCH/DELETE` | `/api/admin/users` | Listado y gestión de usuarios (permisos `admin.users.view` / `admin.users.manage`). |
| `GET/PATCH` | `/api/admin/roles` | Matriz de roles y edición de permisos (`admin.roles.manage`). |
| `GET` | `/api/admin/audit` | Registro de actividad reciente (`admin.audit.view`). |

Parámetros neutros del proxy analítico: `cod_origen`, `cod_destino`, `cod_entidad`, `cod_entidades` (se traducen
internamente a los nombres de la fuente). El frontend nunca envía ni ve la clave.

---

## Seguridad y buenas prácticas

- **Autenticación obligatoria** en el BFF y en la interfaz; contraseñas con `scrypt`, sesiones con cookie `HttpOnly` y
  autorización por permiso en cada endpoint.
- **Clave fuera del navegador**: vive en `server/.env`; el bundle de producción no contiene la clave ni referencias a la
  fuente.
- **Proxy con lista blanca** de rutas analíticas y parámetros validados.
- **Neutralización de vocabulario** en respuestas (incluidos textos metodológicos, avisos y claves JSON).
- **Reintentos seguros**: backoff exponencial con jitter para `429/5xx/timeouts`, respetando `Retry-After`; sin reintentos
  para `400/401/403/404/422`.
- **Concurrencia limitada** y timeouts de 30 s por consulta.
- **Respuestas del BFF** con `Cache-Control: no-store`, `X-Content-Type-Options: nosniff` y `Referrer-Policy: no-referrer`.
- **Datos sensibles**: RIF, teléfonos, emails, contactos y direcciones se muestran solo para gestión comercial interna.
  No publicarlos ni compartirlos; cumplir la normativa de protección de datos aplicable.

---

## Advertencias de interpretación

- La analítica se calcula sobre **meses agregados**. La fuente reporta actualmente el backfill histórico completado
  (cobertura 2015-03 → 2026-12, 132 meses con datos) y la Terminal permite consultar la serie completa o cualquier rango
  `desde`/`hasta`; si en el futuro la fuente vuelve a reportar cobertura parcial, el software no muestra advertencias en la
  interfaz: envía una notificación interna únicamente a los superadministradores (una vez al día) y el detalle técnico
  permanece en el API para diagnóstico.
- **Envíos**, **unidades** y **participación** representan despachos observados en el mercado; no equivalen a ventas al
  consumidor, inventario ni facturación.
- En rankings de producto las unidades de envío no están disponibles: el agregado mensual no conserva envíos únicos por
  producto.
- **Churn y cadencia** son aproximados (unidad mensual), no fechas exactas de compra.
- **Score, tier y señales de volumen** miden actividad observada; no son calificación crediticia ni historial de pagos.
- La **ausencia de relación** en oportunidades no prueba que una farmacia nunca haya sido cliente.
- **HHI y nodos críticos** miden concentración observada, no exclusividad comercial real.

Estas advertencias se muestran también en la interfaz (pantallas Terminal, ficha 360, riesgo y Datos & cobertura).
