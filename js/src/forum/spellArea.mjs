import { validImageSize } from './gridGeometry.mjs';
import { isMapRatio } from './mapViewport.mjs';
import { displayPoint, imagePoint } from './mapOrientation.mjs';

export const MAX_FIGURES = 16;
const palette = ['#63dbff', '#ffad52', '#ac8cff', '#58e8ac', '#ff6c94'];
const clamp = n => Math.min(1, Math.max(0, n));
const degrees = n => (n + 360) % 360;
const radians = n => n * Math.PI / 180;
const validCells = n => Number.isFinite(n) && Number.isInteger(n * 2) && n >= 0.5 && n <= 30;
const centered = shape => shape === 'square' || shape === 'rectangle';

export function newFigure(anchor = { x: 0.5, y: 0.5 }, index = 0, angle = 0) {
  return { shape: 'circle', cells: 2, width: 1, direction: degrees(-angle), aperture: 90,
    anchor, color: palette[index % palette.length], opacity: 35 };
}

// Figures always keep their anchors and headings in the unrotated map frame.
export function projectedFigure(figure, angle) {
  return { ...figure, anchor: displayPoint(figure.anchor, angle), direction: degrees(figure.direction + angle) };
}

export function spellAreaGeometry(preview, metrics) {
  if (!preview || !metrics) return null;
  const { shape, cells, anchor, direction = 0, aperture = 90 } = preview;
  const { width, height, cell } = metrics;
  if (!isMapRatio(anchor?.x) || !isMapRatio(anchor?.y) || !validCells(cells)
      || !validImageSize(width, height) || !Number.isFinite(cell) || cell <= 0) return null;

  const cx = anchor.x * width;
  const cy = anchor.y * height;
  const size = cells * cell;
  if (!Number.isFinite(size)) return null;
  if (shape === 'circle') return { shape, cx, cy, r: size };
  if (!Number.isInteger(direction) || direction < 0 || direction >= 360) return null;
  if (centered(shape) || shape === 'line') {
    const breadth = shape === 'square' ? cells : preview.width;
    if (!validCells(breadth) || !Number.isFinite(breadth * cell)) return null;
    return {
      shape, x: shape === 'line' ? cx : cx - size / 2, y: cy - breadth * cell / 2,
      width: size, height: breadth * cell,
      ...(direction ? { transform: `rotate(${direction} ${cx} ${cy})` } : {}),
    };
  }
  if (shape !== 'cone' || preview.direction === undefined
      || !Number.isInteger(aperture) || aperture < 5 || aperture > 180) return null;
  const start = radians(direction - aperture / 2);
  const end = radians(direction + aperture / 2);
  return {
    shape,
    d: `M ${cx} ${cy} L ${cx + size * Math.cos(start)} ${cy + size * Math.sin(start)} A ${size} ${size} 0 0 1 ${cx + size * Math.cos(end)} ${cy + size * Math.sin(end)} Z`,
  };
}

export function resizeHandle(figure, metrics) {
  const length = figure.cells * metrics.cell / (centered(figure.shape) ? 2 : 1);
  const theta = radians(figure.direction);
  return {
    x: figure.anchor.x + length * Math.cos(theta) / metrics.width,
    y: figure.anchor.y + length * Math.sin(theta) / metrics.height,
  };
}

export class SpellDraft {
  constructor(figures) {
    this.figures = figures;
    this.selected = 0;
  }

  get active() { return this.figures[this.selected]; }

  add(point, angle) {
    if (this.figures.length >= MAX_FIGURES) return;
    this.selected = this.figures.length;
    this.figures.push(newFigure(imagePoint(point, angle), this.selected, angle));
  }

  remove() {
    this.figures.splice(this.selected, 1);
    this.selected = Math.max(0, Math.min(this.selected, this.figures.length - 1));
  }

  start(id, point, index, resize) {
    if (this.drag) return;
    if (Number.isInteger(index) && this.figures[index]) this.selected = index;
    if (!this.active) return;
    this.drag = { id, point, resize, hit: index === this.selected, original: { ...this.active } };
  }

  move(id, point, metrics, angle, finish = false) {
    const drag = this.drag;
    if (drag?.id !== id) return;
    const figure = this.active;
    const origin = displayPoint(drag.original.anchor, angle);
    if (drag.resize) {
      const dx = (point.x - origin.x) * metrics.width, dy = (point.y - origin.y) * metrics.height;
      const cells = Math.hypot(dx, dy) * (centered(figure.shape) ? 2 : 1) / metrics.cell;
      figure.cells = Math.max(0.5, Math.min(30, Math.round(cells * 2) / 2));
      figure.direction = degrees(Math.round(Math.atan2(dy, dx) * 180 / Math.PI) - angle + 360);
    } else {
      const dx = point.x - drag.point.x, dy = point.y - drag.point.y;
      // A click on the current preview still places its center, as in RC1.
      const move = drag.hit && (drag.moved || dx !== 0 || dy !== 0);
      if (move) drag.moved = true;
      if (move || !drag.hit || (finish && this.figures.length === 1)) {
        figure.anchor = imagePoint(move ? { x: clamp(origin.x + dx), y: clamp(origin.y + dy) } : point, angle);
      }
    }
    if (finish) this.drag = null;
  }

  cancelDrag(id) {
    if (this.drag?.id !== id) return;
    Object.assign(this.active, this.drag.original);
    this.drag = null;
  }
}
