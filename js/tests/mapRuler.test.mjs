import test from 'node:test';
import assert from 'node:assert/strict';
import { rulerGeometry } from '../src/forum/mapRuler.mjs';
import { mapImagePoint, viewportLayout } from '../src/forum/mapViewport.mjs';

const metrics = { width: 800, height: 600, cell: 50 };
const start = { x: 0.125, y: 0.25 };

test('measures the diagonal in source pixels on a non-square image', () => {
  const end = { x: 0.5, y: 0.25 + 400 / 600 };
  assert.deepEqual(rulerGeometry(start, end, metrics), {
    x1: 100, y1: 150, x2: 400, y2: 550, cells: 10,
  });
});

test('counts horizontal and vertical steps and keeps fractional and zero distances', () => {
  assert.equal(rulerGeometry(start, { x: 0.1875, y: start.y }, metrics).cells, 1);
  assert.equal(rulerGeometry(start, { x: start.x, y: 0.375 }, metrics).cells, 1.5);
  assert.equal(rulerGeometry(start, start, metrics).cells, 0);
});

test('supports reversed points on the image boundary', () => {
  assert.deepEqual(rulerGeometry({ x: 1, y: 1 }, { x: 0, y: 0 }, metrics), {
    x1: 800, y1: 600, x2: 0, y2: 0, cells: 20,
  });
});

test('gives the same distance from points selected at 50–300% zoom and under pan', () => {
  const points = [{ x: 0.375, y: 0.375 }, { x: 0.625, y: 0.625 }];
  const result = { x1: 300, y1: 225, x2: 500, y2: 375, cells: 5 };
  for (const zoom of [50, 100, 300]) {
    const view = viewportLayout(metrics.width, metrics.height, 400, 400, zoom, 60, -30);
    const [startPoint, endPoint] = points.map(({ x, y }) => mapImagePoint(
      view, view.left + x * view.width, view.top + y * view.height,
    ));
    assert.deepEqual(rulerGeometry(startPoint, endPoint, metrics), result);
  }
});

test('rejects missing or out-of-bounds points and invalid grid metrics', () => {
  for (const point of [null, {}, { x: -0.01, y: 0 }, { x: 0, y: 1.01 },
    { x: NaN, y: 1 }, { x: 0, y: Infinity }, { x: '0.5', y: 0 }]) {
    assert.equal(rulerGeometry(point, start, metrics), null);
    assert.equal(rulerGeometry(start, point, metrics), null);
  }
  for (const badMetrics of [null, {}, { ...metrics, width: 0 }, { ...metrics, height: 1.5 },
    { ...metrics, cell: 0 }, { ...metrics, cell: -50 }, { ...metrics, cell: '50' },
    { ...metrics, cell: Infinity }, { ...metrics, cell: Number.MIN_VALUE }]) {
    assert.equal(rulerGeometry(start, { x: 1, y: 1 }, badMetrics), null);
  }
});
