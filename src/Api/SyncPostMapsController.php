<?php

namespace ChakChakman\InteractiveMaps\Api;

use ChakChakman\InteractiveMaps\Access\MapPermissions;
use ChakChakman\InteractiveMaps\Access\MapSessionAccess;
use ChakChakman\InteractiveMaps\Models\MapEmbed;
use ChakChakman\InteractiveMaps\Models\MapScene;
use ChakChakman\InteractiveMaps\Images\MapBackgrounds;
use Flarum\Http\RequestUtil;
use Flarum\Post\Post;
use Flarum\Post\CommentPost;
use Psr\Http\Message\ServerRequestInterface as Request;
use Psr\Http\Message\ResponseInterface as Response;
use Psr\Http\Server\RequestHandlerInterface;

/** Read-only, bounded snapshots for visible post boards; never accepts map IDs. */
class SyncPostMapsController extends ApiController implements RequestHandlerInterface
{
    public function __construct(private MapBackgrounds $backgrounds) {}

    public function handle(Request $request): Response
    {
        $actor = RequestUtil::getActor($request);
        if ($actor->isGuest()) return $this->error('Нужна авторизация', 403);
        $input = $request->getQueryParams()['postIds'] ?? null;
        if (!is_string($input) || strlen($input) > 240
            || !preg_match('/^[1-9][0-9]*(,[1-9][0-9]*){0,19}$/D', $input)) {
            return $this->error('Нужно от 1 до 20 корректных ID сообщений');
        }
        $ids = array_values(array_unique(explode(',', $input)));
        foreach ($ids as $id) {
            if (filter_var($id, FILTER_VALIDATE_INT) === false) return $this->error('Неверный ID сообщения');
        }
        // Prove actor-specific visibility before resolving links or tokens.
        $posts = Post::query()->whereVisibleTo($actor)->whereIn('id', $ids)->get()
            // Post::isVisibleTo runs this same scoped query again for each row.
            // These models already passed it; retain the comment-only rule.
            ->filter(fn (Post $post) => $post instanceof CommentPost)->keyBy('id');
        $embeds = MapEmbed::query()->whereIn('post_id', $posts->keys())
            ->with(['map.tokens.owner'])->get()->keyBy('post_id');
        $resources = [];
        $tokenSnapshots = [];
        $fogByMap = [];
        $globalManage = MapPermissions::canManage($actor);
        $globalReview = MapPermissions::canReviewMoves($actor);
        $moderatedEmbeds = $embeds->filter(fn (MapEmbed $embed) => $embed->map?->requires_move_approval);
        $reviewEmbeds = $moderatedEmbeds->filter(fn (MapEmbed $embed) => $globalReview || MapSessionAccess::isGm($actor, $embed));
        $requests = $this->postMoveRequests($actor, $moderatedEmbeds->pluck('id'), $reviewEmbeds->pluck('id'));
        foreach ($ids as $id) {
            $embed = $embeds->get($id);
            $map = $embed?->map;
            // Missing, detached and forbidden posts have the same safe shape.
            $attributes = ['available' => false];
            if ($map) {
                $isGm = MapSessionAccess::isGm($actor, $embed);
                $canManage = $globalManage || $isGm;
                $fog = $fogByMap[$map->id] ??= MapScene::fog($map);
                // The same map may be linked from sessions with different staff.
                $key = $map->id.':'.(int) $canManage;
                [$tokens, $serialized] = $tokenSnapshots[$key] ??= (function () use ($map, $actor, $fog, $canManage) {
                    $visible = $map->tokens->filter(fn ($token) => MapSessionAccess::canSeeToken($actor, $token, $fog, $canManage))
                        ->sortBy('id')->values();
                    return [$visible, $visible->map(fn ($token) => $this->tokenData($token))->all()];
                })();
                $attributes = [
                    'available' => true,
                    'mapId' => (int) $map->id,
                    'canManageMaps' => $canManage,
                    'requiresMoveApproval' => (bool) $map->requires_move_approval,
                    'canReviewMoves' => $globalReview || $isGm,
                    'session' => $this->sessionData($embed, $actor),
                    'tokens' => $serialized,
                ] + $this->boardData($embed, $canManage, $fog, $this->backgrounds);
                if ($map->requires_move_approval) {
                    $attributes['moveRequests'] = $this->visibleMoveRequests($requests->get($embed->id, collect()), $tokens);
                }
            }
            $resources[] = ['type' => 'chak-map-snapshots', 'id' => (string) $id, 'attributes' => $attributes];
        }
        return $this->document($resources)->withHeader('Cache-Control', 'private, no-store');
    }
}
