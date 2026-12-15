<?php

namespace ChakChakman\InteractiveMaps\Api;

use ChakChakman\InteractiveMaps\Access\PostMapAccess;
use ChakChakman\InteractiveMaps\Models\Map;
use ChakChakman\InteractiveMaps\Models\MapEmbed;
use ChakChakman\InteractiveMaps\Models\Token;
use Flarum\Http\RequestUtil;
use Flarum\Post\Post;
use Psr\Http\Message\ServerRequestInterface as Request;
use Psr\Http\Message\ResponseInterface as Response;

abstract class PostMapMoveController extends ApiController
{
    protected function withLockedToken(Request $request, callable $action): Response
    {
        $params = $request->getQueryParams();
        $postId = filter_var($params['postId'] ?? null, FILTER_VALIDATE_INT);
        $tokenId = filter_var($params['tokenId'] ?? null, FILTER_VALIDATE_INT);
        $missing = fn () => $this->error('Карта или фишка не найдена', 404);
        if ($postId < 1 || $tokenId < 1) return $missing();

        $actor = RequestUtil::getActor($request);
        // Keep lock order consistent with map deletion. Hold a shared map lock
        // so a mode change cannot race with a move or decision.
        return (new Token())->getConnection()->transaction(function () use ($actor, $postId, $tokenId, $action, $missing) {
            $post = Post::query()->whereVisibleTo($actor)->lockForUpdate()->find($postId);
            if (!$post || !PostMapAccess::canView($actor, $post)) return $missing();

            $embed = MapEmbed::query()->where('post_id', $postId)->first();
            if (!$embed) return $missing();
            $map = Map::query()->sharedLock()->find($embed->map_id);
            if (!$map) return $missing();
            $token = Token::query()->where('map_id', $map->id)->lockForUpdate()->find($tokenId);
            if (!$token) return $missing();
            $embed = MapEmbed::query()->where('post_id', $postId)
                ->where('map_id', $map->id)->lockForUpdate()->first();
            if (!$embed) return $missing();

            return $action($actor, $post, $map, $token, $embed);
        }, 3);
    }
}
