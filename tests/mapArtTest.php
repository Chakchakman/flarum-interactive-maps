<?php

require __DIR__.'/../src/Models/GridStyle.php';
require __DIR__.'/../src/Models/MapArt.php';
require __DIR__.'/../src/Models/MapScene.php';

use ChakChakman\InteractiveMaps\Models\MapArt;
use ChakChakman\InteractiveMaps\Models\MapScene;

$figure = [
    'shape' => 'cone', 'cells' => 1.5, 'width' => 1, 'direction' => 33, 'aperture' => 60,
    'anchor' => ['x' => 0.8, 'y' => 0.5], 'color' => '#ffeedd', 'opacity' => 35,
];
$stroke = ['color' => '#ffaa44', 'width' => 5, 'points' => [[8000, 9000], [7200, 3700]]];
$spell = ['kind' => 'spell', 'label' => 'Spell', 'visible' => true, 'figures' => [$figure]];
$art = ['kind' => 'drawing', 'label' => 'Art', 'visible' => true, 'strokes' => [$stroke]];
if (MapScene::normalize([$spell, $art]) !== [$spell, $art]) throw new LogicException('Round trip failed');
foreach (['circle', 'square', 'line', 'rectangle', 'cone'] as $shape) {
    if (!MapArt::figures([['shape' => $shape] + $figure])) throw new LogicException($shape);
}
foreach ([
    ['shape' => 'path'], ['anchor' => [0, 0]], ['anchor' => ['x' => 0.42, 'y' => -0.1]],
    ['direction' => 360], ['direction' => 0.5], ['aperture' => 0], ['aperture' => 181],
    ['cells' => 30.5], ['cells' => 0], ['width' => 1.1], ['width' => '2'], ['width' => INF],
    ['color' => 'url(x)'], ['opacity' => 9], ['opacity' => 91],
] as $invalid) {
    if (MapArt::figures([$invalid + $figure]) !== null) throw new LogicException('Invalid spell accepted');
}
foreach ([
    ['points' => []], ['points' => [[0, -1]]], ['points' => [[0, 10001]]], ['points' => [[1, '2']]],
    ['points' => [[0.25, 0]]], ['points' => [[1, 2, 3]]], ['points' => array_fill(0, 3501, [0, 0])],
    ['color' => '<svg>'], ['width' => 25], ['width' => true],
] as $invalid) {
    if (MapArt::strokes([$invalid + $stroke]) !== null) throw new LogicException('Invalid stroke accepted');
}
$huge = ['strokes' => [['points' => array_fill(0, 3000, [10000, 10000])] + $stroke]] + $art;
if (MapArt::strokes(array_fill(0, 129, $stroke)) || MapArt::figures(array_fill(0, 17, $figure))
    || MapArt::strokes([]) || MapArt::figures([]) || !MapScene::normalize([$huge])
    || MapScene::normalize([$huge, $huge])) throw new LogicException('Scene size guard failed');
echo "PASS: bounded spell, stroke and encoded scene validation\n";

$fog = [['x' => .4, 'y' => .2, 'right' => .6, 'bottom' => .8]];
$mask = fn ($layer) => MapArt::outsideFog($layer, $fog, [800, 600], 40);
if ($mask($spell) !== $spell || $mask($art) !== $art) throw new LogicException('Uncovered art hidden');
$spell['figures'][0]['cells'] = 4;
if ($mask($spell) !== null) throw new LogicException('Covered spell exposed');
$art['strokes'][] = ['points' => [[100, 5000], [9500, 5000]]] + $stroke;
$art['strokes'][] = ['points' => [[6020, 5000]]] + $stroke;
if ($mask($art)['strokes'] !== [$stroke] || $mask($art)['label'] !== '') throw new LogicException('Fog leaked coordinates or label');
echo "PASS: covered figures, segments and thick stroke edges excluded\n";
