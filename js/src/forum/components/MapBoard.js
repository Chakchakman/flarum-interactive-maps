import Component from 'flarum/common/Component';
import { viewportLayout, clampZoom, DEFAULT_ZOOM } from '../mapViewport.mjs';
import { gridStyle, GRID_OPACITY } from '../gridStyle.mjs';
import { spellAreaGeometry, spellAreaPoint } from '../spellArea.mjs';

let patternSequence = 0;
const SPELL_SHAPES = { circle: 'Круг', square: 'Квадрат', cone: 'Конус' };
const SPELL_SIZE_LABELS = { circle: 'Радиус, кл.', square: 'Сторона, кл.', cone: 'Длина, кл.' };
const SPELL_DIRECTIONS = ['Вправо', 'Вниз-вправо', 'Вниз', 'Вниз-влево', 'Влево', 'Вверх-влево', 'Вверх', 'Вверх-вправо'];
const CELL_SIZES = Array.from({ length: 10 }, (_, index) => index + 1);
const AREA_STEPS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

function spellAreaOverlay(geometry, metrics) {
  if (!geometry) return null;
  const { shape, ...attributes } = geometry;
  const element = { circle: 'circle', square: 'rect', cone: 'path' }[shape];
  return <svg className="ChakMap-spellArea" aria-hidden="true"
    viewBox={'0 0 ' + metrics.width + ' ' + metrics.height} preserveAspectRatio="none">
    {m(element, attributes)}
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
    this.spellArea = null;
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
    const { metrics } = this.attrs;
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

  toggleSpellArea(layout) {
    if (this.spellArea) {
      this.spellArea = null;
    } else {
      const anchor = spellAreaPoint(layout, this.viewportWidth / 2, this.viewportHeight / 2);
      if (!anchor) return;
      this.panDrag = null;
      this.releasePanListeners();
      const { id, backgroundUrl } = this.attrs.map;
      this.spellArea = { mapId: id, backgroundUrl, shape: 'circle', cells: 2, direction: 0, anchor };
    }
    this.requestRedraw();
  }

  placeSpellArea(event, area) {
    const anchor = spellAreaPoint(event.currentTarget.getBoundingClientRect(), event.clientX, event.clientY);
    if (!anchor) return;
    area.anchor = anchor;
    this.requestRedraw();
  }

  moveSpellArea(event, area, metrics) {
    const step = AREA_STEPS[event.key];
    if (!Array.isArray(step)) return;
    event.preventDefault();
    const clamp = (value) => Math.max(0, Math.min(1, value));
    area.anchor = {
      x: clamp(area.anchor.x + step[0] * metrics.cell / metrics.width),
      y: clamp(area.anchor.y + step[1] * metrics.cell / metrics.height),
    };
    this.requestRedraw();
  }

  changeSpellArea(area, key, value) {
    area[key] = value;
    this.requestRedraw();
  }

  spellAreaControls(area, layout) {
    return <div className="ChakMap-spellTools">
      <button type="button" className="Button Button--small"
        aria-pressed={String(!!area)} onclick={() => this.toggleSpellArea(layout)}>
        Область заклинания
      </button>
      {area && <>
        <label>Форма области
          <select className="FormControl" value={area.shape}
            onchange={(event) => this.changeSpellArea(area, 'shape', event.target.value)}>
            {Object.entries(SPELL_SHAPES).map(([shape, label]) => <option value={shape}>{label}</option>)}
          </select>
        </label>
        <label>{SPELL_SIZE_LABELS[area.shape]}
          <select className="FormControl" aria-label="Размер области в клетках" value={area.cells}
            onchange={(event) => this.changeSpellArea(area, 'cells', Number(event.target.value))}>
            {CELL_SIZES.map((cells) => <option value={cells}>{cells}</option>)}
          </select>
        </label>
        {area.shape === 'cone' && <label>Направление конуса
          <select className="FormControl" value={area.direction}
            onchange={(event) => this.changeSpellArea(area, 'direction', Number(event.target.value))}>
            {SPELL_DIRECTIONS.map((label, index) => <option value={index * 45}>{label}</option>)}
          </select>
        </label>}
        <p className="ChakMaps-muted ChakMap-spellHint" id={this.zoomId + '-area-hint'}>
          Локальный предпросмотр. Выбери точку на карте или сдвинь область стрелками, когда карта в фокусе.
        </p>
      </>}
    </div>;
  }

  view() {
    const { map, metrics, gridPatternId, canMoveToken, onTokenPointerDown, readOnly, movePreview } = this.attrs;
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
    canvasStyle.backgroundImage = 'url("' + String(map.backgroundUrl || '').replace(/"/g, '%22') + '")';

    // Tokens are sized in source-image pixels to scale *with* the image,
    // not independently with the browser window.
    const tokenPixels = Math.min(128, Math.max(16, metrics.cell));
    const canPan = layout.ready && (layout.width > this.viewportWidth || layout.height > this.viewportHeight);
    const canPreview = this.attrs.spellAreas && map.gridEnabled && layout.ready;
    if (this.spellArea && (!canPreview || this.spellArea.mapId !== map.id
        || this.spellArea.backgroundUrl !== map.backgroundUrl)) this.spellArea = null;
    const area = this.spellArea;

    return (
      <div className={'ChakMap-board' + (readOnly ? ' ChakMap-board--readonly' : '')}
        onkeydown={area ? (event) => {
          if (event.key !== 'Escape') return;
          event.preventDefault();
          this.toggleSpellArea(layout);
          this.viewport?.parentElement?.querySelector('.ChakMap-spellTools button')?.focus();
        } : undefined}>
        {canPreview && this.spellAreaControls(area, layout)}
        <div className={'ChakMap-viewport' + (area ? ' is-placing-area' : canPan ? ' is-pannable' : '')}
          onpointerdown={area ? undefined : (event) => this.beginPan(event)}>
          <div className="ChakMap-canvas" style={canvasStyle}
            tabindex={area ? 0 : undefined} role={area ? 'group' : undefined}
            aria-label={area ? 'Расположение области' : undefined}
            aria-describedby={area ? this.zoomId + '-area-hint' : undefined}
            onclick={area ? (event) => this.placeSpellArea(event, area) : undefined}
            onkeydown={area ? (event) => this.moveSpellArea(event, area, metrics) : undefined}>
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
            {area && spellAreaOverlay(spellAreaGeometry(area, metrics), metrics)}
            {map.tokens.map((token) => {
              const movable = !readOnly && !!canMoveToken?.(token);
              return (
                <img key={token.id} draggable="false"
                  className={'ChakMap-token' + (movable ? ' is-mine' : '')}
                  src={token.imageUrl}
                  title={token.name + (token.ownerUsername ? ' (@' + token.ownerUsername + ')' : ' (без владельца)')}
                  alt={token.name}
                  style={{
                    left: token.x * 100 + '%',
                    top: token.y * 100 + '%',
                    width: tokenPixels / metrics.width * 100 + '%',
                    height: tokenPixels / metrics.height * 100 + '%',
                  }}
                  onpointerdown={movable && !area ? (event) => {
                    event.stopPropagation();
                    onTokenPointerDown?.(event, token);
                  } : undefined}
                />
              );
            })}
            {movePreview && <img draggable="false" className="ChakMap-token ChakMap-movePreview"
              src={movePreview.token.imageUrl} alt={`Цель хода: ${movePreview.token.name}`}
              style={{
                left: movePreview.request.x * 100 + '%',
                top: movePreview.request.y * 100 + '%',
                width: tokenPixels / metrics.width * 100 + '%',
                height: tokenPixels / metrics.height * 100 + '%',
              }} />}
          </div>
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
        </div>
      </div>
    );
  }
}
