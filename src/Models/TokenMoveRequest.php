<?php

namespace ChakChakman\InteractiveMaps\Models;

use Flarum\Database\AbstractModel;

class TokenMoveRequest extends AbstractModel
{
    protected $table = 'chak_token_move_requests';
    protected $guarded = [];
    public $timestamps = false;

    public function summary(): array
    {
        return [
            'id' => (int) $this->id,
            'tokenId' => (int) $this->token_id,
            'x' => (float) $this->x,
            'y' => (float) $this->y,
            'status' => $this->status,
        ];
    }
}
