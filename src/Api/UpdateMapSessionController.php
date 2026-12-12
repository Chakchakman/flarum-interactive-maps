<?php

namespace ChakChakman\InteractiveMaps\Api;

use ChakChakman\InteractiveMaps\Access\MapPermissions;
use ChakChakman\InteractiveMaps\Access\MapSessionAccess;
use ChakChakman\InteractiveMaps\Access\PostMapAccess;
use ChakChakman\InteractiveMaps\Models\MapEmbed;
use ChakChakman\InteractiveMaps\Models\TokenMoveRequest;
use Flarum\Http\RequestUtil;
use Flarum\Post\Post;
use Flarum\User\User;
use Psr\Http\Message\ServerRequestInterface as Request;
use Psr\Http\Message\ResponseInterface as Response;
use Psr\Http\Server\RequestHandlerInterface;

final class UpdateMapSessionController extends ApiController implements RequestHandlerInterface
{
    public function handle(Request $request): Response
    {
        $actor = RequestUtil::getActor($request);
        if ($actor->isGuest()) return $this->error('Нужна авторизация', 403);
        $data = $this->data($request);
        if (!is_string($data['name'] ?? null) || mb_strlen(trim($data['name'])) > 100
            || !is_bool($data['paused'] ?? null)) return $this->error('Проверьте название и состояние сессии');
        $assigning = array_key_exists('gmUsername', $data);
        if ($assigning && (!is_string($data['gmUsername']) || mb_strlen(trim($data['gmUsername'])) > 100)) {
            return $this->error('Укажите имя пользователя Flarum');
        }

        return (new MapEmbed())->getConnection()->transaction(function () use ($request, $actor, $data, $assigning) {
            $post = Post::query()->whereVisibleTo($actor)->lockForUpdate()->find($this->id($request));
            if (!$post || !PostMapAccess::canView($actor, $post)) return $this->error('Сессия не найдена', 404);
            $embed = MapEmbed::query()->where('post_id', $post->id)->lockForUpdate()->first();
            if (!$embed) return $this->error('Сессия не найдена', 404);

            $canAssign = PostMapAccess::canAttach($actor, $post);
            if (($assigning && !$canAssign) || (!$canAssign && !MapSessionAccess::isGm($actor, $embed))) {
                return $this->error('Нет прав на настройки сессии', 403);
            }
            if ($assigning) {
                $username = trim($data['gmUsername']);
                $gm = $username === '' ? null : User::query()->where('username', $username)->first();
                if ($username !== '' && (!$gm || !PostMapAccess::canView($gm, $post))) {
                    return $this->error('Ведущий должен иметь доступ к этому сообщению');
                }
                $embed->session_gm_id = $gm?->id;
            }
            $name = trim($data['name']);
            $embed->session_name = $name === '' ? null : $name;
            $embed->session_paused = $data['paused'];
            if ($embed->isDirty('session_paused') && $embed->session_paused) {
                TokenMoveRequest::query()->where('embed_id', $embed->id)->where('status', 'pending')->delete();
            }
            $embed->save();
            return $this->document(['type' => 'chak-map-sessions', 'id' => (string) $post->id,
                'attributes' => $this->sessionData($embed, $actor, $canAssign)]);
        }, 3);
    }
}
