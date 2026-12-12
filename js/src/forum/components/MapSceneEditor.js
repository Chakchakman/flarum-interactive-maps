import Component from 'flarum/common/Component';
import { displayError } from '../api';

const KINDS = { marker: 'Метка', overlay: 'Слой', fog: 'Область тумана' };
const COORDINATES = { x: 'Слева, %', y: 'Сверху, %', right: 'Справа, %', bottom: 'Снизу, %' };
const percent = value => String(Math.round(value * 100000) / 1000);

export default class MapSceneEditor extends Component {
  oninit(vnode) {
    super.oninit(vnode);
    this.draft = null;
    this.error = '';
    this.saving = false;
    this.picking = false;
  }

  onremove(vnode) {
    this.attrs.pickPoint(null);
    super.onremove(vnode);
  }

  edit(index, kind) {
    const { map } = this.attrs;
    this.attrs.pickPoint(null);
    this.picking = false;
    this.index = index;
    this.version = map.sceneVersion;
    this.items = (map.scene ?? []).slice();
    this.draft = index === null ? {
      kind, label: '', visible: true, x: 0.2, y: 0.2, right: 0.4, bottom: 0.4, color: '#b04ce0',
    } : { ...this.items[index] };
    this.error = '';
  }

  cancel() {
    this.draft = null;
    this.error = '';
    this.picking = false;
    this.attrs.pickPoint(null);
  }

  beginPlacement() {
    if (this.picking) {
      this.attrs.pickPoint(null);
      this.picking = false;
      return;
    }
    const draft = this.draft;
    let first = null;
    this.picking = true;
    this.attrs.pickPoint(point => {
      if (draft.kind === 'marker') {
        Object.assign(draft, point);
      } else if (first === null) {
        first = point;
        this.picking = 'second';
        return;
      } else {
        draft.x = Math.min(first.x, point.x);
        draft.y = Math.min(first.y, point.y);
        draft.right = Math.max(first.x, point.x);
        draft.bottom = Math.max(first.y, point.y);
      }
      this.picking = false;
      this.attrs.pickPoint(null);
    });
  }

  async save(items, version) {
    if (this.saving) return;
    this.saving = true;
    this.error = '';
    try {
      await this.attrs.save(items, version);
      this.cancel();
    } catch (error) {
      this.error = displayError(error);
    } finally {
      this.saving = false;
      m.redraw();
    }
  }

  submit(event) {
    event.preventDefault();
    const items = this.items.slice();
    if (this.index === null) items.push(this.draft);
    else items[this.index] = this.draft;
    void this.save(items, this.version);
  }

  reorder(index, step) {
    const { map } = this.attrs;
    const items = map.scene.slice();
    const other = index + step;
    [items[index], items[other]] = [items[other], items[index]];
    void this.save(items, map.sceneVersion);
  }

  view() {
    const { map } = this.attrs;
    const items = map.scene ?? [];
    const draft = this.draft;
    return <section className="ChakMaps-panel ChakScene-editor" aria-label="Слои карты">
      <h3>Метки и слои</h3>
      {!draft && <>
        <div className="ChakScene-actions">
          <button type="button" className="Button Button--small" disabled={this.saving || items.length >= 60} onclick={() => this.edit(null, 'marker')}>Добавить метку</button>
          <button type="button" className="Button Button--small" disabled={this.saving || items.length >= 60} onclick={() => this.edit(null, 'overlay')}>Добавить слой</button>
          <button type="button" className="Button Button--small" disabled={this.saving || items.length >= 60} onclick={() => this.edit(null, 'fog')}>Добавить туман</button>
        </div>
        {items.length > 0 && <ul className="ChakScene-list">
          {items.map((item, index) => <li>
            <strong>{item.label || KINDS[item.kind]}</strong>
            <small>{KINDS[item.kind]} · {item.visible ? 'Включено' : 'Выключено'}</small>
            <div className="ChakScene-actions">
              <button type="button" className="Button Button--small" disabled={this.saving} onclick={() => this.edit(index)}>Изменить</button>
              <button type="button" className="Button Button--small" aria-label={'Поднять слой: ' + (item.label || KINDS[item.kind])}
                disabled={this.saving || index === 0} onclick={() => this.reorder(index, -1)}>↑</button>
              <button type="button" className="Button Button--small" aria-label={'Опустить слой: ' + (item.label || KINDS[item.kind])}
                disabled={this.saving || index === items.length - 1} onclick={() => this.reorder(index, 1)}>↓</button>
            </div>
          </li>)}
        </ul>}
      </>}
      {draft && <form className="ChakScene-form" onsubmit={event => this.submit(event)}>
        <label>Название
          <input className="FormControl" required={draft.kind !== 'fog'} maxlength="60" value={draft.label}
            oninput={event => { draft.label = event.target.value; }} />
        </label>
        {draft.kind !== 'fog' && <label>Цвет
          <input type="color" value={draft.color} onchange={event => { draft.color = event.target.value; }} />
        </label>}
        <label><input type="checkbox" checked={draft.visible} onchange={event => { draft.visible = event.target.checked; }} />
          {draft.kind === 'fog' ? 'Закрыть область туманом' : 'Показывать участникам'}
        </label>
        <div className="ChakScene-coordinates">
          {Object.entries(COORDINATES).filter(([axis]) => axis in draft
            && (draft.kind !== 'marker' || axis === 'x' || axis === 'y')).map(([axis, label]) => <label>{label}
              <input className="FormControl" type="number" min="0" max="100" step="any" required
                value={Number.isFinite(draft[axis]) ? percent(draft[axis]) : ''}
                oninput={event => { draft[axis] = event.target.valueAsNumber / 100; }} />
            </label>)}
        </div>
        <button type="button" className="Button" aria-pressed={this.picking ? 'true' : 'false'}
          disabled={this.saving} onclick={() => this.beginPlacement()}>{this.picking ? 'Отменить выбор точки' : 'Указать на карте'}</button>
        {this.picking && <p role="status">{this.picking === 'second' ? 'Выберите второй угол'
          : draft.kind === 'marker' ? 'Выберите точку' : 'Выберите первый угол'}</p>}
        {draft.kind === 'fog' && <p className="ChakMaps-muted">Для тумана нужен фон, загруженный на форум.</p>}
        <div className="ChakScene-actions">
          <button type="submit" className="Button Button--primary" disabled={this.saving || !!this.picking}>Сохранить слой</button>
          <button type="button" className="Button" disabled={this.saving} onclick={() => this.cancel()}>Отмена</button>
          {this.index !== null && <button type="button" className="Button" disabled={this.saving}
            onclick={() => {
              if (window.confirm('Удалить этот слой?')) void this.save(this.items.filter((_item, index) => index !== this.index), this.version);
            }}>Удалить слой</button>}
        </div>
      </form>}
      {this.error && <p role="alert" className="ChakMaps-error">{this.error}</p>}
    </section>;
  }
}
