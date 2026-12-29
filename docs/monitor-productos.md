# Monitor de productos

Módulo nativo de Updata para analizar precios, inventario, cobertura, ventas y descuentos de la organización a partir del
snapshot ERP, con contexto del mercado farmacéutico nacional (SICM). No depende de servicios de terceros de monitoreo de
precios.

## Arquitectura

- **Backend**: `server/src/productMonitor.ts` calcula todas las métricas sobre el snapshot ERP del tenant
  (`server/src/erp.ts`) y se expone mediante rutas en `server/src/api.ts` bajo `/api/product-monitor/*`.
- **Fuente de datos**: snapshot ERP de la organización (conectores nativos o push universal) o snapshot demo local
  (`source: "demo"`), que la interfaz señaliza con un aviso visible.
- **Contexto de mercado**: el resumen consulta `analytics/overview-details` de la fuente SICM (top productos del mercado)
  mediante la caché del BFF; si la fuente no responde, el resumen sigue funcionando con una advertencia.
- **Frontend**: `/monitor-productos` (`web/src/pages/MonitorProductos.tsx`) con pestañas por consulta (`?tab=`):
  `resumen`, `precios`, `historico`, `inventario`, `alertas-precio`, `ventas`, `ventas-diarias`, `scorecard` y
  `descuentos`. Los componentes de apoyo están en `web/src/components/productMonitor/` y `web/src/pages/monitor/`.
- **Auth**: permiso `products.view` (módulo Inteligencia comercial), asignado por defecto a superadministrador, gerente y
  supervisor; editable desde Administración → Roles y overrides por usuario.

## Endpoints

Todos requieren sesión y permiso `products.view`. Los parámetros de rango aceptan `dias` (o `desde`/`hasta` en
`AAAA-MM-DD`).

| Endpoint | Uso |
|---|---|
| `GET /api/product-monitor/summary?dias=90` | KPIs, insights, top rankings, alertas de inventario, vencimientos y top productos de mercado. |
| `GET /api/product-monitor/prices?dias=90&q=&categoria=&laboratorio=&canal=&sort=&dir=&page=&limit=10` | Comparador de precios por producto y canal/plaza. |
| `GET /api/product-monitor/history?sku=&canal=&dias=90` | Serie histórica de precio promedio y unidades por fecha/producto/canal. |
| `GET /api/product-monitor/inventory?dias=90&estado=&categoria=&laboratorio=&q=` | Semáforo de inventario, cobertura, valor y venta en riesgo. |
| `GET /api/product-monitor/price-alerts?dias=90&umbral=10&canal=&q=` | Cambios de precio realizados por producto y canal. |
| `GET /api/product-monitor/sales?meses=6&metrica=usd\|unidades&canal=&categoria=&laboratorio=` | Monitor mensual de ventas y rankings. |
| `GET /api/product-monitor/daily-sales?dias=90&gran=day\|week\|month&metrica=usd\|unidades&state=` | Serie temporal, promedio móvil, clientes y estados. |
| `GET /api/product-monitor/scorecard?dias=90&canal=` | Scorecard de canales/plazas. |
| `GET /api/product-monitor/discounts?dias=90&umbral=10&canal=&q=` | Descuentos sobre precio de lista y ahorro otorgado. |

## Reglas de cálculo

- **Ventas**: pedidos no anulados/cancelados del snapshot. Las líneas sin producto en catálogo se conservan con nombre de
  línea y categoría/laboratorio genéricos.
- **Precio promedio por canal**: suma de `total_usd` de líneas del producto en el canal dividida entre unidades del canal.
- **Cobertura**: unidades disponibles (stock total − reservado) / venta media diaria de los últimos 30 días.
  - Riesgo: cobertura ≤ 7 días. Exceso: cobertura ≥ 60 días. Sin venta: demanda 0. Sin stock: disponible 0.
  - Venta en riesgo a 7 días: unidades faltantes para cubrir 7 días × precio de lista.
- **Alertas de precio**: precio promedio de la fecha más reciente del producto/canal frente al precio promedio de la
  fecha anterior con valor distinto; se alerta si la variación absoluta ≥ umbral.
- **Descuentos**: `(precio_lista − precio_unitario) / precio_lista × 100` ≥ umbral.
- **Scorecard**: ventas, unidades, pedidos, clientes, SKUs, ticket promedio, participación y variación contra el período
  anterior de igual duración.

## Cómo probar

```bash
npm run typecheck
npm run build
npm test
```

Con el servidor activo (`npm start`), iniciar sesión con un usuario con permiso `products.view` y abrir
`http://localhost:8787/monitor-productos` (superadmin, gerente y supervisor lo tienen por defecto; vendedor no).

## Limitaciones conocidas

- No hay precios ni stock de competidores en las fuentes actuales de Updata; el módulo compara la operación propia por
  canal/plaza y usa el mercado SICM como contexto de productos.
- El snapshot demo tiene 12 SKUs y ~67 pedidos con precios iguales al precio de lista, por lo que las alertas de precio y
  descuentos quedan vacías hasta conectar un ERP real o cargar un snapshot con variaciones.
- El histórico de inventario diario no se persiste todavía: la cobertura usa la demanda reciente y el inventario actual.
- Las metas/reglas de precio objetivo por producto quedan para una siguiente iteración.
