<?php

use Flarum\Database\Migration;

return Migration::addColumns('chak_tokens', [
    'hidden' => ['boolean', 'default' => false],
    'condition' => ['string', 'length' => 80, 'nullable' => true],
]);
