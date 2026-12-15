import { newFigure, SpellDraft } from './spellArea.mjs';
import { Pencil } from './pencil.mjs';
import { apiErrorMessage } from './apiResponse.mjs';
import { isMapRatio } from './mapViewport.mjs';
import { displayPoint, imagePoint } from './mapOrientation.mjs';

export const MARKER_SIZE = 11;
const clamp = n => Math.max(0, Math.min(1, n));

export function sceneBounds(a, b) {
  if (!a || !b || a.x === b.x || a.y === b.y) return null;
  return {
    x: Math.min(a.x, b.x), y: Math.min(a.y, b.y),
    right: Math.max(a.x, b.x), bottom: Math.max(a.y, b.y),
  };
}

export function validPosition(item) {
  if (item.kind === 'drawing') return item.strokes.length > 0;
  if (item.kind === 'spell') return item.figures.length > 0;
  return isMapRatio(item.x) && isMapRatio(item.y) && (item.kind === 'marker' ||
    (isMapRatio(item.right) && isMapRatio(item.bottom) && item.right > item.x && item.bottom > item.y));
}

// One draft shared by the inspector and the board. Polling may replace the
// current map while editing; always submit against the version we started on.
export class SceneEditor {
  constructor(write, redraw) {
    this.write = write;
    this.redraw = redraw;
    this.saving = false;
    this.cancel();
  }

  edit(map, index, kind) {
    if (this.saving || this.draft || this.markerDrag) return;
    this.index = index;
    this.version = map.sceneVersion;
    this.items = (map.scene ?? []).slice();
    this.error = '';
    if (index !== null) {
      this.draft = { ...this.items[index] };
    } else if (kind === 'spell') {
      this.draft = { kind, label: 'Заклинание', visible: true, figures: [newFigure(undefined, 0, map.rotation ?? 0)] };
    } else if (kind === 'drawing') {
      this.draft = { kind, label: 'Рисунок', visible: true, strokes: [] };
    } else {
      this.draft = { kind, label: '', visible: true, x: 0.2, y: 0.2, color: kind === 'fog' ? '#1d2434' : '#b04ce0',
        ...(kind === 'marker' ? {} : { right: 0.4, bottom: 0.4 }) };
      this.beginPlacement();
    }
    if (this.draft.kind === 'spell') {
      this.draft.figures = this.draft.figures.map(f => ({ ...f, anchor: { ...f.anchor } }));
      this.spell = new SpellDraft(this.draft.figures);
    } else if (this.draft.kind === 'drawing') {
      this.pencil = new Pencil(this.draft);
    }
  }

  cancel() {
    this.markerDrag = null;
    this.spell = this.pencil = null;
    this.draft = this.placement = this.naming = this.items = null;
    this.error = '';
  }

  startMarker(map, index, event, rect) {
    if (this.markerDrag || this.saving || this.placement || this.naming) return;
    const item = this.draft ?? map.scene[index];
    if (item.kind !== 'marker' || !rect.width || !rect.height) return;
    this.suppressClick = false;
    this.markerDrag = {
      index, id: event.pointerId, left: event.clientX, top: event.clientY, rect,
      origin: displayPoint(item, map.rotation), angle: map.rotation,
      version: map.sceneVersion, items: map.scene, point: null,
    };
  }

  moveMarker(event) {
    const drag = this.markerDrag;
    if (!drag || drag.id !== event.pointerId || this.saving) return;
    const dx = event.clientX - drag.left, dy = event.clientY - drag.top;
    if (!drag.point && Math.hypot(dx, dy) < 4) return;
    // Keep the original grab offset even on a large label or rotated canvas.
    drag.point = imagePoint({
      x: clamp(drag.origin.x + dx / drag.rect.width),
      y: clamp(drag.origin.y + dy / drag.rect.height),
    }, drag.angle);
  }

  cancelMarker() {
    if (this.saving || !this.markerDrag) return;
    this.markerDrag = null;
    this.suppressClick = true;
  }

  async endMarker(event) {
    const drag = this.markerDrag;
    if (!drag || drag.id !== event.pointerId || this.saving) return;
    this.moveMarker(event);
    if (!drag.point) { this.markerDrag = null; return; }
    this.suppressClick = true;
    if (this.draft) {
      Object.assign(this.draft, drag.point);
      this.markerDrag = null;
      return;
    }
    const items = drag.items.slice();
    items[drag.index] = { ...items[drag.index], ...drag.point };
    await this.save(items, drag.version);
    this.markerDrag = null;
  }

  rename(map, index) {
    if (this.saving || this.markerDrag) return;
    const direct = !this.draft;
    if (direct) this.edit(map, index);
    this.naming = { original: this.draft.label, direct };
    this.error = '';
  }

  cancelRename() {
    if (this.naming.direct) return this.cancel();
    this.draft.label = this.naming.original;
    this.naming = null;
    this.error = '';
  }

  beginPlacement() {
    this.naming = null;
    this.error = '';
    this.placement = { first: null, preview: null };
  }

  place(point, start = null) {
    const selection = this.placement;
    if (!selection) return;
    if (this.draft.kind === 'marker') {
      Object.assign(this.draft, point);
    } else {
      const first = start ?? selection.first;
      if (!first) {
        selection.first = point;
        return;
      }
      const rectangle = sceneBounds(first, point);
      if (!rectangle) {
        this.error = 'Выберите два разных угла по диагонали.';
        return;
      }
      Object.assign(this.draft, rectangle);
    }
    this.placement = null;
    this.error = '';
  }

  submit(event) {
    event.preventDefault();
    if (this.saving || this.placement || this.spell?.drag || this.pencil?.drag) return;
    if (!validPosition(this.draft)) {
      this.error = this.pencil ? 'Нарисуйте хотя бы один штрих.' : this.spell ? 'Добавьте фигуру.' : 'Проверьте координаты области.';
      return;
    }
    const label = this.draft.label.trim();
    if (!label && this.draft.kind !== 'fog') {
      this.error = 'Введите название.';
      return;
    }
    const items = this.items.slice();
    items[this.index ?? items.length] = { ...this.draft, label };
    return this.save(items, this.version);
  }

  async save(items, version) {
    if (this.saving) return;
    this.saving = true;
    this.error = '';
    try {
      await this.write(items, version);
      this.cancel();
    } catch (error) {
      this.error = apiErrorMessage(error);
    } finally {
      this.saving = false;
      this.redraw();
    }
  }
}
