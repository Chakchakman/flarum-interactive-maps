import test from 'node:test';
import assert from 'node:assert/strict';
import { spellAreaGeometry, spellAreaPoint } from '../src/forum/spellArea.mjs';
import { viewportLayout } from '../src/forum/mapViewport.mjs';

const landscape = { width: 1600, height: 800, cell: 50 };
const anchor = { x: 0.25, y: 0.75 };
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-10, `Expected ${actual} close to ${expected}`);

test('normalizes image coordinates across viewport sizes, zoom and pan', () => {
  const views = [
    viewportLayout(1600, 800, 800, 600, 50),
    viewportLayout(1600, 800, 600, 450, 100),
    viewportLayout(1600, 800, 600, 450, 300, 130, -75),
  ];

  for (const layout of views) {
    assert.equal(layout.ready, true);
    const rect = { ...layout, left: layout.left + 25, top: layout.top + 80 };
    const point = spellAreaPoint(rect, rect.left + rect.width / 4, rect.top + rect.height * 0.75);
    assert.deepEqual(point, anchor);
    assert.deepEqual(spellAreaGeometry({ shape: 'circle', cells: 2, anchor: point }, landscape), {
      shape: 'circle', cx: 400, cy: 600, r: 100,
    });
  }
});

test('accepts image edges and ignores points outside the drawn canvas', () => {
  const rect = { left: -60, top: 100, width: 400, height: 200 };
  assert.deepEqual(spellAreaPoint(rect, -60, 100), { x: 0, y: 0 });
  assert.deepEqual(spellAreaPoint(rect, 340, 300), { x: 1, y: 1 });
  assert.equal(spellAreaPoint(rect, -61, 200), null);
  assert.equal(spellAreaPoint(rect, 341, 200), null);
  assert.equal(spellAreaPoint(rect, 0, 99), null);
  assert.equal(spellAreaPoint(rect, 0, 301), null);
});

test('rejects invalid rectangles and pointer values', () => {
  const rect = { left: 0, top: 0, width: 400, height: 200 };
  for (const invalid of [null, { ...rect, width: 0 }, { ...rect, height: Infinity }, { ...rect, left: NaN }]) {
    assert.equal(spellAreaPoint(invalid, 25, 25), null);
  }
  assert.equal(spellAreaPoint(rect, '25', 25), null);
  assert.equal(spellAreaPoint(rect, 25, Infinity), null);
});

test('uses a radius for circles and centers squares using their full side length', () => {
  const portrait = { width: 800, height: 1600, cell: 50 };
  assert.deepEqual(spellAreaGeometry({ shape: 'circle', cells: 1, anchor }, portrait), {
    shape: 'circle', cx: 200, cy: 1200, r: 50,
  });
  assert.deepEqual(spellAreaGeometry({ shape: 'square', cells: 3, anchor }, portrait), {
    shape: 'square', x: 125, y: 1125, width: 150, height: 150,
  });
  assert.deepEqual(spellAreaGeometry({ shape: 'square', cells: 10, anchor: { x: 0, y: 1 } }, portrait), {
    shape: 'square', x: -250, y: 1350, width: 500, height: 500,
  });
});

test('draws a 90-degree cone in all eight clockwise directions', () => {
  const diagonal = Math.SQRT1_2;
  const facings = [[1, 0], [diagonal, diagonal], [0, 1], [-diagonal, diagonal],
    [-1, 0], [-diagonal, -diagonal], [0, -1], [diagonal, -diagonal]];

  for (const [index, [facingX, facingY]] of facings.entries()) {
    const { shape, d } = spellAreaGeometry({ shape: 'cone', cells: 2, direction: index * 45, anchor }, landscape);
    assert.equal(shape, 'cone');
    const [move, originX, originY, line, edgeX, edgeY, arc, radiusX, radiusY,
      rotation, largeArc, sweep, endX, endY, close] = d.split(' ');
    assert.deepEqual([move, line, arc, close], ['M', 'L', 'A', 'Z']);
    assert.deepEqual([originX, originY, radiusX, radiusY], ['400', '600', '100', '100']);
    assert.deepEqual([rotation, largeArc, sweep], ['0', '0', '1']);

    const first = [(edgeX - 400) / 100, (edgeY - 600) / 100];
    const last = [(endX - 400) / 100, (endY - 600) / 100];
    near(Math.hypot(...first), 1);
    near(Math.hypot(...last), 1);
    near(first[0] * last[0] + first[1] * last[1], 0);
    near(first[0] * last[1] - first[1] * last[0], 1);
    near((first[0] + last[0]) / Math.SQRT2, facingX);
    near((first[1] + last[1]) / Math.SQRT2, facingY);
  }
});

test('rejects missing geometry, unknown shapes and unsupported units or directions', () => {
  const circle = { shape: 'circle', cells: 1, anchor };
  assert.equal(spellAreaGeometry(null, landscape), null);
  assert.equal(spellAreaGeometry(circle, null), null);
  assert.equal(spellAreaGeometry({ ...circle, shape: 'unknown' }, landscape), null);
  assert.equal(spellAreaGeometry({ ...circle, anchor: { x: 0.5, y: -0.01 } }, landscape), null);
  assert.equal(spellAreaGeometry({ ...circle, anchor: { x: NaN, y: 0.5 } }, landscape), null);
  assert.equal(spellAreaGeometry(circle, { ...landscape, width: 0 }), null);
  assert.equal(spellAreaGeometry(circle, { ...landscape, cell: Infinity }), null);
  assert.equal(spellAreaGeometry({ ...circle, cells: 10 }, { ...landscape, cell: Number.MAX_VALUE }), null);
  for (const cells of [0, 1.5, 11, '2', NaN]) {
    assert.equal(spellAreaGeometry({ ...circle, cells }, landscape), null);
  }
  for (const direction of [undefined, -45, 23, 360, '90']) {
    assert.equal(spellAreaGeometry({ ...circle, shape: 'cone', direction }, landscape), null);
  }
});
