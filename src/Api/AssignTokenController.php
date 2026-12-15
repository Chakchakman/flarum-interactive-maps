<?php

namespace ChakChakman\InteractiveMaps\Api;

use ChakChakman\InteractiveMaps\Models\Token;
use ChakChakman\InteractiveMaps\Models\TokenMoveRequest;
use Flarum\User\User;
use Psr\Http\Message\ServerRequestInterface as Request;
use Psr\Http\Message\ResponseInterface as Response;
use Psr\Http\Server\RequestHandlerInterface;

class AssignTokenController extends ApiController implements RequestHandlerInterface
{
    public function handle(Request $request): Response
    {
        if (!$this->manage($request)) return $this->error('Нет прав', 403);
        $username = trim((string) ($this->data($request)['ownerUsername'] ?? ''));
        $owner = null;
        if ($username !== '') {
            $owner = User::where('username', $username)->first();
            if (!$owner) return $this->error('Пользователь Flarum не найден');
        }
        return (new Token())->getConnection()->transaction(function () use ($request, $owner) {
            $token = Token::query()->lockForUpdate()->find($this->id($request));
            if (!$token) return $this->error('Фишка не найдена', 404);
            $token->owner_user_id = $owner?->id;
            if ($token->isDirty('owner_user_id')) {
                TokenMoveRequest::query()->where('token_id', $token->id)->delete();
                $token->save();
            }
            return $this->document($this->tokenResource($token));
        }, 3);
    }
}
