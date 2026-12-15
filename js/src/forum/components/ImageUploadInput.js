import Component from 'flarum/common/Component';

/** Only a button click reads the clipboard. Native image paste stays inside the upload dialog. */
export default class ImageUploadInput extends Component {
  oninit(vnode) { super.oninit(vnode); this.error = ''; this.reading = false; this.removed = false; }

  oncreate(vnode) {
    super.oncreate(vnode);
    this.dialog = this.element.closest('.Modal');
    this.onPaste = event => this.paste(event);
    this.dialog?.addEventListener('paste', this.onPaste);
  }

  onremove(vnode) {
    this.removed = true;
    this.dialog?.removeEventListener('paste', this.onPaste);
    super.onremove(vnode);
  }

  select(file) {
    if (this.removed || this.attrs.disabled) return;
    this.error = '';
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) { this.error = 'Изображение: не более 10 МиБ.'; return; }
    this.attrs.onSelect(file);
  }

  paste(event) {
    if (event.defaultPrevented || this.attrs.disabled || this.reading || this.dialog.classList.contains('out')) return;
    const files = Array.from(event.clipboardData?.files || []);
    const image = files.find(file => file.type === 'image/png' || file.type === 'image/jpeg');
    // Leave links, names and other text to the field that has focus.
    if (!image && !files.some(file => file.type.startsWith('image/'))) return;
    event.preventDefault();
    if (image) this.select(image);
    else this.error = 'Для вставки выберите изображение PNG или JPEG.';
    m.redraw();
  }

  async readClipboard() {
    if (this.reading || this.attrs.disabled) return;
    this.error = ''; this.reading = true; m.redraw();
    try {
      if (!navigator.clipboard?.read) throw new Error('unavailable');
      const items = await navigator.clipboard.read();
      const item = items.find(item => item.types.some(type => type === 'image/png' || type === 'image/jpeg'));
      const type = item?.types.find(type => type === 'image/png' || type === 'image/jpeg');
      if (!item || !type) throw new Error('empty');
      const blob = await item.getType(type);
      this.select(new File([blob], type === 'image/png' ? 'clipboard.png' : 'clipboard.jpg', { type }));
    } catch (_error) {
      if (!this.removed) this.error = 'Не удалось прочитать изображение. Нажмите Ctrl+V в этом окне или выберите файл.';
    } finally {
      if (!this.removed) { this.reading = false; m.redraw(); }
    }
  }

  view() {
    const { id, disabled, selectedFile } = this.attrs;
    return <div className="ChakImageUpload">
      <input id={id} hidden type="file" oncreate={vnode => this.fileInput = vnode.dom} accept="image/png,image/jpeg" aria-label={this.attrs.fileLabel} disabled={disabled || this.reading}
        onchange={event => { const file = event.target.files?.[0]; event.target.value = ''; this.select(file); }} />
      <button className="Button Button--small" type="button" disabled={disabled || this.reading}
        onclick={() => this.fileInput?.click()}>Выбрать файл с устройства</button>
      <button className="Button Button--small" type="button" disabled={disabled} aria-busy={this.reading}
        aria-keyshortcuts="Control+V Meta+V" onclick={() => this.readClipboard()}>Вставить из буфера обмена (Ctrl+V)</button>
      {selectedFile && <div><span>{selectedFile.name}</span> <button type="button" className="Button Button--link" disabled={disabled}
        onclick={() => { this.error = ''; this.attrs.onSelect(null); }}>Убрать выбранный файл</button></div>}
      {this.error && <p className="ChakMaps-error" role="alert">{this.error}</p>}
    </div>;
  }
}
