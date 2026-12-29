import test from 'node:test';
import assert from 'node:assert/strict';
import {
  monitorDate,
  monitorDateShort,
  monitorMonth,
  monitorMonthShort,
  monitorNum,
  monitorPct,
  monitorUsd,
} from './productMonitor.js';

test('formato de moneda es-VE con signo negativo antes del símbolo', () => {
  assert.equal(monitorUsd(1234.5), '$1.234,50');
  assert.equal(monitorUsd(-2), '-$2,00');
  assert.equal(monitorUsd(null), '—');
  assert.equal(monitorUsd(undefined), '—');
  assert.equal(monitorUsd(0, 0), '$0');
  assert.equal(monitorUsd(12.3456, 4), '$12,3456');
});

test('formato numérico y porcentaje', () => {
  assert.equal(monitorNum(1234567.89), '1.234.568');
  assert.equal(monitorNum(12.34, 1), '12,3');
  assert.equal(monitorNum(null), '—');
  assert.equal(monitorPct(82.6), '82,6%');
  assert.equal(monitorPct(5.5, 1, true), '+5,5%');
  assert.equal(monitorPct(-5.5, 1, true), '-5,5%');
  assert.equal(monitorPct(null), '—');
});

test('fechas y meses en español', () => {
  assert.equal(monitorDate('2026-12-29'), '29 dic 2026');
  assert.equal(monitorDate('2026-01-01'), '1 ene 2026');
  assert.equal(monitorDateShort('2026-12-29'), '29/12/2026');
  assert.equal(monitorMonth('2026-01'), 'ene 2026');
  assert.equal(monitorMonthShort('2026-09'), 'sep 26');
  assert.equal(monitorDate(null), '—');
  assert.equal(monitorMonth(null), '—');
  assert.equal(monitorDate('sin-fecha'), 'sin-fecha');
});
