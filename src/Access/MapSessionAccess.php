<?php

namespace ChakChakman\InteractiveMaps\Access;

use ChakChakman\InteractiveMaps\Models\MapEmbed;
use ChakChakman\InteractiveMaps\Models\MapScene;
use ChakChakman\InteractiveMaps\Models\Token;
use Flarum\User\User;

/** Resolve session-level privileges only after checking the linked post. */
final class MapSessionAccess
{
    public static function isGm(User $actor, MapEmbed $embed): bool
    {
        return !$actor->isGuest() && $embed->session_gm_id !== null
            && (int) $actor->id === (int) $embed->session_gm_id;
    }

    public static function canManage(User $actor, MapEmbed $embed): bool
    {
        return MapPermissions::canManage($actor) || self::isGm($actor, $embed);
    }

    public static function canReview(User $actor, MapEmbed $embed): bool
    {
        return MapPermissions::canReviewMoves($actor) || self::isGm($actor, $embed);
    }

    public static function canSeeToken(User $actor, Token $token, array $fog, bool $canManage): bool
    {
        return $canManage || (!$token->hidden && ((int) $token->owner_user_id === (int) $actor->id
            || !MapScene::isCovered($fog, (float) $token->x, (float) $token->y)));
    }
}
