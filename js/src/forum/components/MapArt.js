import { MAX_FIGURES, projectedFigure, resizeHandle, spellAreaGeometry } from '../spellArea.mjs';
import { strokePath } from '../pencil.mjs';

const SHAPES = { circle: 'Круг', square: 'Квадрат', cone: 'Конус', rectangle: 'Прямоугольник', line: 'Линия' };
const SIZES = { circle: 'Радиус, кл.', square: 'Сторона, кл.' };
const DIRECTIONS = ['Вправо', 'Вниз-вправо', 'Вниз', 'Вниз-влево', 'Влево', 'Вверх-влево', 'Вверх', 'Вверх-вправо'];
const CELLS = Array.from({ length: 60 }, (_, i) => (i + 1) / 2);
const position = p => ({ left: p.x * 100 + '%', top: p.y * 100 + '%' });

function figureShape(figure, index, metrics, angle, selected) {
  const geometry = spellAreaGeometry(projectedFigure(figure, angle), metrics);
  if (!geometry) return null;
  const { shape, ...attributes } = geometry;
  const element = shape === 'circle' ? 'circle' : shape === 'cone' ? 'path' : 'rect';
  return m(element, {
    ...attributes, 'data-figure': index, className: selected ? 'is-selected' : '',
    fill: figure.color, 'fill-opacity': figure.opacity / 100, stroke: figure.color,
  });
}

export function artLayer(item, metrics, angle, active, pencil) {
  const spell = item.kind === 'spell';
  const strokes = pencil?.drag ? [...item.strokes, pencil.drag.stroke] : item.strokes;
  return <svg className={'ChakArt-layer ' + (spell ? 'ChakArt-spells' : 'ChakArt-drawing')
      + (active && spell ? ' ChakMap-spellArea' : '') + (item.visible === false && !active ? ' is-off' : '')}
    aria-hidden="true" viewBox={'0 0 ' + metrics.width + ' ' + metrics.height} preserveAspectRatio="none">
    {spell ? item.figures.map((figure, index) => figureShape(figure, index, metrics, angle, index === active?.selected))
      : strokes.map((stroke, index) => <path data-stroke={index} d={strokePath(stroke, metrics, angle)}
          stroke={stroke.color} stroke-width={stroke.width} fill="none" stroke-linecap="round" stroke-linejoin="round" />)}
  </svg>;
}

// A separate pointer surface keeps both tools above tokens and scene labels.
// Its coordinates exclude the letterbox and use the zoomed canvas dimensions.
export function artSurface(spell, pencil, metrics, angle, redraw, disabled, editor) {
  const tool = spell ?? pencil;
  const figure = spell?.active && projectedFigure(spell.active, angle);
  const point = event => {
    const rect = event.currentTarget.getBoundingClientRect();
    const view = event.currentTarget.closest('.ChakMap-viewport').getBoundingClientRect();
    const clamp = (n, min, max) => Math.max(min, Math.min(n, max));
    return {
      x: clamp((clamp(event.clientX, view.left, view.right) - rect.left) / rect.width, 0, 1),
      y: clamp((clamp(event.clientY, view.top, view.bottom) - rect.top) / rect.height, 0, 1),
    };
  };
  const move = (event, finish) => {
    if (tool.drag?.id !== event.pointerId || disabled) { event.redraw = false; return; }
    if (spell) spell.move(event.pointerId, point(event), metrics, angle, finish);
    else pencil.move(event.pointerId, point(event), finish);
    redraw();
  };
  const cancel = event => {
    if (tool.drag?.id !== event.pointerId) return;
    tool.cancelDrag(event.pointerId);
    redraw();
  };
  return <div className={'ChakArt-surface' + (pencil?.erasing ? ' is-erasing' : '')}
    oncreate={editor ? ({ dom }) => dom.closest('.ChakMap-viewport').scrollIntoView({ block: 'nearest' }) : undefined}
    // Chrome can otherwise treat a quick pen stroke as a fling and swallow
    // the next tap on Save. Limit gesture suppression to the drawing surface.
    ontouchstart={event => { if (event.cancelable) event.preventDefault(); event.redraw = false; }}
    onpointerdown={event => {
      if (disabled || tool.drag || !event.isPrimary || event.button !== 0) return;
      event.preventDefault();
      const surface = event.currentTarget;
      surface.closest('.ChakMap-canvas').focus({ preventScroll: true });
      if (pencil?.erasing) {
        pencil.erase(Number(event.target.dataset.stroke));
      } else {
        surface.setPointerCapture(event.pointerId);
        if (spell) spell.start(event.pointerId, point(event), Number(event.target.dataset.figure), !!event.target.dataset.resize);
        else pencil.start(event.pointerId, point(event), angle, surface.getBoundingClientRect());
      }
      redraw();
    }}
    onpointermove={event => move(event, false)} onpointerup={event => move(event, true)}
    onpointercancel={cancel} onlostpointercapture={cancel}>
    {artLayer(spell ? { kind: 'spell', figures: spell.figures } : pencil.draft, metrics, angle, tool, pencil)}
    {figure && <span aria-hidden="true" className="ChakArt-anchor" style={position(figure.anchor)} data-figure={spell.selected} />}
    {figure && <span aria-hidden="true" className="ChakArt-resize" data-resize="1"
      title="Потяните для изменения размера и поворота" style={position(resizeHandle(figure, metrics))} />}
  </div>;
}

function colorField(label, value, change) {
  return <label>{label}
    <input type="color" aria-label={label} value={value} oninput={e => change(e.target.value)} />
  </label>;
}

function slider(label, value, min, max, unit, change) {
  return <label className="ChakArt-slider">{label} · {value}{unit}
    <input type="range" aria-label={label} value={value} min={min} max={max}
      oninput={e => change(e.target.valueAsNumber)} />
  </label>;
}

function cellsField(label, ariaLabel, value, change) {
  return <label>{label}
    <select className="FormControl" aria-label={ariaLabel} value={value} onchange={event => change(Number(event.target.value))}>
      {CELLS.map(n => <option value={n}>{String(n).replace('.', ',')}</option>)}
    </select>
  </label>;
}

export function spellControls(spell, angle, nextPosition, redraw, disabled, hintId, personal) {
  const { figures, active: selected } = spell;
  const change = (key, value) => { if (spell.active) spell.active[key] = value; redraw(); };
  const direction = selected && (selected.direction + angle) % 360;
  const rotate = value => change('direction', (value + 360 - angle) % 360);
  const cone = selected?.shape === 'cone';
  const wide = selected?.shape === 'rectangle' || selected?.shape === 'line';
  const add = () => {
    const point = nextPosition(figures.length);
    if (!point) return;
    spell.add(point, angle);
    redraw();
  };
  return <fieldset className="ChakArt-tools" disabled={disabled || !!spell.drag} aria-label="Настройки заклинания">
    <div className="ChakArt-row">
      {figures.length > 1 && <select className="FormControl" aria-label="Выбранная фигура" value={spell.selected}
        onchange={e => { spell.selected = Number(e.target.value); redraw(); }}>
        {figures.map((f, i) => <option value={i}>{i + 1} · {SHAPES[f.shape]}</option>)}
      </select>}
      <button type="button" className="Button Button--small" disabled={figures.length >= MAX_FIGURES} onclick={add}>
        <i className="fas fa-plus" aria-hidden="true" /> Добавить фигуру
      </button>
      {selected && <button type="button" className="Button Button--small" onclick={() => { spell.remove(); redraw(); }}>
        Удалить фигуру
      </button>}
      <small>{figures.length} / {MAX_FIGURES}</small>
    </div>
    {selected && <div className="ChakArt-row">
      <label>Форма области
        <select className="FormControl" value={selected.shape} onchange={e => change('shape', e.target.value)}>
          {Object.entries(SHAPES).map(([shape, label]) => <option value={shape}>{label}</option>)}
        </select>
      </label>
      {cellsField(SIZES[selected.shape] ?? 'Длина, кл.', 'Размер области в клетках', selected.cells, n => change('cells', n))}
      {wide && cellsField('Ширина, кл.', 'Ширина области в клетках', selected.width, n => change('width', n))}
      {colorField('Цвет', selected.color, c => change('color', c))}
      {slider('Заливка', selected.opacity, 10, 90, '%', n => change('opacity', n))}
      {cone && <label>Направление конуса
        <select className="FormControl" value={direction} onchange={e => rotate(Number(e.target.value))}>
          {direction % 45 !== 0 && <option value={direction}>{direction}°</option>}
          {DIRECTIONS.map((label, i) => <option value={i * 45}>{label}</option>)}
        </select>
      </label>}
      {selected.shape !== 'circle' && slider('Поворот', direction, 0, 359, '°', rotate)}
      {cone && slider('Угол конуса', selected.aperture, 5, 180, '°', n => change('aperture', n))}
    </div>}
    <p className="ChakMaps-muted ChakMap-toolHint" id={hintId}>
      {personal && 'Видно только вам. '}{selected
        ? 'Перетащите фигуру или сдвиньте стрелками. Потяните за ромб, чтобы изменить размер и направление.'
        : 'Добавьте фигуру, чтобы начать.'}
    </p>
  </fieldset>;
}

export function pencilControls(pencil, disabled, hintId) {
  const { undo, redo, draft, erasing } = pencil;
  return <fieldset className="ChakArt-tools" aria-label="Рисование" disabled={disabled || !!pencil.drag}>
    <div className="ChakArt-row">
      <button type="button" className="Button Button--small" aria-pressed={String(!erasing)}
        onclick={() => { pencil.erasing = false; }}><i className="fas fa-pencil-alt" aria-hidden="true" /> Карандаш</button>
      <button type="button" className="Button Button--small" aria-pressed={String(erasing)}
        onclick={() => { pencil.erasing = true; }}><i className="fas fa-eraser" aria-hidden="true" /> Ластик</button>
      {colorField('Цвет линии', pencil.color, c => { pencil.color = c; pencil.erasing = false; })}
      {slider('Толщина', pencil.width, 1, 24, ' px', n => { pencil.width = n; pencil.erasing = false; })}
      <button type="button" className="Button Button--small" disabled={!undo.length}
        onclick={() => pencil.history(undo, redo)}>Шаг назад</button>
      <button type="button" className="Button Button--small" disabled={!redo.length}
        onclick={() => pencil.history(redo, undo)}>Шаг вперёд</button>
      <button type="button" className="Button Button--small" disabled={!draft.strokes.length}
        onclick={() => pencil.replace([])}>Очистить</button>
    </div>
    <p className="ChakMaps-muted" id={hintId} role="status">{pencil.limit || (erasing
      ? 'Нажмите на штрих, чтобы стереть его целиком.'
      : 'Рисуйте на карте мышью, пером или пальцем. Участники увидят рисунок после сохранения слоя.')}</p>
  </fieldset>;
}
