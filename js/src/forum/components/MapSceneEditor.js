import Component from 'flarum/common/Component';
import { MARKER_SIZE } from '../sceneEditor.mjs';

const KINDS = { marker: 'Метка', overlay: 'Слой', fog: 'Область тумана', spell: 'Заклинание', drawing: 'Рисунок' };
const COORDINATES = { x: 'Слева, %', y: 'Сверху, %', right: 'Справа, %', bottom: 'Снизу, %' };
const percent = value => String(Math.round(value * 100000) / 1000);

export default class MapSceneEditor extends Component {
  view() {
    const { map, editor } = this.attrs;
    const items = map.scene ?? [];
    const { draft, saving, placement, spell, pencil } = editor;
    const art = spell ?? pencil;
    const reorder = (index, step) => {
      const next = items.slice();
      const other = index + step;
      [next[index], next[other]] = [next[other], next[index]];
      void editor.save(next, map.sceneVersion);
    };
    return <section className="ChakMaps-panel ChakScene-editor" aria-label="Слои карты">
      <h3>Метки и слои</h3>
      {!draft && <>
        <div className="ChakScene-actions">
          <button type="button" className="Button Button--small" disabled={saving || items.length >= 60} onclick={() => editor.edit(map, null, 'marker')}>Добавить метку</button>
          <button type="button" className="Button Button--small" disabled={saving || items.length >= 60} onclick={() => editor.edit(map, null, 'overlay')}>Добавить слой</button>
          <button type="button" className="Button Button--small" disabled={saving || items.length >= 60} onclick={() => editor.edit(map, null, 'fog')}>Добавить туман</button>
          <button type="button" className="Button Button--small" disabled={saving || items.length >= 60}
            onclick={() => editor.edit(map, null, 'spell')}>Область заклинания</button>
          <button type="button" className="Button Button--small" disabled={saving || items.length >= 60}
            onclick={() => editor.edit(map, null, 'drawing')}><i className="fas fa-pencil-alt" aria-hidden="true" /> Карандаш</button>
        </div>
        {items.length > 0 && <ul className="ChakScene-list">
          {items.map((item, index) => <li>
            <button type="button" className="ChakScene-listName" disabled={saving} title="Изменить название"
              onclick={() => { editor.edit(map, index); this.focusName = true; }}>{item.label || KINDS[item.kind]}</button>
            <small>{KINDS[item.kind]} · {item.visible ? 'Включено' : 'Выключено'}</small>
            <div className="ChakScene-actions">
              <button type="button" className="Button Button--small" disabled={saving} onclick={() => editor.edit(map, index)}>Изменить</button>
              <button type="button" className="Button Button--small" aria-label={'Поднять слой: ' + (item.label || KINDS[item.kind])}
                disabled={saving || index === 0} onclick={() => reorder(index, -1)}>↑</button>
              <button type="button" className="Button Button--small" aria-label={'Опустить слой: ' + (item.label || KINDS[item.kind])}
                disabled={saving || index === items.length - 1} onclick={() => reorder(index, 1)}>↓</button>
            </div>
          </li>)}
        </ul>}
      </>}
      {draft && <form className="ChakScene-form" onsubmit={event => editor.submit(event)}>
        <label>Название
          <input className="FormControl" required={draft.kind !== 'fog'} maxlength="60" value={draft.label} disabled={saving}
            oncreate={({ dom }) => { if (this.focusName) { this.focusName = false; dom.focus(); dom.select(); } }}
            oninput={event => { draft.label = event.target.value; }} />
        </label>
        {!art && draft.kind !== 'fog' && <label>Цвет
          <input type="color" value={draft.color} disabled={saving} onchange={event => { draft.color = event.target.value; }} />
        </label>}
        {draft.kind === 'marker' && <label>Размер метки · {draft.size ?? MARKER_SIZE} px
          <input type="range" aria-label="Размер метки" min="10" max="32" step="1"
            value={draft.size ?? MARKER_SIZE} disabled={saving} oninput={event => draft.size = event.target.valueAsNumber} />
        </label>}
        <label><input type="checkbox" checked={draft.visible} disabled={saving} onchange={event => { draft.visible = event.target.checked; }} />
          {draft.kind === 'fog' ? 'Закрыть область туманом' : 'Показывать участникам'}
        </label>
        {art && <p className="ChakMaps-muted" role="status">
          {spell ? 'Фигур в слое · ' + spell.figures.length : 'Штрихов в слое · ' + draft.strokes.length}.
          {' '}Инструменты под картой. {draft.visible
            ? 'После сохранения слой появится во всех сообщениях с этой картой.'
            : 'После сохранения слой будет скрыт от игроков.'}
        </p>}
        {!art && <>
          <div className="ChakScene-coordinates">
            {Object.entries(COORDINATES).filter(([axis]) => axis in draft).map(([axis, label]) => <label>{label}
              <input className="FormControl" type="number" min="0" max="100" step="any" required disabled={saving}
                value={Number.isFinite(draft[axis]) ? percent(draft[axis]) : ''}
                oninput={event => { editor.placement = null; draft[axis] = event.target.valueAsNumber / 100; }} />
            </label>)}
          </div>
          <button type="button" className="Button" aria-pressed={String(!!placement)}
            disabled={saving} onclick={() => { if (placement) editor.placement = null; else editor.beginPlacement(); }}>
            {placement ? 'Отменить выбор точки' : 'Указать на карте'}</button>
          <p className="ChakMaps-muted" role="status">{placement
            ? placement.first ? 'Выберите второй угол' : draft.kind === 'marker' ? 'Выберите точку на карте' : 'Протяните рамку на карте или укажите два угла.'
            : draft.kind === 'marker' ? 'Перетащите метку или нажмите на неё, чтобы изменить название.'
            : 'Нажмите на подпись на карте, чтобы изменить название.'}</p>
          {draft.kind === 'fog' && <p className="ChakMaps-muted">{map.supportsFog === false
            ? 'Для защиты скрытых мест сохраните саму карту на форуме через «Загрузить новый фон». Отдельная картинка тумана не нужна.'
            : 'Игроки увидят закрытую область. Название тумана видно только ведущему.'}</p>}
        </>}
        <div className="ChakScene-actions">
          <button type="submit" className="Button Button--primary" disabled={saving || !!placement || !!art?.drag}>Сохранить слой</button>
          <button type="button" className="Button" disabled={saving} onclick={() => editor.cancel()}>Отмена</button>
          {editor.index !== null && <button type="button" className="Button" disabled={saving}
            onclick={() => {
              if (window.confirm('Удалить этот слой?')) void editor.save(editor.items.filter((_item, index) => index !== editor.index), editor.version);
            }}>Удалить слой</button>}
        </div>
      </form>}
      {editor.error && <p role="alert" className="ChakMaps-error">{editor.error}</p>}
    </section>;
  }
}
