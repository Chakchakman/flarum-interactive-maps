<?php

namespace ChakChakman\InteractiveMaps\Models;

/** Only numeric geometry and palette values are stored. No SVG or path strings. */
final class MapArt
{
    private static function number(mixed $n, float $min, float $max): bool
    {
        return (is_int($n) || is_float($n)) && is_finite($n) && $n >= $min && $n <= $max;
    }

    private static function cells(mixed $n): bool
    {
        return self::number($n, 0.5, 30) && floor($n * 2) == $n * 2;
    }

    public static function figures(mixed $figures): ?array
    {
        if (!is_array($figures) || !array_is_list($figures) || !$figures || count($figures) > 16) return null;
        $clean = [];
        foreach ($figures as $figure) {
            if (!is_array($figure)
                || !in_array($figure['shape'] ?? null, ['circle', 'square', 'cone', 'line', 'rectangle'], true)
                || !self::number($figure['anchor']['x'] ?? null, 0, 1)
                || !self::number($figure['anchor']['y'] ?? null, 0, 1)
                || !self::cells($figure['cells'] ?? null) || !self::cells($figure['width'] ?? null)
                || !is_int($figure['direction'] ?? null) || !self::number($figure['direction'], 0, 359)
                || !is_int($figure['aperture'] ?? null) || !self::number($figure['aperture'], 5, 180)
                || !is_int($figure['opacity'] ?? null) || !self::number($figure['opacity'], 10, 90)
                || !GridStyle::validColor($figure['color'] ?? null)) return null;
            $clean[] = [
                'shape' => $figure['shape'], 'cells' => $figure['cells'], 'width' => $figure['width'],
                'direction' => $figure['direction'], 'aperture' => $figure['aperture'],
                'anchor' => ['x' => round($figure['anchor']['x'], 6), 'y' => round($figure['anchor']['y'], 6)],
                'color' => strtolower($figure['color']), 'opacity' => $figure['opacity'],
            ];
        }
        return $clean;
    }

    public static function strokes(mixed $strokes): ?array
    {
        if (!is_array($strokes) || !array_is_list($strokes) || !$strokes || count($strokes) > 128) return null;
        $remaining = 3500;
        $clean = [];
        foreach ($strokes as $stroke) {
            $points = $stroke['points'] ?? null;
            if (!is_array($points) || !array_is_list($points) || !$points || count($points) > $remaining
                || !is_int($stroke['width'] ?? null) || !self::number($stroke['width'], 1, 24)
                || !GridStyle::validColor($stroke['color'] ?? null)) return null;
            $remaining -= count($points);
            foreach ($points as $pair) {
                if (!is_array($pair) || !array_is_list($pair) || count($pair) !== 2
                    || !is_int($pair[0]) || !is_int($pair[1])
                    || min($pair) < 0 || max($pair) > 10000) return null;
            }
            $clean[] = ['color' => strtolower($stroke['color']), 'width' => $stroke['width'], 'points' => $points];
        }
        return $clean;
    }

    // Never send a partially covered path to the browser. Reject its entire
    // bounding box, including the segments between samples and the brush radius.
    public static function outsideFog(array $item, array $fog, array $size, int $cell): ?array
    {
        [$w, $h] = $size;
        if ($w < 1 || $h < 1) return null;
        $key = $item['kind'] === 'spell' ? 'figures' : 'strokes';
        $visible = [];
        foreach ($item[$key] as $part) {
            if ($key === 'strokes') {
                $xs = array_column($part['points'], 0);
                $ys = array_column($part['points'], 1);
                $radius = $part['width'] / 2;
                $left = min($xs) / 10000 - $radius / $w;
                $right = max($xs) / 10000 + $radius / $w;
                $top = min($ys) / 10000 - $radius / $h;
                $bottom = max($ys) / 10000 + $radius / $h;
            } else {
                $x = $part['anchor']['x'];
                $y = $part['anchor']['y'];
                $length = $part['cells'] * $cell;
                $width = $part['width'] * $cell;
                $radius = match ($part['shape']) {
                    'line' => hypot($length, $width / 2),
                    'rectangle' => hypot($length, $width) / 2,
                    'square' => $length / sqrt(2),
                    default => $length,
                };
                $left = $x - $radius / $w;
                $right = $x + $radius / $w;
                $top = $y - $radius / $h;
                $bottom = $y + $radius / $h;
            }
            foreach ($fog as $region) {
                // Compare pixel extents rounded outwards like the background mask.
                if (floor($left * $w) <= ceil($region['right'] * $w) && ceil($right * $w) >= floor($region['x'] * $w)
                    && floor($top * $h) <= ceil($region['bottom'] * $h) && ceil($bottom * $h) >= floor($region['y'] * $h)) continue 2;
            }
            $visible[] = $part;
        }
        if (!$visible) return null;
        if (count($visible) !== count($item[$key])) $item['label'] = '';
        $item[$key] = $visible;
        return $item;
    }
}
