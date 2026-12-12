<?php

use Flarum\Database\Migration;

return Migration::addColumns('chak_maps', [
    'requires_move_approval' => ['boolean', 'default' => false],
]);
