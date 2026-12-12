<?php

namespace ChakChakman\InteractiveMaps\Api;

use ChakChakman\InteractiveMaps\Access\MapPermissions;
use ChakChakman\InteractiveMaps\Access\PostMapAccess;
use ChakChakman\InteractiveMaps\Images\MapBackgrounds;
use ChakChakman\InteractiveMaps\Models\Map;
use ChakChakman\InteractiveMaps\Models\MapScene;
use Flarum\Http\RequestUtil;
use Laminas\Diactoros\Response;
use Laminas\Diactoros\Stream;
use Psr\Http\Message\ServerRequestInterface as Request;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Server\RequestHandlerInterface;

final class ShowMapBackgroundController extends ApiController implements RequestHandlerInterface
{
    public function __construct(private MapBackgrounds $backgrounds) {}

    public function handle(Request $request): ResponseInterface
    {
        $actor = RequestUtil::getActor($request);
        if ($actor->isGuest()) return $this->error('Нужна авторизация', 403)->withHeader('Cache-Control', 'private, no-store');
        $mapId = $this->id($request);
        $key = (string) ($request->getQueryParams()['file'] ?? '');
        if (!preg_match('/^[a-f0-9]{32}$/D', $key)) return $this->error('Изображение недоступно', 404)->withHeader('Cache-Control', 'private, no-store');
        $map = Map::find($mapId);
        if (!$map || $map->background_url !== $this->backgrounds->url($mapId, $key)) return $this->error('Изображение недоступно', 404)->withHeader('Cache-Control', 'private, no-store');
        $staff = MapPermissions::canManage($actor);
        $fog = MapScene::fog($map);
        if (!$staff) {
            $embeds = PostMapAccess::visibleEmbeds($actor, $mapId);
            if (!$embeds->exists()) return $this->error('Изображение недоступно', 404)->withHeader('Cache-Control', 'private, no-store');
            $postId = filter_var($request->getQueryParams()['postId'] ?? null, FILTER_VALIDATE_INT);
            $staff = $fog && $postId > 0 && $embeds->where('post_id', $postId)->where('session_gm_id', $actor->id)->exists();
        }
        $path = $this->backgrounds->localPath($mapId, $map->background_url);
        if (!$path) return $this->error('Изображение недоступно', 404)->withHeader('Cache-Control', 'private, no-store');
        $stream = null;
        if ($fog && !$staff) {
            $masked = $this->backgrounds->masked($path, $fog);
            if ($masked === null) return $this->error('Не удалось подготовить закрытый фон', 503)->withHeader('Cache-Control', 'private, no-store');
            $stream = new Stream('php://temp', 'w+b');
            $stream->write($masked);
            $stream->rewind();
        }
        return new Response($stream ?? new Stream($path, 'rb'), 200, [
            'Content-Type' => str_ends_with($path, '.png') ? 'image/png' : 'image/jpeg',
            'Content-Length' => (string) ($stream ? $stream->getSize() : filesize($path)),
            'Content-Disposition' => 'inline',
            'Cache-Control' => 'private, no-store',
            'X-Content-Type-Options' => 'nosniff',
        ]);
    }
}
