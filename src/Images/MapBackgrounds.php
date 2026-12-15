<?php
namespace ChakChakman\InteractiveMaps\Images;

use Intervention\Image\Exceptions\DecoderException;
use Intervention\Image\Exceptions\EncoderException;

final class MapBackgrounds extends PrivateRasterFiles
{
    protected const DIRECTORY = 'backgrounds';
    protected const ROUTE = 'chak.maps.background';

    public function localPath(int $mapId, string $url): ?string
    {
        if (!preg_match('~/([a-f0-9]{32})$~D', $url, $parts)) return null;
        $key = $parts[1];
        if ($url !== $this->url($mapId, $key)) return null;
        return $this->path($mapId, $key.'.png') ?? $this->path($mapId, $key.'.jpg');
    }

    /** Return a raster with opaque pixels, so the original cannot be recovered from the response. */
    public function masked(string $path, array $fog): ?string
    {
        $size = @getimagesize($path);
        $bytes = @filesize($path);
        if (!$size || !$bytes || $bytes > self::MAX_BYTES || max($size[0], $size[1]) > self::MAX_SIDE
            || $size[0] * $size[1] > self::MAX_PIXELS) return null;
        $limit = self::memoryLimitBytes((string) ini_get('memory_limit'));
        if ($limit > 0 && memory_get_usage(true) + $size[0] * $size[1] * 16 + $bytes * 2 + 16 * 1024 * 1024 > $limit) {
            return null;
        }
        try {
            $image = $this->images->read($path);
            foreach ($fog as $region) {
                $left = (int) floor($region['x'] * $image->width());
                $top = (int) floor($region['y'] * $image->height());
                $width = (int) ceil($region['right'] * $image->width()) - $left;
                $height = (int) ceil($region['bottom'] * $image->height()) - $top;
                $image->drawRectangle($left, $top, fn ($rectangle) => $rectangle->size($width, $height)->background('#1d2434'));
            }
            return (string) (str_ends_with($path, '.png') ? $image->toPng() : $image->toJpeg(quality: 90, strip: true));
        } catch (DecoderException | EncoderException) {
            return null;
        }
    }
}
