<?php

namespace ChakChakman\InteractiveMaps\Api;

use ChakChakman\InteractiveMaps\Access\MapSessionAccess;
use ChakChakman\InteractiveMaps\Access\PostTokenMoveAccess;
use ChakChakman\InteractiveMaps\Models\MapScene;
use ChakChakman\InteractiveMaps\Models\TokenMoveRequest;
use Flarum\Http\RequestUtil;
use Psr\Http\Message\ServerRequestInterface as Request;
use Psr\Http\Message\ResponseInterface as Response;
use Psr\Http\Server\RequestHandlerInterface;

class MovePostTokenController extends PostMapMoveController implements RequestHandlerInterface
{
    public function handle(Request $request): Response
    {
        if (RequestUtil::getActor($request)->isGuest()) return $this->error('Нужна авторизация', 403);

        return $this->withLockedToken($request, function ($actor, $post, $map, $token, $embed) use ($request) {
            $canManage = MapSessionAccess::canManage($actor, $embed);
            if (!MapSessionAccess::canSeeToken($actor, $token, MapScene::fog($map), $canManage)) {
                return $this->error('Карта или фишка не найдена', 404);
            }
            if (!PostTokenMoveAccess::canMove($actor, $post, $token, (int) $map->id, $canManage)) {
                return $this->error('Нельзя перемещать чужую фишку', 403);
            }
            if ($embed->session_paused && !$canManage) return $this->error('Ходы в этой сессии приостановлены', 403);
            $data = $this->data($request);
            if (!$map->requires_move_approval || $canManage) {
                return $this->applyTokenMove($token, $data);
            }

            $target = $this->tokenMoveTarget($token, $data);
            if ($target instanceof Response) return $target;

            // A new destination gets a new ID so a moderator looking at the
            // previous request can never approve the replacement by mistake.
            TokenMoveRequest::query()->where('token_id', $token->id)->delete();
            $pending = TokenMoveRequest::query()->create([
                'token_id' => $token->id, 'embed_id' => $embed->id, 'map_id' => $map->id,
                'requester_id' => $actor->id, 'move_version' => $data['moveVersion'],
                'x' => $target[0], 'y' => $target[1], 'status' => 'pending',
            ]);

            return $this->document($this->tokenResource($token), 202, ['moveRequest' => $pending->summary()]);
        });
    }
}
