import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_FIGURES, newFigure, projectedFigure, resizeHandle, spellAreaGeometry, SpellDraft } from '../src/forum/spellArea.mjs';
import { Pencil, POINT_LIMIT, STROKE_LIMIT, strokePath } from '../src/forum/pencil.mjs';
import { SceneEditor } from '../src/forum/sceneEditor.mjs';

const metrics = { width: 800, height: 400, cell: 40 };
const middle = { x: 0.5, y: 0.5 };

test('rectangles and lines have different origins and independent widths in half cells', () => {
  const rect = { ...newFigure(), shape: 'rectangle', cells: 2.5, width: 1.5 };
  assert.deepEqual(spellAreaGeometry(rect, metrics), { shape: 'rectangle', x: 350, y: 170, width: 100, height: 60 });
  assert.deepEqual(spellAreaGeometry({ ...rect, shape: 'line', direction: 13 }, metrics),
    { shape: 'line', x: 400, y: 170, width: 100, height: 60, transform: 'rotate(13 400 200)' });
  assert.equal(spellAreaGeometry({ ...rect, width: 0 }, metrics), null);
  const cone = { ...rect, shape: 'cone', direction: 30, aperture: 60 };
  assert.match(spellAreaGeometry(cone, metrics).d, /^M 400 200 L 500 200 A 100 100/);
  assert.equal(spellAreaGeometry({ ...cone, aperture: 181 }, metrics), null);
});

test('select, move, cancel, resize and rotate individual figures with rotated axes', () => {
  const a = newFigure(), b = { ...newFigure(), shape: 'cone' };
  const spell = new SpellDraft([a, b]);
  spell.start(7, middle, 1, false);
  spell.move(7, { x: 0.25, y: 0.5 }, metrics, 90);
  assert.deepEqual(b.anchor, { x: 0.5, y: 0.75 });
  spell.cancelDrag(7);
  assert.deepEqual(b.anchor, middle);
  spell.start(8, middle, NaN, true);
  spell.move(8, { x: 0.5, y: 0.25 }, metrics, 90, true);
  assert.equal(b.cells, 2.5);
  assert.equal(b.direction, 180);
  assert.ok(Math.abs(resizeHandle(projectedFigure(b, 90), metrics).y - 0.25) < 0.001);
  assert.deepEqual(a, newFigure());
  spell.remove();
  spell.remove();
  assert.equal(spell.active, undefined);
  for (let i = 0; i <= MAX_FIGURES; i++) spell.add({ x: 0.25, y: 0.75 }, 270);
  assert.equal(spell.figures.length, MAX_FIGURES);
  assert.deepEqual(projectedFigure(spell.active, 270).anchor, { x: 0.25, y: 0.75 });
});

test('pencil cancels interrupted gestures, preserves dots and supports undo after erasing on a rotated map', () => {
  const draft = { strokes: [] };
  const pencil = new Pencil(draft);
  pencil.start(1, middle, 90, metrics);
  pencil.cancelDrag(1);
  pencil.move(1, middle, true);
  assert.equal(draft.strokes.length, 0);
  pencil.start(2, middle, 90, metrics);
  pencil.move(2, middle, true);
  assert.match(strokePath(draft.strokes[0], metrics, 90), / l0 0$/);
  pencil.start(3, middle, 90, metrics);
  pencil.move(3, { x: 0.75, y: 0.5 }, true);
  assert.deepEqual(draft.strokes[1].points, [[5000, 5000], [5000, 2500]]);
  assert.equal(strokePath(draft.strokes[1], metrics, 90), 'M400.00 200.00 L600.00 200.00');
  pencil.erasing = true;
  pencil.erase(0);
  assert.equal(draft.strokes.length, 1);
  pencil.history(pencil.undo, pencil.redo);
  assert.equal(draft.strokes.length, 2);
  pencil.history(pencil.redo, pencil.undo);
  assert.equal(draft.strokes.length, 1);
});

test('pencil stops at bounded stroke and point counts without losing the committed path', () => {
  const draft = { strokes: [{ points: Array(POINT_LIMIT - 1).fill([0, 1]) }] };
  const pencil = new Pencil(draft);
  pencil.start(2, middle, 0, metrics);
  pencil.move(2, { x: 0.75, y: 0.5 }, true);
  assert.equal(draft.strokes[1].points.length, 1);
  pencil.start(3, middle, 0, metrics);
  assert.equal(pencil.drag, null);
  draft.strokes = Array(STROKE_LIMIT).fill({ points: [[0, 0]] });
  pencil.start(4, middle, 0, metrics);
  assert.equal(pencil.drag, null);
});

test('editing saved art isolates nested drafts, blocks empty writes and keeps the initial scene version', async () => {
  const writes = [];
  const editor = new SceneEditor(async (...args) => writes.push(args), () => {});
  const map = { sceneVersion: 'initial', scene: [{ kind: 'spell', label: 'Свет', figures: [newFigure()] }] };
  editor.edit(map, 0);
  editor.spell.active.cells = 7;
  editor.spell.remove();
  await editor.submit({ preventDefault() {} });
  editor.cancel();
  assert.equal(map.scene[0].figures[0].cells, 2);
  editor.edit(map, null, 'drawing');
  await editor.submit({ preventDefault() {} });
  assert.equal(writes.length, 0);
  editor.pencil.start(3, middle, 0, metrics);
  editor.pencil.move(3, middle, true);
  map.sceneVersion = 'other';
  await editor.submit({ preventDefault() {} });
  assert.equal(writes[0][1], 'initial');
  assert.equal(writes[0][0][1].strokes.length, 1);
});
