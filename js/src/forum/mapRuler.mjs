import { validImageSize } from './gridGeometry.mjs';
import { isMapRatio } from './mapViewport.mjs';

const isImagePoint = (point) => isMapRatio(point?.x) && isMapRatio(point?.y);

export function rulerGeometry(start, end, metrics) {
  if (!isImagePoint(start) || !isImagePoint(end) || !metrics) return null;

  const { width, height, cell } = metrics;
  if (!validImageSize(width, height) || !Number.isFinite(cell) || cell <= 0) return null;

  // Source-image pixels are shared by the background, grid, and ruler SVG.
  const x1 = start.x * width;
  const y1 = start.y * height;
  const x2 = end.x * width;
  const y2 = end.y * height;
  const cells = Math.hypot(x2 - x1, y2 - y1) / cell;

  return Number.isFinite(cells) ? { x1, y1, x2, y2, cells } : null;
}
