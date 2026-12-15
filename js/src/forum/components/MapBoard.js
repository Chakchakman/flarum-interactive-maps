import Component from 'flarum/common/Component';
import { viewportLayout, clampZoom, DEFAULT_ZOOM, mapImagePoint, clampMapPointToViewport } from '../mapViewport.mjs';
import { gridStyle, GRID_OPACITY } from '../gridStyle.mjs';
import { SpellDraft, newFigure } from '../spellArea.mjs';
import { artSurface, pencilControls, spellControls } from './MapArt';
import { apiErrorMessage } from '../apiResponse.mjs';
import { rulerGeometry } from '../mapRuler.mjs';
import { displayMetrics, displayPoint, imagePoint, pointStyle } from '../mapOrientation.mjs';
import { draftCaption, placementSurface, sceneDraft, sceneItems } from './SceneTools';

let patternSequence = 0;
const TOOL_STEPS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
const CELL_DISTANCE = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 });

function rulerOverlay(ruler, geometry, metrics) {
  if (!geometry) return null;
  const { x1, y1, x2, y2 } = geometry;
  const radius = Math.min(metrics.cell / 6, 8);
  return <svg className="ChakMap-ruler" aria-hidden="true"
    viewBox={'0 0 ' + metrics.width + ' ' + metrics.height} preserveAspectRatio="none">
    {ruler.start && <line className={ruler.end ? 'ChakMap-rulerLine' : 'ChakMap-rulerGuide'}
      x1={x1} y1={y1} x2={x2} y2={y2} />}
    {ruler.start && <circle cx={x1} cy={y1} r={radius} />}
    {ruler.end && <circle cx={x2} cy={y2} r={radius} />}
    <circle className="ChakMap-rulerCursor"
      cx={ruler.cursor.x * metrics.width} cy={ruler.cursor.y * metrics.height} r={radius} />
  </svg>;
}

/**
 * One bounded viewport for editor and in-post maps.
 *
 * The canvas uses an explicit scaled width/height (not CSS transform), so
 * getBoundingClientRect() stays correct for both existing token drag handlers.
 * Each board owns independent zoom and pan state.
 */
export default class MapBoard extends Component {
  oninit(vnode) {
    super.oninit(vnode);
    this.patternId = 'chak-map-grid-shared-' + (++patternSequence);
    this.zoomId = 'chak-map-zoom-' + patternSequence;
    this.zoom = DEFAULT_ZOOM;
    this.panX = 0;
    this.panY = 0;
    this.viewportWidth = 0;
    this.viewportHeight = 0;
    this.panDrag = null;
    this.touchNavigation = false;
    this.touches = new Map();
    this.touchOrigin = null;
    this.mapTool = null;
    this.removed = false;
  }

  oncreate(vnode) {
    super.oncreate(vnode);
    this.viewport = vnode.dom.querySelector('.ChakMap-viewport');
    this.measure();
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.measure());
      this.resizeObserver.observe(this.viewport);
    } else {
      this.resizeListener = () => this.measure();
      window.addEventListener('resize', this.resizeListener);
    }
  }

  onremove(vnode) {
    super.onremove(vnode);
    this.removed = true;
    this.resizeObserver?.disconnect();
    if (this.resizeListener) window.removeEventListener('resize', this.resizeListener);
    this.releasePanListeners();
  }

  requestRedraw() {
    if (this.removed) return;
    // Flarum CommentPost suppresses otherwise-stable subtrees.
    this.attrs.invalidateParent?.();
    m.redraw();
  }

  measure() {
    if (!this.viewport || this.removed) return;
    const rect = this.viewport.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0
        && (Math.abs(rect.width - this.viewportWidth) > 0.5
            || Math.abs(rect.height - this.viewportHeight) > 0.5)) {
      this.viewportWidth = rect.width;
      this.viewportHeight = rect.height;
      this.requestRedraw();
    }
  }

  currentLayout() {
    const metrics = displayMetrics(this.attrs.metrics, this.attrs.map.rotation);
    return viewportLayout(
      metrics.width, metrics.height,
      this.viewportWidth, this.viewportHeight,
      this.zoom, this.panX, this.panY
    );
  }

  changeZoom(event) {
    this.zoom = clampZoom(event.target.value);
    const layout = this.currentLayout();
    this.panX = layout.panX;
    this.panY = layout.panY;
    this.requestRedraw();
  }

  fitMap() {
    this.zoom = DEFAULT_ZOOM;
    this.panX = 0;
    this.panY = 0;
    this.requestRedraw();
  }

  beginPan(event) {
    // Preserve normal forum scrolling with the mouse wheel and touch swipes.
    // Only a primary mouse/pen drag on background pans the map.
    if (this.panDrag || (event.pointerType !== 'mouse' && event.pointerType !== 'pen') || event.button !== 0) return;
    if (event.target.closest?.('.ChakMap-token.is-mine')) return;
    const layout = this.currentLayout();
    if (!layout.ready || (layout.width <= this.viewportWidth && layout.height <= this.viewportHeight)) return;

    event.preventDefault();
    this.panDrag = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      panX: layout.panX,
      panY: layout.panY,
    };
    this.panMoveListener = (e) => this.movePan(e);
    this.panEndListener = (e) => this.endPan(e);
    window.addEventListener('pointermove', this.panMoveListener);
    window.addEventListener('pointerup', this.panEndListener);
    window.addEventListener('pointercancel', this.panEndListener);
  }

  movePan(event) {
    if (!this.panDrag || event.pointerId !== this.panDrag.pointerId) return;
    this.panX = this.panDrag.panX + event.clientX - this.panDrag.startX;
    this.panY = this.panDrag.panY + event.clientY - this.panDrag.startY;
    const layout = this.currentLayout();
    this.panX = layout.panX;
    this.panY = layout.panY;
    const canvas = this.viewport?.querySelector('.ChakMap-canvas');
    if (canvas) {
      canvas.style.left = layout.left + 'px';
      canvas.style.top = layout.top + 'px';
    }
  }

  endPan(event) {
    if (!this.panDrag || event.pointerId !== this.panDrag.pointerId) return;
    this.panDrag = null;
    this.releasePanListeners();
    this.requestRedraw();
  }

  releasePanListeners() {
    if (!this.panMoveListener) return;
    window.removeEventListener('pointermove', this.panMoveListener);
    window.removeEventListener('pointerup', this.panEndListener);
    window.removeEventListener('pointercancel', this.panEndListener);
    this.panMoveListener = null;
    this.panEndListener = null;
  }

  toggleMapTool(kind, layout, event) {
    if (this.mapTool?.saving) return;
    this.focusRuler = false;
    this.touchNavigation = false;
    this.touches.clear();
    this.touchOrigin = null;
    if (this.mapTool?.kind === kind) {
      this.mapTool = null;
    } else {
      const point = mapImagePoint(layout, this.viewportWidth / 2, this.viewportHeight / 2);
      if (!point) return;
      this.panDrag = null;
      this.releasePanListeners();
      const { id, backgroundUrl } = this.attrs.map;
      const state = kind === 'ruler'
        ? { cursor: point, start: null, end: null }
        : { spell: new SpellDraft([newFigure(imagePoint(point, this.angle), 0, this.angle)]) };
      this.mapTool = { kind, mapId: id, backgroundUrl, ...state };
      // Keyboard activation of the ruler sends focus straight to the map.
      this.focusRuler = kind === 'ruler' && event?.detail === 0;
    }
    this.requestRedraw();
  }

  touchPosition(event) {
    const rect = this.viewport.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  touchFrame() {
    const [first, second = first] = this.touches.values();
    return {
      x: (first.x + second.x) / 2,
      y: (first.y + second.y) / 2,
      span: Math.hypot(first.x - second.x, first.y - second.y),
    };
  }

  resetTouchOrigin() {
    if (!this.touches.size) { this.touchOrigin = null; return; }
    const frame = this.touchFrame();
    const layout = this.currentLayout();
    this.touchOrigin = { ...frame, zoom: this.zoom, panX: this.panX, panY: this.panY,
      point: mapImagePoint(layout, frame.x, frame.y) };
  }

  touchStart(event) {
    if (this.touches.size >= 2 || !this.currentLayout().ready) return;
    event.preventDefault();
    this.viewport.setPointerCapture(event.pointerId);
    this.touches.set(event.pointerId, this.touchPosition(event));
    this.resetTouchOrigin();
  }

  touchMove(event) {
    if (!this.touches.has(event.pointerId) || !this.touchOrigin) return;
    this.touches.set(event.pointerId, this.touchPosition(event));
    const target = this.touchFrame();
    const origin = this.touchOrigin;
    const metrics = displayMetrics(this.attrs.metrics, this.attrs.map.rotation);
    if (origin.span > 0) {
      this.zoom = clampZoom(Math.round(origin.zoom * target.span / origin.span / 10) * 10);
    }
    if (origin.span > 0 && origin.point) {
      const centered = viewportLayout(metrics.width, metrics.height, this.viewportWidth, this.viewportHeight, this.zoom);
      this.panX = target.x - centered.left - centered.width * origin.point.x;
      this.panY = target.y - centered.top - centered.height * origin.point.y;
    } else {
      this.panX = origin.panX + target.x - origin.x;
      this.panY = origin.panY + target.y - origin.y;
    }
    this.requestRedraw();
  }

  touchEnd(event) {
    if (this.touches.delete(event.pointerId)) this.resetTouchOrigin();
  }

  commitRulerPoint(ruler, point) {
    ruler.cursor = point;
    if (ruler.start && !ruler.end) {
      ruler.end = point;
    } else {
      ruler.start = point;
      ruler.end = null;
    }
  }

  handleMapToolKey(event, ruler, spell, metrics) {
    if (ruler && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault();
      if (!event.repeat) this.commitRulerPoint(ruler, ruler.cursor);
      this.requestRedraw();
      return;
    }
    const step = TOOL_STEPS[event.key];
    if (!Array.isArray(step) || (!ruler && !spell?.active) || spell?.drag) return;
    event.preventDefault();
    const origin = ruler ? ruler.cursor : displayPoint(spell.active.anchor, this.angle);
    const clamp = n => Math.max(0, Math.min(1, n));
    const point = {
      x: clamp(origin.x + step[0] * metrics.cell / metrics.width),
      y: clamp(origin.y + step[1] * metrics.cell / metrics.height),
    };
    if (ruler) ruler.cursor = clampMapPointToViewport(point, this.currentLayout(), this.viewportWidth, this.viewportHeight);
    else spell.active.anchor = imagePoint(point, this.angle);
    this.requestRedraw();
  }

  async publishSpell(event, area) {
    event.preventDefault();
    if (area.saving || !area.label.trim() || !area.spell.active || area.spell.drag) return;
    area.saving = true;
    area.error = '';
    this.requestRedraw();
    try {
      await this.attrs.onSaveSpell({
        kind: 'spell', label: area.label.trim(), figures: area.spell.figures, visible: true,
      });
      if (this.mapTool === area) this.mapTool = null;
    } catch (error) {
      area.error = apiErrorMessage(error);
    } finally {
      area.saving = false;
      this.requestRedraw();
    }
  }

  publishControls(area) {
    if (area.label === undefined) return <button className="Button Button--small" type="button"
      disabled={!area.spell.active} onclick={() => {
        area.label = 'Заклинание';
        this.requestRedraw();
      }}>Сохранить как слой</button>;
    return <form className="ChakArt-row" onsubmit={event => this.publishSpell(event, area)}>
      <label>Название слоя
        <input className="FormControl" maxlength="60" required value={area.label} disabled={area.saving}
          oninput={event => { area.label = event.target.value; this.requestRedraw(); }} />
      </label>
      <button className="Button Button--small Button--primary" type="submit"
        disabled={area.saving || !area.label.trim() || !area.spell.active}>Показать всем</button>
      <button type="button" className="Button Button--small" disabled={area.saving}
        onclick={() => { area.label = undefined; area.error = ''; this.requestRedraw(); }}>Отмена</button>
      <small>Слой появится во всех сообщениях с этой картой.</small>
      {area.error && <p className="ChakMaps-error" role="alert">{area.error}</p>}
    </form>;
  }

  mapToolControls(area, ruler, rulerDistance, layout) {
    return <div className="ChakMap-mapTools">
      <button type="button" className="Button Button--small"
        data-map-tool="area" disabled={area?.saving} aria-pressed={String(!!area)}
        onclick={(event) => this.toggleMapTool('area', layout, event)}>
        Область заклинания
      </button>
      <button type="button" className="Button Button--small"
        data-map-tool="ruler" disabled={area?.saving} aria-pressed={String(!!ruler)}
        onclick={(event) => this.toggleMapTool('ruler', layout, event)}>
        Линейка
      </button>
      {ruler && <>
        <output className="ChakMap-rulerDistance" aria-label="Расстояние в клетках">
          {rulerDistance === null ? '' : CELL_DISTANCE.format(rulerDistance) + ' кл.'}
        </output>
        <p className="ChakMaps-muted ChakMap-toolHint" id={this.zoomId + '-tool-hint'}>
          Выбери две точки на карте. С клавиатуры используй стрелки и Enter.
        </p>
      </>}
      {area && this.attrs.onSaveSpell && this.publishControls(area)}
    </div>;
  }

  view() {
    const { map, gridPatternId, canMoveToken, onTokenPointerDown, readOnly, movePreview, editor, onRotate } = this.attrs;
    const pencil = editor?.pencil;
    const placing = !!(editor?.placement || pencil || editor?.spell);
    const angle = map.rotation ?? 0;
    const metrics = displayMetrics(this.attrs.metrics, angle);
    if (this.angle !== angle) {
      this.angle = angle;
      this.zoom = DEFAULT_ZOOM;
      this.panX = this.panY = 0;
      this.panDrag = this.mapTool = this.touchOrigin = null;
      this.releasePanListeners();
      this.touches.clear();
    }
    const { gridColor, gridLineWidth } = gridStyle(map);
    const patternId = gridPatternId || this.patternId;
    const layout = this.currentLayout();
    if (layout.ready) {
      this.panX = layout.panX;
      this.panY = layout.panY;
    }
    const canvasStyle = layout.ready ? {
      width: layout.width + 'px',
      height: layout.height + 'px',
      left: layout.left + 'px',
      top: layout.top + 'px',
    } : { width: '100%', height: '100%', left: '0', top: '0' };
    const backgroundImage = 'url("' + String(map.backgroundUrl || '').replace(/"/g, '%22') + '")';

    if (!angle) canvasStyle.backgroundImage = backgroundImage;
    const swapped = angle === 90 || angle === 270;

    // Tokens are sized in source-image pixels to scale *with* the image,
    // not independently with the browser window.
    const tokenPixels = Math.min(128, Math.max(16, metrics.cell));
    const canPan = layout.ready && (layout.width > this.viewportWidth || layout.height > this.viewportHeight);
    const canUseTools = this.attrs.mapTools && map.gridEnabled && layout.ready;
    if (this.mapTool && (!canUseTools || this.mapTool.mapId !== map.id
        || this.mapTool.backgroundUrl !== map.backgroundUrl)) this.mapTool = null;
    const tool = this.mapTool;
    const area = tool?.kind === 'area' ? tool : null;
    const ruler = tool?.kind === 'ruler' ? tool : null;
    const spell = editor?.spell ?? area?.spell;
    const art = spell ?? pencil;
    const locked = editor?.saving || area?.saving;
    const redraw = () => this.requestRedraw();
    const nextPosition = index => {
      // Distribute new figures within the visible part even when zoomed in.
      const t = (index - 1) * Math.PI / 4;
      const radius = index > 8 ? 0.3 : index ? 0.14 : 0;
      return mapImagePoint(layout,
        this.viewportWidth / 2 + Math.cos(t) * radius * Math.min(layout.width, this.viewportWidth),
        this.viewportHeight / 2 + Math.sin(t) * radius * Math.min(layout.height, this.viewportHeight));
    };
    if (ruler) {
      ruler.cursor = clampMapPointToViewport(ruler.cursor, layout, this.viewportWidth, this.viewportHeight);
    }
    const measurement = ruler ? rulerGeometry(ruler.start ?? ruler.cursor, ruler.end ?? ruler.cursor, metrics) : null;

    return (
      <div className={'ChakMap-board' + (readOnly ? ' ChakMap-board--readonly' : '')}
        onkeydown={tool || art ? (event) => {
          if (locked) return;
          if (pencil && !pencil.drag && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
            event.preventDefault();
            const { undo, redo } = pencil;
            if (event.shiftKey) pencil.history(redo, undo);
            else pencil.history(undo, redo);
            return;
          }
          if (event.key !== 'Escape') return;
          if (art?.drag) {
            event.preventDefault();
            art.cancelDrag(art.drag.id);
            redraw();
            return;
          }
          if (!tool) return;
          event.preventDefault();
          if (area?.label !== undefined) { area.label = undefined; area.error = ''; redraw(); return; }
          this.toggleMapTool(tool.kind, layout);
          this.viewport?.parentElement?.querySelector('[data-map-tool="' + tool.kind + '"]')?.focus();
        } : undefined}>
        <div className={'ChakMap-viewport' + (tool || placing ? ' is-placing-tool' : canPan ? ' is-pannable' : '')
            + (this.touchNavigation && !placing ? ' is-touch-navigating' : '')}
          onpointerdown={tool || placing ? undefined : (event) => {
            if (this.touchNavigation && event.pointerType === 'touch') this.touchStart(event);
            else this.beginPan(event);
          }}
          onpointermove={this.touchNavigation && !placing ? event => this.touchMove(event) : undefined}
          onpointerup={this.touchNavigation ? event => this.touchEnd(event) : undefined}
          onpointercancel={this.touchNavigation ? event => this.touchEnd(event) : undefined}
          onlostpointercapture={this.touchNavigation ? event => this.touchEnd(event) : undefined}>
          <div className="ChakMap-canvas" style={canvasStyle}
            tabindex={tool || art ? 0 : undefined} role={tool || art ? 'group' : undefined}
            aria-label={ruler ? 'Расположение точек линейки' : spell ? 'Расположение области' : pencil ? 'Рисование на карте' : undefined}
            aria-describedby={tool || art ? this.zoomId + '-tool-hint' : undefined}
            onupdate={ruler && this.focusRuler ? ({ dom }) => {
              this.focusRuler = false;
              dom.focus();
            } : undefined}
            onclick={ruler ? event => {
              const point = mapImagePoint(event.currentTarget.getBoundingClientRect(), event.clientX, event.clientY);
              if (point) { this.commitRulerPoint(ruler, point); redraw(); }
            } : undefined}
            onkeydown={!locked && (ruler || spell) ? event => this.handleMapToolKey(event, ruler, spell, metrics) : undefined}>
            {angle !== 0 && <div className="ChakMap-rotatedBackground" aria-hidden="true" style={{
              backgroundImage, width: (swapped ? layout.height : layout.width) + 'px',
              height: (swapped ? layout.width : layout.height) + 'px',
              transform: 'translate(-50%, -50%) rotate(' + angle + 'deg)',
            }} />}
            {map.gridEnabled && (
              <svg className="ChakMap-grid" aria-hidden="true"
                viewBox={'0 0 ' + metrics.width + ' ' + metrics.height}
                preserveAspectRatio="none">
                <defs>
                  <pattern id={patternId} patternUnits="userSpaceOnUse"
                    x={metrics.offsetX} y={metrics.offsetY}
                    width={metrics.cell} height={metrics.cell}>
                    <path d={'M 0 0 L ' + metrics.cell + ' 0 M 0 0 L 0 ' + metrics.cell}
                      fill="none" stroke={gridColor} stroke-opacity={GRID_OPACITY} stroke-width={gridLineWidth} />
                  </pattern>
                </defs>
                <rect x="0" y="0" width={metrics.width} height={metrics.height}
                  fill={'url(#' + patternId + ')'} />
              </svg>
            )}
            {sceneItems(map, editor, metrics)}
            {editor && sceneDraft(editor, map)}
            {editor?.placement && placementSurface(editor, angle)}
            {art && artSurface(spell, pencil, metrics, angle, redraw, locked, !!editor)}
            {ruler && rulerOverlay(ruler, measurement, metrics)}
            {map.tokens.map((token) => {
              const movable = !readOnly && !placing && !this.touchNavigation && !!canMoveToken?.(token);
              return (
                <img key={token.id} draggable="false"
                  className={'ChakMap-token' + (movable ? ' is-mine' : '') + (token.hidden ? ' is-hidden-token' : '')}
                  src={token.imageUrl}
                  title={token.name + (token.ownerUsername ? ' (@' + token.ownerUsername + ')' : ' (без владельца)')
                    + (token.condition ? ' · ' + token.condition : '')}
                  alt={token.name}
                  style={{
                    ...pointStyle(token, angle),
                    width: tokenPixels / metrics.width * 100 + '%',
                    height: tokenPixels / metrics.height * 100 + '%',
                  }}
                  onpointerdown={movable && !tool ? (event) => {
                    event.stopPropagation();
                    onTokenPointerDown?.(event, token);
                  } : undefined}
                />
              );
            })}
            <div className="ChakScene-conditions">
              {map.tokens.filter(token => token.condition).map(token => <span className="ChakScene-condition"
                key={token.id} style={pointStyle(token, angle)}>
                {token.condition}
              </span>)}
            </div>
            {movePreview && <img draggable="false" className="ChakMap-token ChakMap-movePreview"
              src={movePreview.token.imageUrl} alt={`Цель хода: ${movePreview.token.name}`}
              style={{
                ...pointStyle(movePreview.request, angle),
                width: tokenPixels / metrics.width * 100 + '%',
                height: tokenPixels / metrics.height * 100 + '%',
              }} />}
          </div>
          {editor && draftCaption(editor, map, layout, this.viewportWidth, this.viewportHeight)}
          {editor?.placement && <span className="ChakScene-instruction" role="status">
            {editor.draft.kind === 'marker' ? 'Выберите точку' : editor.placement.first
              ? 'Укажите второй угол' : 'Протяните рамку или выберите два угла'}
          </span>}
        </div>
        <div className="ChakMap-zoom">
          <label for={this.zoomId}>Масштаб</label>
          <input id={this.zoomId} type="range" min="50" max="300" step="10"
            value={this.zoom} oninput={(event) => this.changeZoom(event)}
            aria-label="Масштаб игровой карты" />
          <span className="ChakMap-zoomValue">{this.zoom}%</span>
          <button className="Button Button--small" type="button" onclick={() => this.fitMap()}>
            Вписать
          </button>
          {onRotate && <div className="ChakMap-rotation" role="group" aria-label="Поворот карты для всех участников">
            {[-90, 90].map(step => {
              const label = 'Повернуть карту на 90° ' + (step < 0 ? 'влево' : 'вправо');
              return <button type="button" className="Button Button--small" aria-label={label}
                title={label + ' и вписать для всех участников'} disabled={this.attrs.rotationDisabled}
                onclick={() => onRotate(step)}>{step < 0 ? '↶' : '↷'} 90°</button>;
            })}
          </div>}
          {navigator.maxTouchPoints > 0 && !placing && <button disabled={locked} className="Button Button--small" type="button"
            aria-pressed={String(this.touchNavigation)} onclick={() => {
              this.mapTool = null;
              this.touchNavigation = !this.touchNavigation;
              this.touches.clear();
              this.touchOrigin = null;
              this.requestRedraw();
            }}>Жесты карты</button>}
        </div>
        {canUseTools && this.mapToolControls(area, ruler, ruler?.end ? measurement?.cells ?? null : null, layout)}
        {spell && spellControls(spell, angle, nextPosition, redraw, locked, this.zoomId + '-tool-hint', !!area)}
        {pencil && pencilControls(pencil, locked, this.zoomId + '-tool-hint')}
      </div>
    );
  }
}
