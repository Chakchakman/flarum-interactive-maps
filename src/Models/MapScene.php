<?php

namespace ChakChakman\InteractiveMaps\Models;

final class MapScene
{
    /** Normalize geometry and publication state before saving a layer. */
    public static function normalize(mixed $items): ?array
    {
        if (!is_array($items) || !array_is_list($items) || count($items) > 60) return null;
        $output = [];
        foreach ($items as $item) {
            if (!is_array($item) || !in_array($item['kind'] ?? null, ['marker', 'overlay', 'fog', 'spell', 'drawing'], true)
                || !is_string($item['label'] ?? null) || mb_strlen(trim($item['label'])) > 60
                || !is_bool($item['visible'] ?? null)) return null;
            $kind = $item['kind'];
            $label = trim($item['label']);
            if ($kind !== 'fog' && $label === '') return null;
            if ($kind === 'spell' || $kind === 'drawing') {
                $key = $kind === 'spell' ? 'figures' : 'strokes';
                $parts = $kind === 'spell' ? MapArt::figures($item[$key] ?? null) : MapArt::strokes($item[$key] ?? null);
                if ($parts === null) return null;
                $output[] = ['kind' => $kind, 'label' => $label, 'visible' => $item['visible'], $key => $parts];
                continue;
            }
            $coordinates = [];
            foreach ($kind === 'marker' ? ['x', 'y'] : ['x', 'y', 'right', 'bottom'] as $name) {
                $value = $item[$name] ?? null;
                if ((!is_int($value) && !is_float($value)) || !is_finite($value) || $value < 0 || $value > 1) return null;
                $coordinates[$name] = round($value, 6);
            }
            if ($kind !== 'marker'
                && ($coordinates['right'] <= $coordinates['x'] || $coordinates['bottom'] <= $coordinates['y'])) return null;
            $color = $item['color'] ?? '';
            if ($kind !== 'fog' && !GridStyle::validColor($color)) return null;
            if ($kind === 'marker' && array_key_exists('size', $item)) {
                if (!is_int($item['size']) || $item['size'] < 10 || $item['size'] > 32) return null;
                $coordinates['size'] = $item['size'];
            }
            $output[] = ['kind' => $kind, 'label' => $label, 'visible' => $item['visible'], ...$coordinates,
                'color' => $kind === 'fog' ? '#1d2434' : strtolower($color)];
        }
        // The existing scene column is TEXT, including escaped Unicode in the Eloquent cast.
        $json = json_encode($output);
        return $json !== false && strlen($json) <= 65535 ? $output : null;
    }

    public static function version(Map $map): string
    {
        return hash('sha256', json_encode($map->scene ?? [], JSON_THROW_ON_ERROR));
    }

    public static function fog(Map $map): array
    {
        return array_values(array_filter($map->scene ?? [], fn ($item) => $item['kind'] === 'fog' && $item['visible']));
    }

    public static function contains(array $region, float $x, float $y): bool
    {
        return $region['x'] <= $x && $x <= $region['right'] && $region['y'] <= $y && $y <= $region['bottom'];
    }

    public static function fogVersion(array $regions): string
    {
        return hash('sha256', json_encode(array_map(fn ($region) => [
            $region['x'], $region['y'], $region['right'], $region['bottom'],
        ], $regions), JSON_THROW_ON_ERROR));
    }

    public static function isCovered(array $fog, float $x, float $y): bool
    {
        foreach ($fog as $region) {
            if (self::contains($region, $x, $y)) return true;
        }
        return false;
    }

    public static function publicItems(Map $map, array $fog, ?array $imageSize): array
    {
        $items = [];
        foreach ($map->scene ?? [] as $item) {
            if (!$item['visible'] || $item['kind'] === 'fog') continue;
            if ($fog && in_array($item['kind'], ['spell', 'drawing'], true)) {
                if ($imageSize && ($part = MapArt::outsideFog($item, $fog, $imageSize, (int) $map->grid_size))) {
                    $items[] = $part;
                }
                continue;
            }
            foreach ($fog as $region) {
                if ($item['kind'] === 'marker' ? self::contains($region, $item['x'], $item['y'])
                    : ($item['x'] < $region['right'] && $item['right'] > $region['x']
                        && $item['y'] < $region['bottom'] && $item['bottom'] > $region['y'])) continue 2;
            }
            $items[] = $item;
        }
        return $items;
    }
}
