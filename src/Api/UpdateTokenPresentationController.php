<?php

namespace ChakChakman\InteractiveMaps\Api;

use ChakChakman\InteractiveMaps\Models\Token;
use ChakChakman\InteractiveMaps\Models\TokenMoveRequest;
use Psr\Http\Message\ServerRequestInterface as Request;
use Psr\Http\Message\ResponseInterface as Response;
use Psr\Http\Server\RequestHandlerInterface;

final class UpdateTokenPresentationController extends ApiController implements RequestHandlerInterface
{
    public function handle(Request $request): Response
    {
        if (!$this->manage($request)) return $this->error('Нет прав', 403);
        $data = $this->data($request);
        if (!is_bool($data['hidden'] ?? null) || !is_string($data['condition'] ?? null)
            || mb_strlen(trim($data['condition'])) > 80) return $this->error('Состояние фишки должно быть не длиннее 80 символов');

        return (new Token())->getConnection()->transaction(function () use ($request, $data) {
            $token = Token::query()->lockForUpdate()->find($this->id($request));
            if (!$token) return $this->error('Фишка не найдена', 404);
            $token->hidden = $data['hidden'];
            $condition = trim($data['condition']);
            $token->condition = $condition === '' ? null : $condition;
            if ($token->isDirty('hidden')) {
                TokenMoveRequest::query()->where('token_id', $token->id)->delete();
            }
            $token->save();
            return $this->document($this->tokenResource($token));
        }, 3);
    }
}
