// Coordinates in the API, including fog and moves waiting for approval, always
// use the unrotated image. Only the viewport works in display coordinates.
export function displayPoint({ x, y }, angle) {
  switch (angle) {
    case 90: return { x: 1 - y, y: x };
    case 180: return { x: 1 - x, y: 1 - y };
    case 270: return { x: y, y: 1 - x };
    default: return { x, y };
  }
}

export function imagePoint(point, angle) {
  return displayPoint(point, 360 - angle);
}

export function displayRect(item, angle) {
  const start = displayPoint(item, angle);
  if (item.kind === 'marker') return start;
  const end = displayPoint({ x: item.right, y: item.bottom }, angle);
  return {
    x: Math.min(start.x, end.x), y: Math.min(start.y, end.y),
    right: Math.max(start.x, end.x), bottom: Math.max(start.y, end.y),
  };
}

export function displayMetrics(metrics, angle) {
  if (!angle) return metrics;
  const { width, height, offsetX, offsetY } = metrics;
  const swapped = angle === 90 || angle === 270;
  const horizontal = swapped ? height : width;
  const vertical = swapped ? width : height;
  return {
    ...metrics,
    width: horizontal, height: vertical, aspectRatio: horizontal + ' / ' + vertical,
    offsetX: [offsetX, height - offsetY, width - offsetX, offsetY][angle / 90],
    offsetY: [offsetY, offsetX, height - offsetY, width - offsetX][angle / 90],
  };
}

export function pointStyle(point, angle) {
  const { x, y } = displayPoint(point, angle);
  return { left: x * 100 + '%', top: y * 100 + '%' };
}

export function dragToken({ token, element, rect, angle }, event) {
  const clamp = n => Math.max(0, Math.min(1, n));
  const point = imagePoint({
    x: clamp((event.clientX - rect.left) / rect.width),
    y: clamp((event.clientY - rect.top) / rect.height),
  }, angle);
  Object.assign(token, point);
  Object.assign(element.style, pointStyle(token, angle));
}
