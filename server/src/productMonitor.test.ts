import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDailySales,
  buildDiscounts,
  buildInventoryAlerts,
  buildMonitorSummary,
  buildPriceAlerts,
  buildPriceComparison,
  buildPriceHistory,
  buildSalesMonitor,
  buildScorecard,
} from './productMonitor.js';

const TENANT = 'tnt_default';

test('resumen: devuelve KPIs, insights y rankings coherentes', () => {
  const summary = buildMonitorSummary(TENANT, { dias: 90 });
  assert.equal(summary.range.days, 90);
  assert.ok(summary.range.from <= summary.range.to);
  assert.ok(summary.kpis.activeSkus > 0);
  assert.ok(summary.kpis.salesUsd >= 0);
  assert.ok(Array.isArray(summary.insights));
  assert.ok(summary.insights.length > 0);
  for (let index = 1; index < summary.topProducts.length; index += 1) {
    assert.ok(summary.topProducts[index - 1].ventasUsd >= summary.topProducts[index].ventasUsd);
  }
  assert.ok(summary.kpis.orders >= 0);
});

test('comparador de precios: columnas, paginación y marcas de mínimo/máximo', () => {
  const page1 = buildPriceComparison(TENANT, { dias: 90, limit: 5, page: 1 });
  assert.ok(page1.providerColumns.length > 0);
  assert.ok(page1.rows.length <= 5);
  assert.ok(page1.meta.total >= page1.rows.length);
  assert.equal(page1.meta.page, 1);
  for (const row of page1.rows) {
    for (const column of page1.providerColumns) {
      assert.ok(column.key in row.prices);
    }
    if (row.precioMin !== null) assert.ok(row.cheapestChannels.length > 0);
  }
  const page2 = buildPriceComparison(TENANT, { dias: 90, limit: 5, page: 2, sort: 'producto', dir: 'asc' });
  assert.equal(page2.meta.page, 2);
  assert.ok(page2.rows.every((row, index) => index === 0 || page1.rows.length === 0 || row.producto >= (page2.rows[index - 1]?.producto ?? '')));
});

test('histórico: series alineadas a las fechas y producto seleccionable', () => {
  const history = buildPriceHistory(TENANT, { dias: 90 });
  assert.ok(history.skuOptions.length > 0);
  assert.ok(history.products.length >= 1);
  for (const series of history.price) {
    assert.equal(series.values.length, history.dates.length);
  }
  for (const series of history.units) {
    assert.equal(series.values.length, history.dates.length);
  }
  const selected = history.skuOptions[1]?.sku;
  if (selected) {
    const other = buildPriceHistory(TENANT, { dias: 90, sku: selected });
    assert.equal(other.products[0]?.sku, selected);
  }
});

test('inventario: estados y agregados suman el total de SKUs', () => {
  const inventory = buildInventoryAlerts(TENANT, { dias: 90 });
  const { summary, rows, thresholds } = inventory;
  assert.equal(summary.totalSkus, rows.length);
  assert.equal(
    summary.outOfStock + summary.risk + summary.normal + summary.excess + summary.noSales,
    summary.totalSkus,
  );
  assert.ok(thresholds.riskDays > 0);
  assert.ok(thresholds.excessDays > thresholds.riskDays);
  for (const row of rows) {
    assert.ok(['out_of_stock', 'risk', 'normal', 'excess', 'no_sales'].includes(row.estado));
    assert.ok(row.disponible >= 0);
    if (row.estado === 'out_of_stock') assert.equal(row.disponible, 0);
  }
});

test('alertas de precio: umbral, dirección y conteos', () => {
  const alerts = buildPriceAlerts(TENANT, { dias: 90, umbral: 5 });
  assert.equal(alerts.thresholdPct, 5);
  assert.equal(alerts.kpis.total, alerts.meta.total);
  assert.ok(alerts.kpis.rising + alerts.kpis.falling <= alerts.kpis.total);
  for (const row of alerts.rows) {
    assert.ok(['up', 'down'].includes(row.direccion));
    assert.ok(Math.abs(row.cambioPct) >= 5);
  }
});

test('monitor de ventas: serie mensual alineada a meses y shares válidos', () => {
  const sales = buildSalesMonitor(TENANT, { meses: 6 });
  assert.equal(sales.months.length, 6);
  assert.equal(sales.totalSeries.length, 6);
  assert.equal(sales.meta.months.length, 6);
  for (const row of sales.topProducts) {
    assert.ok(row.sharePct >= 0 && row.sharePct <= 100);
  }
  for (const row of sales.shareByChannel) {
    assert.ok(row.sharePct >= 0 && row.sharePct <= 100);
  }
  const unitsMode = buildSalesMonitor(TENANT, { meses: 3, metrica: 'unidades' });
  assert.equal(unitsMode.metric, 'unidades');
  assert.equal(unitsMode.months.length, 3);
});

test('ventas diarias: períodos completos, clientes y estados', () => {
  const daily = buildDailySales(TENANT, { dias: 30, gran: 'day', metrica: 'usd' });
  assert.equal(daily.periods.length, 30);
  assert.equal(daily.granularity, 'day');
  assert.ok(daily.rangeSummary.days === 30);
  assert.ok(daily.clients.items.length <= daily.clients.total);
  assert.ok(Array.isArray(daily.states));
  for (const period of daily.periods) {
    assert.ok(period.value >= 0);
    if (period.leader) assert.ok(period.leader.sharePct >= 0 && period.leader.sharePct <= 100);
  }
  const weekly = buildDailySales(TENANT, { dias: 60, gran: 'week', metrica: 'unidades' });
  assert.equal(weekly.metric, 'unidades');
  assert.equal(weekly.movingAvg7, null);
  assert.ok(weekly.periods.length > 0);
});

test('scorecard: filas por canal con participación y orden descendente', () => {
  const scorecard = buildScorecard(TENANT, { dias: 90 });
  assert.ok(scorecard.rows.length > 0);
  assert.equal(scorecard.meta.windowDays, 90);
  assert.equal(scorecard.previousRange.from <= scorecard.previousRange.to, true);
  for (let index = 1; index < scorecard.rows.length; index += 1) {
    assert.ok(scorecard.rows[index - 1].ventasUsd >= scorecard.rows[index].ventasUsd);
  }
  for (const row of scorecard.rows) {
    assert.ok(row.sharePct >= 0 && row.sharePct <= 100);
    assert.ok(row.clientes >= 0 && row.pedidos >= 0);
  }
});

test('descuentos: resumen coherente con eventos y umbral configurable', () => {
  const discounts = buildDiscounts(TENANT, { dias: 90, umbral: 10 });
  assert.equal(discounts.summary.thresholdPct, 10);
  assert.equal(discounts.meta.total, discounts.events.length);
  for (const event of discounts.events) {
    assert.ok(event.descuentoPct >= 10);
    assert.ok(event.ahorroUsd >= 0);
  }
  const relaxed = buildDiscounts(TENANT, { dias: 90, umbral: 1 });
  assert.ok(relaxed.meta.total >= discounts.meta.total);
});
