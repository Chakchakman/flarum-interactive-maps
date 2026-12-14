import Modal from 'flarum/common/components/Modal';
import Button from 'flarum/common/components/Button';
import ImageUploadInput from './ImageUploadInput';
import TokenOwnerInput from './TokenOwnerInput';
import { displayError } from '../api';

const MODES = {
  map: {
    title: 'Новая карта', submit: 'Создать карту',
    nameId: 'chak-map-title', nameLabel: 'Название', placeholder: 'введите название карты',
    urlId: 'chak-map-background-url', urlLabel: 'Адрес фонового изображения',
    fileId: 'chak-map-background-file',
    hint: 'PNG или JPEG до 10 МиБ, 8192 px по стороне и 16 мегапикселей. Для тумана загрузите фон на форум.',
  },
  token: {
    title: 'Новая фишка', submit: 'Создать фишку',
    nameId: 'chak-token-name', nameLabel: 'Имя', placeholder: 'введите имя фишки',
    urlId: 'chak-token-image', urlLabel: 'Адрес изображения фишки',
    fileId: 'chak-token-file',
    hint: 'PNG или JPEG до 10 МиБ. Уменьшим до 512 px по длинной стороне.',
  },
  background: {
    title: 'Загрузить новый фон',
    fileId: 'chak-map-replace-background',
    hint: 'PNG или JPEG до 10 МиБ. Фон заменится сразу после выбора. Фишки и сетка сохранятся.',
  },
};

export default class MapImageModal extends Modal {
  // Let Escape close the owner suggestions first, and keep a pending upload open.
  static isDismissibleViaEscKey = false;
  static isDismissibleViaBackdropClick = false;

  oninit(vnode) {
    super.oninit(vnode);
    this.mode = MODES[this.attrs.mode];
    this.name = this.imageUrl = this.owner = this.error = '';
    this.file = null;
    this.closed = false;
    this.ready = false;
  }

  oncreate(vnode) {
    super.oncreate(vnode);
    this.element.addEventListener('keydown', event => {
      if (event.key === 'Escape' && !event.isComposing) this.hide();
    });
  }

  onready() {
    this.ready = true;
    if (this.closed || this.element.querySelector('.Modal-body :focus')) return;
    this.element.querySelector(this.mode.nameId ? '#' + this.mode.nameId : '.ChakImageUpload button')?.focus();
  }

  onbeforeremove(vnode) {
    this.closed = true;
    return super.onbeforeremove(vnode);
  }

  hide(afterClose) {
    if (this.loading || this.closed) return;
    this.closed = true;
    // Reversing the opening transition before the first frame can leave Flarum
    // waiting for a transitionend that will never fire.
    if (!this.ready) {
      this.element.classList.remove('in');
      this.attrs.state.close();
      afterClose?.();
      return;
    }
    // Page initialization closes modals. Finish this transition before routing
    // so the next dialog is not left behind a pending hide in Flarum.
    this.attrs.animateHide(afterClose);
  }

  className() { return 'MapImageModal Modal--small'; }
  title() { return this.mode.title; }

  async save() {
    if (this.closed || this.loading || (!this.mode.submit && !this.file)) return;
    this.loading = true;
    this.error = '';
    try {
      const saved = await this.attrs.onSave(this.mode.submit ? {
        name: this.name.trim(), imageUrl: this.imageUrl.trim(), ownerUsername: this.owner.trim(), file: this.file,
      } : this.file);
      this.loading = false;
      this.hide(() => this.attrs.onSaved?.(saved));
    } catch (error) {
      this.error = displayError(error);
      this.loading = false;
      if (!this.closed) m.redraw();
    }
  }

  content() {
    const mode = this.mode;
    return <form className="Modal-body MapImageModal-body" onsubmit={event => {
      event.preventDefault();
      if (mode.submit) void this.save();
    }}>
      {mode.nameId && <label for={mode.nameId}>{mode.nameLabel}
        <input id={mode.nameId} className="FormControl" required maxlength="160" value={this.name}
          disabled={this.loading} placeholder={mode.placeholder} oninput={e => this.name = e.target.value} />
      </label>}
      {mode.urlId && <label for={mode.urlId}>{mode.urlLabel}
        <input id={mode.urlId} className="FormControl" required={!this.file} value={this.imageUrl}
          disabled={this.loading || !!this.file} placeholder="Введите URL-адрес изображения" oninput={e => this.imageUrl = e.target.value} />
      </label>}
      <div>
        <ImageUploadInput id={mode.fileId}
          selectedFile={mode.submit && this.file} disabled={this.loading}
          onSelect={file => {
            this.file = file;
            this.error = '';
            if (!mode.submit) void this.save();
          }} />
        <p className="ChakMaps-muted">{mode.hint}</p>
      </div>
      {this.attrs.mode === 'token' && <div>
        <label for="chak-token-owner-new">Владелец</label>
        <TokenOwnerInput id="chak-token-owner-new" value={this.owner}
          onchange={value => this.owner = value} disabled={this.loading} />
      </div>}
      {this.error && <p className="ChakMaps-error" role="alert">{this.error}</p>}
      <div className="MapImageModal-actions">
        {mode.submit && <Button className="Button Button--primary" type="submit" disabled={this.loading} loading={this.loading}>{mode.submit}</Button>}
        {!mode.submit && this.loading && <span role="status">Загружаем фон…</span>}
        <Button className="Button" disabled={this.loading} onclick={() => this.hide()}>Отмена</Button>
      </div>
    </form>;
  }
}
