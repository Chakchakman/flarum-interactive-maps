import Component from 'flarum/common/Component';
import { endpoint, displayError } from '../api';
import { resourceBody } from '../apiResponse.mjs';

export default class MapSessionControls extends Component {
  oninit(vnode) {
    super.oninit(vnode);
    this.draft = null;
    this.saving = false;
    this.error = '';
    this.removed = false;
  }

  onremove(vnode) {
    this.removed = true;
    super.onremove(vnode);
  }

  redraw() {
    if (this.removed) return;
    this.attrs.invalidate();
  }

  async submit(event) {
    event.preventDefault();
    if (this.saving) return;
    const { postId, session } = this.attrs;
    const { name, paused, gmUsername } = this.draft;
    this.saving = true;
    this.error = '';
    this.redraw();
    try {
      const response = await app.request({
        method: 'PATCH', url: endpoint(`chak-map-embeds/${postId}/session`),
        body: resourceBody('chak-map-sessions', {
          name, paused, ...(session.canAssign && gmUsername !== this.initialGm ? { gmUsername } : {}),
        }),
        errorHandler: () => {},
      });
      if (this.removed) return;
      this.draft = null;
      this.attrs.onSaved(response.data.attributes);
    } catch (error) {
      this.error = displayError(error);
    } finally {
      this.saving = false;
      this.redraw();
    }
  }

  view() {
    const { session } = this.attrs;
    const draft = this.draft;
    return <div className="ChakMap-session">
      {session.name && <strong>{session.name}</strong>}
      {session.paused && <p role="status">Ходы игроков приостановлены</p>}
      {session.canEdit && (draft ? <form className="ChakScene-form" aria-label="Настройки сессии" onsubmit={event => this.submit(event)}>
        <label>Название игровой сессии
          <input className="FormControl" maxlength="100" value={draft.name} oninput={event => { draft.name = event.target.value; }} />
        </label>
        {session.canAssign && <label>Ведущий этой сессии (имя пользователя)
          <input className="FormControl" maxlength="100" value={draft.gmUsername} oninput={event => { draft.gmUsername = event.target.value; }} />
        </label>}
        <label><input type="checkbox" checked={draft.paused} onchange={event => { draft.paused = event.target.checked; }} />
          Приостановить ходы игроков
        </label>
        {this.error && <p role="alert" className="ChakMaps-error">{this.error}</p>}
        <div className="ChakScene-actions">
          <button type="submit" className="Button Button--primary" disabled={this.saving}>Сохранить сессию</button>
          <button type="button" className="Button" disabled={this.saving} onclick={() => { this.draft = null; this.error = ''; this.redraw(); }}>Отмена</button>
        </div>
      </form> : <button className="Button Button--link Button--small" type="button"
        onclick={() => {
          this.initialGm = session.gmUsername;
          this.draft = { ...session };
          this.redraw();
        }}>Настройки сессии</button>)}
    </div>;
  }
}
