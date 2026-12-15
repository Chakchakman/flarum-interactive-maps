<?php

use Flarum\Database\Migration;

return Migration::addColumns('chak_maps', [
    'rotation' => ['smallInteger', 'unsigned' => true, 'default' => 0],
]);
