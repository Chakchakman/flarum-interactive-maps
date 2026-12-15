<?php

namespace ChakChakman\InteractiveMaps\Api;

use ChakChakman\InteractiveMaps\Models\Map;
use ChakChakman\InteractiveMaps\Models\GridStyle;
use ChakChakman\InteractiveMaps\Models\MapScene;
use ChakChakman\InteractiveMaps\Models\TokenMoveRequest;
use ChakChakman\InteractiveMaps\Images\MapBackgrounds;
use Psr\Http\Message\ServerRequestInterface as Request;
use Psr\Http\Message\ResponseInterface as Response;
use Psr\Http\Server\RequestHandlerInterface;

class UpdateMapController extends ApiController implements RequestHandlerInterface
{
    public function __construct(private MapBackgrounds $backgrounds) {}

    public function handle(Request $request): Response
    {
        if (!$this->manage($request)) return $this->error('Нет прав', 403);
        return (new Map())->getConnection()->transaction(fn () => $this->update($request), 3);
    }

    private function update(Request $request): Response
    {
        $map = Map::query()->lockForUpdate()->find($this->id($request));
        if (!$map) return $this->error('Карта не найдена', 404);
        $data = $this->data($request);
        if (array_key_exists('gridColor', $data)) {
            if (!GridStyle::validColor($data['gridColor'])) return $this->error('Цвет сетки: #RRGGBB.');
            $map->grid_color = strtolower($data['gridColor']);
        }
        if (array_key_exists('gridLineWidth', $data)) {
            if (!GridStyle::validWidth($data['gridLineWidth'])) return $this->error('Толщина сетки: от 0.5 до 5 px, шаг 0.5.');
            $map->grid_line_width = $data['gridLineWidth'];
        }

        if (array_key_exists('title', $data)) {
            $title = trim((string) $data['title']);
            if (!$title || mb_strlen($title) > 160) return $this->error('Неверное название');
            $map->title = $title;
        }
        if (array_key_exists('backgroundUrl', $data)) {
            if (!$this->url($data['backgroundUrl'])) return $this->error('Неверная ссылка на фон');
            $map->background_url = $data['backgroundUrl'];
        }
        if (array_key_exists('rotation', $data)) {
            if (!in_array($data['rotation'], [0, 90, 180, 270], true)) {
                return $this->error('Допустимый угол поворота — 0°, 90°, 180° или 270°.');
            }
            $map->rotation = $data['rotation'];
        }
        if (array_key_exists('gridSize', $data)) {
            $size = filter_var($data['gridSize'], FILTER_VALIDATE_INT);
            if ($size === false || $size < 12 || $size > 256) return $this->error('Размер сетки: от 12 до 256 пикселей');
            $map->grid_size = $size;
        }
        foreach (['gridOffsetX' => 'grid_offset_x', 'gridOffsetY' => 'grid_offset_y'] as $field => $column) {
            if (array_key_exists($field, $data)) {
                $v = filter_var($data[$field], FILTER_VALIDATE_INT);
                if ($v === false || $v < -256 || $v > 256) return $this->error('Смещение: от -256 до 256 пикселей');
                $map->$column = $v;
            }
        }
        foreach (['gridEnabled' => 'grid_enabled', 'snapToGrid' => 'snap_to_grid'] as $field => $column) {
            if (array_key_exists($field, $data)) {
                if (!is_bool($data[$field])) return $this->error('Неверное значение переключателя');
                $map->$column = $data[$field];
            }
        }
        if (array_key_exists('requiresMoveApproval', $data)) {
            if (!is_bool($data['requiresMoveApproval'])) return $this->error('Неверный режим перемещения');
            $map->requires_move_approval = $data['requiresMoveApproval'];
        }
        if (array_key_exists('scene', $data)) {
            $scene = MapScene::normalize($data['scene']);
            if ($scene === null) return $this->error('Проверьте название, цвет, размеры и координаты слоёв. Если рисунок большой, сократите число штрихов.');
            if (!is_string($data['sceneVersion'] ?? null) || !hash_equals(MapScene::version($map), $data['sceneVersion'])) {
                return $this->error('Слои изменились. Обновите карту перед повторным сохранением.', 409);
            }
            $map->scene = $scene;
        }
        if (MapScene::fog($map) && !$this->backgrounds->localPath((int) $map->id, $map->background_url)) {
            return $this->error('Туман доступен для фона, сохранённого на форуме. Загрузите саму карту через «Загрузить новый фон».');
        }
        if ($map->isDirty('requires_move_approval')) {
            TokenMoveRequest::query()->where('map_id', $map->id)->delete();
        }
        $map->save();
        return $this->mapDocument($map, true);
    }
}
