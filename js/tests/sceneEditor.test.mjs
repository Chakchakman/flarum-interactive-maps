import test from 'node:test';
import assert from 'node:assert/strict';
import { SceneEditor, sceneBounds, validPosition } from '../src/forum/sceneEditor.mjs';
import { displayPoint, imagePoint, displayRect, displayMetrics } from '../src/forum/mapOrientation.mjs';

const map = {sceneVersion: 'first', scene: [
  {kind:'overlay', label:'Зал', x:0.25, y:0.5, right:0.75, bottom:0.875, visible:false, color:'#00aa11'},
]};
const event = {preventDefault() {}};

test('reverse drags and two clicks yield identical rectangles, degenerate selections cannot be saved', () => {
  const a = {x:1,y:0}, b = {x:0.125,y:0.8};
  assert.equal(sceneBounds(a,a), null);
  assert.deepEqual(sceneBounds(a,b),sceneBounds(b,a));
  const editor = new SceneEditor(()=>assert.fail('unexpected write'),()=>{});
  editor.edit(map,null,'overlay');
  editor.place(a);
  editor.place(a);
  editor.submit(event);
  assert.ok(editor.placement);
  editor.place(b);
  const rectangle = editor.draft;
  editor.cancel();
  editor.edit(map,null,'overlay');
  editor.place(a,b);
  assert.deepEqual(editor.draft, rectangle);
  assert.equal(validPosition({...rectangle,right:0.05}),false);
  assert.equal(validPosition({...rectangle,x:NaN}),false);
});

test('direct rename can be cancelled and stale writes preserve the draft and original version', async () => {
  const calls = [];
  const editor = new SceneEditor(async(items,version)=>{
    calls.push({items,version});
    throw new Error('Конфликт');
  },()=>{});
  editor.rename(map,0);
  editor.draft.label='Другое';
  editor.cancelRename();
  assert.equal(editor.draft,null);
  assert.equal(map.scene[0].label,'Зал');
  editor.rename(map,0);
  editor.draft.label='  Новый зал  ';
  await editor.submit(event);
  assert.deepEqual(calls,[{items:[{...map.scene[0],label:'Новый зал'}],version:'first'}]);
  assert.equal(editor.error,'Конфликт');
  assert.equal(editor.draft.label,'  Новый зал  ');
  assert.equal(map.scene[0].label,'Зал');
});

test('cancelling the inline name keeps drawn bounds until the draft is cancelled', async () => {
  const calls = [];
  const editor = new SceneEditor(async items=>calls.push(items),()=>{});
  editor.edit(map,null,'fog');
  editor.place({x:1,y:1},{x:0,y:0});
  editor.rename(map,null);
  editor.draft.label='Черновик';
  editor.cancelRename();
  assert.equal(editor.draft.label,'');
  assert.equal(editor.draft.right,1);
  await Promise.all([editor.submit(event),editor.submit(event)]);
  assert.equal(calls.length,1);
  assert.equal(calls[0][1].kind,'fog');
  assert.equal(editor.draft,null);
});

test('all four orientations preserve image coordinates and projected layer bounds', () => {
  for(const angle of [0,90,180,270]){
    for(const point of [{x:0,y:1},{x:0.75,y:0.125},{x:0.25,y:0.5}]){
      assert.deepEqual(imagePoint(displayPoint(point,angle),angle),point);
    }
    const bounds = displayRect(map.scene[0],angle);
    assert.ok(validPosition(bounds));
    assert.deepEqual(displayRect(bounds,(360-angle)%360),{x:0.25,y:0.5,right:0.75,bottom:0.875});
  }
  assert.deepEqual(displayPoint({x:0.25,y:0.5},90), {x:0.5,y:0.25});
  assert.deepEqual(displayRect({...map.scene[0],kind:'marker'},270), {x:0.5,y:0.75});
});

test('rotated grid retains cell size and aligns offsets to the original image', () => {
  const m = {width:480,height:960,offsetX:7,offsetY:-13,cell:48};
  assert.deepEqual([0,90,180,270].map(angle=>{
    const {width,height,offsetX,offsetY,cell} = displayMetrics(m,angle);
    return [width,height,offsetX,offsetY,cell];
  }),[[480,960,7,-13,48],[960,480,973,7,48],[480,960,473,973,48],[960,480,-13,473,48]]);
});

const sign = { kind: 'marker', x: 0.25, y: 0.5, label: 'Мост', visible: true, size: 18, color: '#123456' };
const markedMap = { sceneVersion: 'marker-v1', scene: [sign], rotation: 90 };
const down = { pointerId: 8, clientX: 210, clientY: 90 };
const rect = { width: 400, height: 200 };

test('marker drag preserves grab offset, clamps coordinates and submits once with original scene version', async () => {
  const calls = [];
  const editor = new SceneEditor(async (items, version) => calls.push({ items, version }), () => {});
  editor.startMarker(markedMap, 0, down, rect);
  const move = { ...down, clientX: 290, clientY: 800 };
  editor.moveMarker(move);
  assert.deepEqual(calls, []);
  assert.equal(markedMap.scene[0].x, 0.25);
  await Promise.all([editor.endMarker(move), editor.endMarker(move)]);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].version, 'marker-v1');
  assert.equal(calls[0].items[0].x, 1);
  assert.ok(Math.abs(calls[0].items[0].y - 0.3) < 1e-6);
  assert.equal(calls[0].items[0].size, 18);
  assert.equal(editor.markerDrag, null);
});

test('a click, foreign pointer, cancelled gesture or edited draft cannot publish a marker move', async () => {
  const editor = new SceneEditor(() => assert.fail('unexpected write'), () => {});
  const end = { ...down, clientY: 140 };
  editor.startMarker(markedMap, 0, down, rect);
  await editor.endMarker({ ...end, pointerId: 42 });
  await editor.endMarker({ ...down, clientX: 213 });
  assert.equal(editor.suppressClick, false);
  editor.startMarker(markedMap, 0, down, rect);
  editor.moveMarker(end);
  editor.cancelMarker();
  await editor.endMarker(end);
  assert.equal(editor.suppressClick, true);
  editor.edit(markedMap, 0);
  editor.startMarker(markedMap, 0, down, rect);
  await editor.endMarker(end);
  assert.equal(editor.draft.x, 0.5);
  assert.equal(markedMap.scene[0].x, 0.25);
});

test('failed direct marker save releases the preview and keeps the original data', async () => {
  const editor = new SceneEditor(async () => { throw new Error('Слои изменились'); }, () => {});
  editor.startMarker(markedMap, 0, down, rect);
  await editor.endMarker({ ...down, clientX: 280 });
  assert.equal(editor.markerDrag, null);
  assert.equal(editor.error, 'Слои изменились');
  assert.equal(markedMap.scene[0].y, 0.5);
});
