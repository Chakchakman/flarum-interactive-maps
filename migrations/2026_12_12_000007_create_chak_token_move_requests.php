<?php

use Flarum\Database\Migration;
use Illuminate\Database\Schema\Blueprint;

return Migration::createTable('chak_token_move_requests', function (Blueprint $table) {
    $table->increments('id');
    $table->unsignedInteger('token_id')->unique();
    $table->unsignedInteger('embed_id')->index();
    $table->unsignedInteger('map_id')->index();
    $table->unsignedInteger('requester_id');
    $table->string('move_version', 64);
    $table->double('x');
    $table->double('y');
    $table->string('status', 10)->default('pending');
    $table->foreign('token_id')->references('id')->on('chak_tokens')->cascadeOnDelete();
    $table->foreign('embed_id')->references('id')->on('chak_map_embeds')->cascadeOnDelete();
});
