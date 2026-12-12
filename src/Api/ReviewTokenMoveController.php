<?php

namespace ChakChakman\InteractiveMaps\Api;

use ChakChakman\InteractiveMaps\Access\MapSessionAccess;
use ChakChakman\InteractiveMaps\Access\PostMapAccess;
use ChakChakman\InteractiveMaps\Models\MapScene;
use ChakChakman\InteractiveMaps\Models\TokenMoveRequest;
use ChakChakman\InteractiveMaps\Models\TokenMoveVersion;
use Flarum\Http\RequestUtil;
use Flarum\User\User;
use Psr\Http\Message\ServerRequestInterface as Request;
use Psr\Http\Message\ResponseInterface as Response;
use Psr\Http\Server\RequestHandlerInterface;

class ReviewTokenMoveController extends PostMapMoveController implements RequestHandlerInterface
{
    public function handle(Request $request): Response
    {
        if (RequestUtil::getActor($request)->isGuest()) {
            return $this->error('Нет права подтверждать ходы', 403);
        }
        $id = filter_var($request->getQueryParams()['requestId'] ?? null, FILTER_VALIDATE_INT);
        if ($id < 1) return $this->error('Заявка не найдена', 404);

        $decision = $this->data($request)['decision'] ?? null;
        if (!in_array($decision, ['approve', 'reject'], true)) return $this->error('Выберите решение по заявке');

        return $this->withLockedToken($request, function ($actor, $post, $map, $token, $embed) use ($id, $decision) {
            $fog = MapScene::fog($map);
            if (!MapSessionAccess::canSeeToken($actor, $token, $fog, MapSessionAccess::canManage($actor, $embed))) {
                return $this->error('Карта или фишка не найдена', 404);
            }
            if (!MapSessionAccess::canReview($actor, $embed)) return $this->error('Нет права подтверждать ходы', 403);
            $pending = TokenMoveRequest::query()->where('embed_id', $embed->id)
                ->where('token_id', $token->id)->lockForUpdate()->find($id);
            if (!$pending) return $this->error('Заявка уже заменена или снята', 404);
            if ($pending->status !== 'pending') return $this->error('Заявка уже рассмотрена', 409);

            if ($decision === 'approve') {
                if ((int) $pending->requester_id === (int) $actor->id) {
                    return $this->error('Свою заявку должен подтвердить другой модератор', 403);
                }
                $requester = User::find($pending->requester_id);
                if (!$map->requires_move_approval || $embed->session_paused || !$requester
                    || (int) $token->owner_user_id !== (int) $requester->id
                    || !hash_equals(TokenMoveVersion::forToken($token), $pending->move_version)
                    || !MapSessionAccess::canSeeToken($requester, $token, $fog, MapSessionAccess::canManage($requester, $embed))
                    || !PostMapAccess::canView($requester, $post)) {
                    $pending->status = 'cancelled';
                    $pending->save();
                    return $this->error('Заявка устарела', 409);
                }
                $this->saveTokenPosition($token, (float) $pending->x, (float) $pending->y);
            }

            $pending->status = $decision === 'approve' ? 'approved' : 'rejected';
            $pending->save();
            return $this->document($this->tokenResource($token), 200, ['moveRequest' => $pending->summary()]);
        });
    }
}
