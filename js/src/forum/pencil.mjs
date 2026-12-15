import { displayPoint, imagePoint } from './mapOrientation.mjs';

export const STROKE_LIMIT = 128;
export const POINT_LIMIT = 3500;
const units = 10000;

export function strokePath(stroke, metrics, angle) {
  const path = stroke.points.map(([x, y]) => {
    const p = displayPoint({ x: x / units, y: y / units }, angle);
    return (p.x * metrics.width).toFixed(2) + ' ' + (p.y * metrics.height).toFixed(2);
  });
  return 'M' + path.join(' L') + (path.length === 1 ? ' l0 0' : '');
}

// Integer units keep a precise but bounded drawing in the existing TEXT column.
// Snapshots share completed strokes. Only the current gesture can append points.
export class Pencil {
  constructor(draft) {
    this.draft = draft;
    this.color = draft.strokes.at(-1)?.color ?? '#ffb443';
    this.width = draft.strokes.at(-1)?.width ?? 5;
    this.undo = [];
    this.redo = [];
    this.erasing = false;
    this.limit = '';
  }

  history(from, to) {
    if (this.drag || !from.length) return;
    to.push(this.draft.strokes);
    this.draft.strokes = from.pop();
    this.limit = '';
  }

  replace(strokes) {
    this.undo.push(this.draft.strokes);
    if (this.undo.length > 40) this.undo.shift();
    this.redo = [];
    this.draft.strokes = strokes;
    this.limit = '';
  }

  erase(index) {
    if (!this.erasing || this.drag || !this.draft.strokes[index]) return;
    this.replace(this.draft.strokes.filter((_, i) => i !== index));
  }

  start(id, point, angle, rect) {
    if (this.drag || this.erasing) return;
    const strokes = this.draft.strokes;
    const remaining = POINT_LIMIT - strokes.reduce((count, s) => count + s.points.length, 0);
    if (strokes.length >= STROKE_LIMIT || !remaining) {
      this.limit = 'Слой заполнен. Сохраните его и начните новый рисунок.';
      return;
    }
    this.drag = { id, angle, rect, remaining, stroke: { width: this.width, color: this.color, points: [] } };
    this.move(id, point);
  }

  move(id, point, finish = false) {
    const drag = this.drag;
    if (drag?.id !== id) return;
    const { last, stroke, rect, angle } = drag;
    const distance = last ? Math.hypot((last.x - point.x) * rect.width, (last.y - point.y) * rect.height) : Infinity;
    if (distance >= 2 || (finish && distance > 0)) {
      const p = imagePoint(point, angle);
      const pair = [Math.round(p.x * units), Math.round(p.y * units)];
      if (stroke.points.length < drag.remaining) stroke.points.push(pair);
      drag.last = point;
    }
    if (finish) {
      this.replace([...this.draft.strokes, stroke]);
      this.drag = null;
    }
    if (stroke.points.length >= drag.remaining) this.limit = 'Достигнут предел точек. Сохраните слой и начните новый.';
  }

  cancelDrag(id) {
    if (this.drag?.id === id) this.drag = null;
  }
}
