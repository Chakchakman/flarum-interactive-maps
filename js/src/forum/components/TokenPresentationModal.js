import Modal from 'flarum/common/components/Modal';
import Button from 'flarum/common/components/Button';
import { endpoint, displayError } from '../api';
import { resourceBody } from '../apiResponse.mjs';

export default class TokenPresentationModal extends Modal {
  oninit(vnode) {
    super.oninit(vnode);
    const { token } = this.attrs;
    this.condition = token.condition ?? '';
    this.hidden = token.hidden === true;
    this.saving = false;
    this.error = '';
  }

  className() { return 'TokenPresentationModal Modal--small'; }
  title() { return 'Видимость и состояние: ' + this.attrs.token.name; }

  async submit(event) {
    event.preventDefault();
    if (this.saving) return;
    this.saving = true;
    this.error = '';
    try {
      await app.request({
        method: 'PATCH',
        url: endpoint('chak-tokens/' + this.attrs.token.id + '/presentation'),
        body: resourceBody('chak-tokens', { hidden: this.hidden, condition: this.condition }),
        errorHandler: () => {},
      });
      this.attrs.onSaved?.();
      this.hide();
    } catch (error) {
      this.error = displayError(error);
    } finally {
      this.saving = false;
      m.redraw();
    }
  }

  content() {
    return <form className="Modal-body ChakScene-form" onsubmit={event => this.submit(event)}>
      <label>Состояние фишки
        <input className="FormControl" maxlength="80" value={this.condition} oninput={event => { this.condition = event.target.value; }} />
      </label>
      <label><input type="checkbox" checked={this.hidden} onchange={event => { this.hidden = event.target.checked; }} />
        Скрыть фишку от игроков
      </label>
      {this.error && <p role="alert" className="ChakMaps-error">{this.error}</p>}
      <Button type="submit" className="Button Button--primary" loading={this.saving}>Сохранить состояние</Button>
    </form>;
  }
}
