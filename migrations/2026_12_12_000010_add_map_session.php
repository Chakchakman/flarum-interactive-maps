<?php

use Flarum\Database\Migration;

return Migration::addColumns('chak_map_embeds', [
    'session_name' => ['string', 'length' => 100, 'nullable' => true],
    'session_paused' => ['boolean', 'default' => false],
    'session_gm_id' => ['integer', 'unsigned' => true, 'nullable' => true],
]);
