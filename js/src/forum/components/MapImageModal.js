import Modal from 'flarum/common/components/Modal';
import Button from 'flarum/common/components/Button';
import ImageUploadInput from './ImageUploadInput';
import TokenOwnerInput from './TokenOwnerInput';
import { displayError } from '../api';

export default class MapImageModal extends Modal {
  // Let Escape close the owner suggestions first, and keep a pending upload open.
  static isDismissibleViaEscKey = false;
  static isDismissibleViaBackdropClick = false;

  oninit(vnode) {
    super.oninit(vnode);
    this.token = this.attrs.mode === 'token';
    this.name = this.imageUrl = this.owner = this.error = '';
    this.file = null;
    this.closed = false;
  }

  oncreate(vnode) {
    super.oncreate(vnode);
    this.element.addEventListener('keydown', event => {
      if (event.key === 'Escape' && !event.isComposing) this.hide();
    });
  }

  onready() {
    if (this.closed || this.element.querySelector('.Modal-body :focus')) return;
    this.element.querySelector(this.token ? '#chak-token-name' : '.ChakImageUpload button')?.focus();
  }

  onbeforeremove(vnode) {
    this.closed = true;
    return super.onbeforeremove(vnode);
  }

  hide() {
    if (this.loading || this.closed) return;
    this.closed = true;
    super.hide();
  }

  className() { return 'MapImageModal Modal--small'; }
  title() { return this.token ? 'Добавить фишку' : 'Загрузить новый фон'; }

  async save() {
    if (this.closed || this.loading || (!this.token && !this.file)) return;
    this.loading = true;
    this.error = '';
    try {
      await this.attrs.onSave(this.token ? {
        name: this.name.trim(), imageUrl: this.imageUrl.trim(), ownerUsername: this.owner.trim(), file: this.file,
      } : this.file);
      this.loading = false;
      this.hide();
    } catch (error) {
      this.error = displayError(error);
      this.loading = false;
      if (!this.closed) m.redraw();
    }
  }

  content() {
    return <form className="Modal-body MapImageModal-body" onsubmit={event => {
      event.preventDefault();
      if (this.token) void this.save();
    }}>
      {this.token && <label for="chak-token-name">Имя
        <input id="chak-token-name" className="FormControl" required maxlength="160" value={this.name}
          disabled={this.loading} placeholder="Имя фишки" oninput={e => this.name = e.target.value} />
      </label>}
      {this.token && <label for="chak-token-image">Адрес PNG/JPG
        <input id="chak-token-image" className="FormControl" required={!this.file} value={this.imageUrl}
          disabled={this.loading || !!this.file} placeholder="Или выберите изображение ниже" oninput={e => this.imageUrl = e.target.value} />
      </label>}
      <div>
        <ImageUploadInput id={this.token ? 'chak-token-file' : 'chak-map-replace-background'}
          pasteLabel={this.token ? 'Вставить изображение новой фишки из буфера' : 'Вставить новый фон из буфера'}
          selectedFile={this.token && this.file} disabled={this.loading}
          onSelect={file => {
            this.file = file;
            this.error = '';
            if (!this.token) void this.save();
          }} />
        <p className="ChakMaps-muted">{this.token
          ? 'PNG или JPEG до 10 МиБ. Длинная сторона фишки будет до 512 пикселей.'
          : 'PNG или JPEG до 10 МиБ. Фон заменится сразу после выбора. Фишки и сетка сохранятся.'}</p>
      </div>
      {this.token && <div>
        <label for="chak-token-owner-new">Владелец</label>
        <TokenOwnerInput id="chak-token-owner-new" value={this.owner}
          onchange={value => this.owner = value} disabled={this.loading} />
      </div>}
      {this.error && <p className="ChakMaps-error" role="alert">{this.error}</p>}
      <div className="MapImageModal-actions">
        {this.token && <Button className="Button Button--primary" type="submit" disabled={this.loading} loading={this.loading}>Добавить</Button>}
        {!this.token && this.loading && <span role="status">Загружаем фон…</span>}
        <Button className="Button" disabled={this.loading} onclick={() => this.hide()}>Отмена</Button>
      </div>
    </form>;
  }
}
