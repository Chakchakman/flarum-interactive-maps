<?php

use Flarum\Database\Migration;

return Migration::addColumns('chak_maps', [
    'scene' => ['text', 'nullable' => true],
]);
