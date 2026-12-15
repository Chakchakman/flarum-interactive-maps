import { artLayer } from './MapArt';
import { displayRect, imagePoint } from '../mapOrientation.mjs';
import { MARKER_SIZE, sceneBounds, validPosition } from '../sceneEditor.mjs';

function position(item, angle) {
  const { x, y, right, bottom } = displayRect(item, angle);
  return {
    left: x * 100 + '%', top: y * 100 + '%', '--scene-color': item.color,
    fontSize: item.kind === 'marker' ? (item.size ?? MARKER_SIZE) + 'px' : undefined,
    width: right === undefined ? undefined : (right - x) * 100 + '%',
    height: bottom === undefined ? undefined : (bottom - y) * 100 + '%',
  };
}

const prompt = item => item.kind === 'marker' ? 'Название метки' : 'Название области';

function marker(map, editor, item, index, isDraft = false) {
  const drag = editor?.markerDrag;
  const active = drag?.index === index;
  const shown = active && drag.point ? { ...item, ...drag.point } : item;
  const editable = editor && !editor.saving && !editor.naming && (isDraft || !editor.draft);
  const label = item.label.trim() || prompt(item);
  const cancel = event => {
    if (editor.markerDrag?.id === event.pointerId) editor.cancelMarker();
  };
  return <span className={'ChakScene-item ChakScene-item--marker' + (item.visible ? '' : ' is-off')
      + (isDraft ? ' ChakScene-draft' : '') + (active ? ' is-dragging' : '')}
    style={position(shown, map.rotation)}>
    {editable ? <button className="ChakScene-caption" type="button"
      title="Перетащите метку или нажмите для переименования" aria-label={isDraft ? label : 'Переименовать ' + label}
      onpointerdown={event => {
        event.stopPropagation();
        if (event.button !== 0 || !event.isPrimary || editor.markerDrag) return;
        const button = event.currentTarget;
        button.focus({ preventScroll: true });
        button.setPointerCapture(event.pointerId);
        editor.startMarker(map, index, event, button.closest('.ChakMap-canvas').getBoundingClientRect());
      }}
      onpointermove={event => {
        if (!editor.markerDrag) { event.redraw = false; return; }
        editor.moveMarker(event);
      }}
      onpointerup={event => editor.endMarker(event)} onpointercancel={cancel} onlostpointercapture={cancel}
      onkeydown={event => { if (event.key === 'Escape') editor.cancelMarker(); }}
      onclick={event => {
        if (!event.detail || !editor.suppressClick) editor.rename(map, index);
      }}>{label}</button> : label}
  </span>;
}

export function sceneItems(map, editor, metrics) {
  const { draft, index } = editor ?? {};
  const items = draft ? editor.items : map.scene ?? [];
  return <div className="ChakScene-overlay">
    {items.map((item, i) => {
      if (item.kind === 'drawing' || item.kind === 'spell') {
        return i === index && draft ? null : artLayer(item, metrics, map.rotation ?? 0);
      }
      if (i === index && draft && !editor.placement && validPosition(draft)) return null;
      if (item.kind === 'marker') return marker(map, editor, item, i);
      const label = item.label || prompt(item);
      return <span className={`ChakScene-item ChakScene-item--${item.kind}${item.visible ? '' : ' is-off'}`}
        style={position(item, map.rotation)}>
        {editor && !draft && !editor.saving
          ? <button className="ChakScene-caption" type="button" title="Изменить название" aria-label={'Переименовать ' + label}
              onpointerdown={event => event.stopPropagation()} onclick={() => editor.rename(map, i)}>{label}</button>
          : item.label}
      </span>;
    })}
  </div>;
}

// The placement surface is part of the scaled canvas, not the surrounding
// letterbox. Capture keeps a drag going across tokens and outside its bounds.
export function placementSurface(editor, angle) {
  const selection = editor.placement;
  const marker = editor.draft.kind === 'marker';
  const read = event => {
    const canvas = event.currentTarget.getBoundingClientRect();
    const viewport = event.currentTarget.closest('.ChakMap-viewport').getBoundingClientRect();
    const ratio = (v, min, max, start, size) => Math.max(0, Math.min(1, (Math.max(min, Math.min(max, v)) - start) / size));
    return imagePoint({
      x: ratio(event.clientX, viewport.left, viewport.right, canvas.left, canvas.width),
      y: ratio(event.clientY, viewport.top, viewport.bottom, canvas.top, canvas.height),
    }, angle);
  };
  const dragged = event => selection.drag && Math.hypot(
    event.clientX - selection.drag.x, event.clientY - selection.drag.y
  ) >= 4;
  const cancelDrag = event => {
    if (event.pointerId === selection.drag?.id) {
      selection.drag = selection.preview = null;
    }
  };
  return <div className="ChakScene-picker" tabindex="-1"
    oncreate={({ dom }) => {
      dom.focus({ preventScroll: true });
      dom.closest('.ChakMap-viewport').scrollIntoView({ block: 'nearest' });
    }}
    onkeydown={event => { if (event.key === 'Escape') editor.cancel(); }}
    onpointerdown={event => {
      if (event.button !== 0 || !event.isPrimary || selection.drag) return;
      event.preventDefault();
      event.currentTarget.focus({ preventScroll: true });
      event.currentTarget.setPointerCapture(event.pointerId);
      selection.drag = { id: event.pointerId, point: read(event), x: event.clientX, y: event.clientY };
    }}
    onpointermove={event => {
      if (marker || !event.isPrimary || (selection.drag && selection.drag.id !== event.pointerId)
          || (!selection.first && !selection.drag)) { event.redraw = false; return; }
      selection.preview = sceneBounds(selection.first ?? (dragged(event) ? selection.drag.point : null), read(event));
    }}
    onpointerup={event => {
      if (selection.drag?.id !== event.pointerId) return;
      const start = !selection.first && dragged(event) ? selection.drag.point : null;
      cancelDrag(event);
      editor.place(read(event), start);
    }}
    onlostpointercapture={cancelDrag} onpointercancel={cancelDrag}>
    {selection.first && <span className="ChakScene-corner" style={position({ ...selection.first, kind: 'marker' }, angle)} />}
    {selection.preview && <span className="ChakScene-outline" style={position(selection.preview, angle)} />}
  </div>;
}

export function sceneDraft(editor, map) {
  const draft = editor.draft;
  if (!draft || editor.pencil || editor.spell || editor.placement || !validPosition(draft)) return null;
  if (draft.kind === 'marker') return marker(map, editor, draft, editor.index, true);
  return <div className={'ChakScene-item ChakScene-item--' + draft.kind + ' ChakScene-draft'}
    style={position(draft, map.rotation)} />;
}

// Keep the name field inside the viewport, even for a tiny or clipped region.
export function draftCaption(editor, map, layout, viewportWidth, viewportHeight) {
  const { draft, naming, saving } = editor;
  if (!draft || editor.pencil || editor.spell || editor.placement || !validPosition(draft) || !layout.ready) return null;
  if (draft.kind === 'marker' && !naming) return null;
  const box = displayRect(draft, map.rotation);
  const x = layout.left + box.x * layout.width;
  const y = layout.top + box.y * layout.height;
  if (x > viewportWidth || y > viewportHeight ||
      layout.left + (box.right ?? box.x) * layout.width < 0 ||
      layout.top + (box.bottom ?? box.y) * layout.height < 0) return null;
  const width = Math.min(naming ? 284 : 175, viewportWidth - 12);
  const style = {
    left: Math.min(Math.max(6, x), viewportWidth - width - 6) + 'px',
    top: Math.min(Math.max(6, y), viewportHeight - 52) + 'px', width: width + 'px',
  };
  if (!naming) return <div className="ChakScene-inline" style={style}>
    <button className="ChakScene-caption" type="button" title="Изменить название" disabled={saving}
      onpointerdown={e => e.stopPropagation()} onclick={() => editor.rename(map, editor.index)}>
      {draft.label.trim() || prompt(draft)}
    </button>
  </div>;
  return <form className="ChakScene-inline ChakScene-nameForm" style={style}
    onpointerdown={event => event.stopPropagation()} onsubmit={event => editor.submit(event)}
    onkeydown={event => {
      if (event.key === 'Escape' && !event.isComposing && !saving) {
        event.preventDefault();
        editor.cancelRename();
      }
    }}>
    <input className="FormControl" aria-label={prompt(draft)} placeholder={prompt(draft)} maxlength="60"
      value={draft.label} required={draft.kind !== 'fog'} disabled={saving}
      oncreate={({ dom }) => { dom.focus(); dom.select(); }}
      oninput={event => { draft.label = event.target.value; }} />
    <button className="Button Button--primary" type="submit" disabled={saving} aria-label="Сохранить на карте" title="Сохранить (Enter)">✓</button>
    <button className="Button" type="button" disabled={saving} aria-label="Отменить ввод" title="Отменить (Esc)" onclick={() => editor.cancelRename()}>×</button>
    {editor.error && <span role="alert" className="ChakMaps-error">{editor.error}</span>}
  </form>;
}
