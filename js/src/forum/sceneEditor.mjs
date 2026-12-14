import { apiErrorMessage } from './apiResponse.mjs';
import { isMapRatio } from './mapViewport.mjs';

export function sceneBounds(a, b) {
  if (!a || !b || a.x === b.x || a.y === b.y) return null;
  return {
    x: Math.min(a.x, b.x), y: Math.min(a.y, b.y),
    right: Math.max(a.x, b.x), bottom: Math.max(a.y, b.y),
  };
}

export function validPosition(item) {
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
    if (this.saving || this.draft) return;
    this.index = index;
    this.version = map.sceneVersion;
    this.items = (map.scene ?? []).slice();
    this.draft = index === null
      ? { kind, label: '', visible: true, x: 0.2, y: 0.2, color: kind === 'fog' ? '#1d2434' : '#b04ce0',
        ...(kind === 'marker' ? {} : { right: 0.4, bottom: 0.4 }) }
      : { ...this.items[index] };
    this.error = '';
    if (index === null) this.beginPlacement();
  }

  cancel() {
    this.draft = this.placement = this.naming = this.items = null;
    this.error = '';
  }

  rename(map, index) {
    if (this.saving) return;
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
    if (this.saving || this.placement) return;
    if (!validPosition(this.draft)) {
      this.error = 'Проверьте координаты области.';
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
