import { validImageSize } from './gridGeometry.mjs';
import { isMapRatio } from './mapViewport.mjs';

const isPositiveFinite = value => Number.isFinite(value) && value > 0;

// Return SVG geometry in the same source-image pixels as the grid's viewBox.
export function spellAreaGeometry(preview, metrics) {
  if (!preview || !metrics) return null;

  const { shape, cells, direction, anchor } = preview;
  const { width, height, cell } = metrics;
  if (!isMapRatio(anchor?.x) || !isMapRatio(anchor?.y)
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
