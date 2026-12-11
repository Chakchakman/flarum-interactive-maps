import { validImageSize } from './gridGeometry.mjs';

const isNormalized = value => Number.isFinite(value) && value >= 0 && value <= 1;
const isPositiveFinite = value => Number.isFinite(value) && value > 0;

// Store the anchor relative to the image, independent of the viewport and its zoom.
export function spellAreaPoint(rect, clientX, clientY) {
  if (!rect || !isPositiveFinite(rect.width) || !isPositiveFinite(rect.height)
      || !Number.isFinite(rect.left) || !Number.isFinite(rect.top)
      || !Number.isFinite(clientX) || !Number.isFinite(clientY)) return null;

  const x = (clientX - rect.left) / rect.width;
  const y = (clientY - rect.top) / rect.height;
  return isNormalized(x) && isNormalized(y) ? { x, y } : null;
}

// Return SVG geometry in the same source-image pixels as the grid's viewBox.
export function spellAreaGeometry(preview, metrics) {
  if (!preview || !metrics) return null;

  const { shape, cells, direction, anchor } = preview;
  const { width, height, cell } = metrics;
  if (!isNormalized(anchor?.x) || !isNormalized(anchor?.y)
      || !Number.isInteger(cells) || cells < 1 || cells > 10
      || !validImageSize(width, height) || !isPositiveFinite(cell)) return null;

  const cx = anchor.x * width;
  const cy = anchor.y * height;
  const size = cells * cell;
  if (!Number.isFinite(size)) return null;

  if (shape === 'circle') return { shape, cx, cy, r: size };
  if (shape === 'square') {
    return { shape, x: cx - size / 2, y: cy - size / 2, width: size, height: size };
  }
  if (shape !== 'cone' || !Number.isInteger(direction)
      || direction < 0 || direction >= 360 || direction % 45 !== 0) return null;

  const angle = direction * Math.PI / 180;
  const startAngle = angle - Math.PI / 4;
  const endAngle = angle + Math.PI / 4;
  const startX = cx + size * Math.cos(startAngle);
  const startY = cy + size * Math.sin(startAngle);
  const endX = cx + size * Math.cos(endAngle);
  const endY = cy + size * Math.sin(endAngle);
  return {
    shape,
    d: `M ${cx} ${cy} L ${startX} ${startY} A ${size} ${size} 0 0 1 ${endX} ${endY} Z`,
  };
}
