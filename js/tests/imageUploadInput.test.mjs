import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { transformSync } = require('@babel/core');
const { code } = transformSync(fs.readFileSync(new URL('../src/forum/components/ImageUploadInput.js', import.meta.url), 'utf8'), {
  configFile: false, babelrc: false, plugins: [require.resolve('@babel/plugin-transform-react-jsx'), require.resolve('@babel/plugin-transform-modules-commonjs')],
});
function fixture(read) {
  const selected = []; const exports = {};
  class Component {
    oninit(vnode) { this.attrs = vnode.attrs; }
    oncreate(vnode) { this.element = vnode.dom; }
    onremove() {}
  }
  vm.runInNewContext(code, { exports, require: () => Component, navigator: { clipboard: { read } }, File, m: { redraw() {} } });
  const input = new exports.default(); input.oninit({ attrs: { onSelect: file => selected.push(file) } });
  const dialog = new EventTarget();
  dialog.classList = new Set();
  dialog.classList.contains = dialog.classList.has;
  input.oncreate({ dom: { closest: selector => selector === '.Modal' ? dialog : null } });
  function paste(...files) {
    const event = new Event('paste', { cancelable: true });
    event.clipboardData = { files };
    dialog.dispatchEvent(event);
    return event.defaultPrevented;
  }
  return { input, selected, paste, dialog };
}
test('dialog accepts PNG and JPEG paste, ignores text and never reads the clipboard on open', () => {
  let reads = 0; const { input, selected, paste } = fixture(() => { reads++; });
  const png = new File(['pixel'], 'image.png', { type: 'image/png' });
  const jpeg = new File(['pixel'], 'image.jpg', { type: 'image/jpeg' });
  assert.equal(paste(png), true);
  assert.equal(paste(), false);
  assert.equal(input.error, '');
  assert.equal(paste(new File(['x'], 'image.gif', { type: 'image/gif' })), true);
  assert.match(input.error, /PNG или JPEG/);
  assert.equal(paste(jpeg), true);
  assert.equal(input.error, '');
  assert.deepEqual(selected, [png, jpeg]);
  assert.equal(reads, 0);
});
test('image paste skips disabled and closing dialogs and detaches on removal', () => {
  const { input, selected, paste, dialog } = fixture();
  const file = new File(['pixel'], 'image.png', { type: 'image/png' });
  input.attrs.disabled = true;
  assert.equal(paste(file), false);
  input.attrs.disabled = false;
  dialog.classList.add('out');
  assert.equal(paste(file), false);
  dialog.classList.delete('out');
  input.onremove();
  assert.equal(paste(file), false);
  assert.equal(selected.length, 0);
});
test('explicit clipboard button creates a file and blocks duplicate reads', async () => {
  let resolve, calls = 0;
  const { input, selected } = fixture(() => { calls++; return new Promise(done => { resolve = done; }); });
  const pending = input.readClipboard(); await input.readClipboard(); assert.equal(calls, 1);
  resolve([{ types: ['image/png'], getType: async () => new Blob(['pixel'], { type: 'image/png' }) }]); await pending;
  assert.equal(selected.length, 1); assert.equal(selected[0].name, 'clipboard.png'); assert.equal(input.reading, false);
});
test('permission denial offers paste/file fallback and never replaces an existing selection', async () => {
  const { input, selected } = fixture(async () => { throw new Error('NotAllowedError'); });
  await input.readClipboard(); assert.equal(selected.length, 0); assert.match(input.error, /Ctrl\+V/); assert.equal(input.reading, false);
});
test('late clipboard result cannot update a removed component; disabled controls do not read', async () => {
  let resolve, calls = 0;
  const { input, selected } = fixture(() => { calls++; return new Promise(done => { resolve = done; }); });
  input.attrs.disabled = true; await input.readClipboard(); assert.equal(calls, 0);
  input.attrs.disabled = false; const pending = input.readClipboard(); input.onremove();
  resolve([{ types: ['image/png'], getType: async () => new Blob(['pixel'], { type: 'image/png' }) }]); await pending;
  assert.equal(selected.length, 0);
});
