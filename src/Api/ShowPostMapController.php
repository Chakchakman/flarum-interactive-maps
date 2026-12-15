<?php

namespace ChakChakman\InteractiveMaps\Api;

use ChakChakman\InteractiveMaps\Access\PostMapAccess;
use ChakChakman\InteractiveMaps\Access\MapSessionAccess;
use ChakChakman\InteractiveMaps\Models\MapEmbed;
use ChakChakman\InteractiveMaps\Models\MapScene;
use ChakChakman\InteractiveMaps\Images\MapBackgrounds;
use Flarum\Http\RequestUtil;
use Flarum\Post\Post;
use Psr\Http\Message\ServerRequestInterface as Request;
use Psr\Http\Message\ResponseInterface as Response;
use Psr\Http\Server\RequestHandlerInterface;

class ShowPostMapController extends ApiController implements RequestHandlerInterface
{
    public function __construct(private MapBackgrounds $backgrounds) {}

    public function handle(Request $request): Response
    {
        $actor = RequestUtil::getActor($request);
        if ($actor->isGuest()) {
            return $this->error('Нужна авторизация', 403);
        }

        $postId = $this->id($request);
        if ($postId < 1) return $this->error('Карта в сообщении не найдена', 404);

        // The post visibility scope also incorporates discussion privacy
        // and visibility restrictions installed by other extensions.
        $post = Post::query()->whereVisibleTo($actor)->find($postId);
        if (!$post || !PostMapAccess::canView($actor, $post)) {
            return $this->error('Карта в сообщении не найдена', 404);
        }

        $embed = MapEmbed::query()->with('map')->where('post_id', $postId)->first();
        if (!$embed || !$embed->map) {
            return $this->error('Карта в сообщении не найдена', 404);
        }

        // Never allow a plain map ID to circumvent the post-level check.
        $map = $embed->map;
        $canManage = MapSessionAccess::canManage($actor, $embed);
        $canReview = MapSessionAccess::canReview($actor, $embed);
        $fog = MapScene::fog($map);
        $tokens = $map->tokens()->with('owner')->orderBy('id')->get()
            ->filter(fn ($token) => MapSessionAccess::canSeeToken($actor, $token, $fog, $canManage))->values();
        $embedIds = collect($map->requires_move_approval ? [$embed->id] : []);
        $requests = $this->postMoveRequests($actor, $embedIds, $canReview ? $embedIds : collect());
        return $this->mapDocument($embed->map, true, [
            'postId' => $postId,
            'canManageMaps' => $canManage,
            'canReviewMoves' => $canReview,
            'moveRequests' => $this->visibleMoveRequests($requests->get($embed->id, collect()), $tokens),
            'session' => $this->sessionData($embed, $actor, PostMapAccess::canAttach($actor, $post)),
        ], $tokens, $this->boardData($embed, $canManage, $fog, $this->backgrounds) + ['sceneVersion' => null])
            ->withHeader('Cache-Control', 'private, no-store');
    }
}
