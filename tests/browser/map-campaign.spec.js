const { test, expect } = require('@playwright/test');
const { login, api, savedPost, discussion, createWithImage } = require('./helpers');

async function member(page, prefix) {
  const username = prefix + Date.now();
  const password = 'Disposable-map-campaign-9821';
  await api(page, 'POST', 'users', {
    username, password, email: username + '@example.test', isEmailConfirmed: true,
  }, 201, 'users');
  return { username, password };
}

async function pixel(page, response, x, y) {
  expect(response.status()).toBe(200);
  const base64 = (await response.body()).toString('base64');
  return page.evaluate(async ({ base64, x, y }) => {
    const image = new Image();
    image.src = 'data:image/png;base64,' + base64;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const context = canvas.getContext('2d');
    context.drawImage(image, 0, 0);
    return Array.from(context.getImageData(x, y, 1, 1).data);
  }, { base64, x, y });
}

test('published layers, masked pixels and scoped GM rights stay private across sessions', async ({ page: admin, browser }, testInfo) => {
  await login(admin);
  const owner = await member(admin, 'campaignplayer');
  const gm = await member(admin, 'campaigngm');
  const target = await discussion(admin, 'Campaign first session');
  await admin.goto('/');
  const other = await discussion(admin, 'Campaign second session');
  const mapId = await createWithImage(admin, 'chak-maps', { title: 'Ruined fort' }, 'image/png');
  const publicToken = await createWithImage(admin, 'chak-maps/' + mapId + '/tokens', {
    name: 'Adventurer', ownerUsername: owner.username,
  }, 'image/png');
  const hiddenToken = await createWithImage(admin, 'chak-maps/' + mapId + '/tokens', {
    name: 'Secret sentry', ownerUsername: owner.username,
  }, 'image/png');
  const fogToken = await createWithImage(admin, 'chak-maps/' + mapId + '/tokens', {
    name: 'Fog sentry',
  }, 'image/png');
  const created = (await api(admin, 'GET', 'chak-maps/' + mapId)).included;
  for (const [id, x] of [[publicToken, 0.75], [fogToken, 0.25]]) {
    const { moveVersion } = created.find(token => token.id === id).attributes;
    await api(admin, 'POST', 'chak-tokens/' + id + '/move', { x, y: 0.25, moveVersion }, 200, 'chak-tokens');
  }
  await api(admin, 'PATCH', 'chak-tokens/' + hiddenToken + '/presentation', { condition: 'В дозоре', hidden: true }, 200, 'chak-tokens');
  await api(admin, 'PATCH', 'chak-tokens/' + publicToken + '/presentation', { condition: 'Скрытность', hidden: false }, 200, 'chak-tokens');
  for (const post of [target, other]) {
    await api(admin, 'POST', 'chak-map-embeds', { postId: Number(post.id), mapId: Number(mapId) }, 201, 'chak-map-embeds');
  }

  await admin.goto('/maps/' + mapId);
  const editor = admin.getByRole('region', { name: 'Слои карты' });
  await editor.getByRole('button', { name: 'Добавить метку' }).click();
  await editor.getByRole('textbox', { name: 'Название', exact: true }).fill('Вход');
  await editor.getByLabel('Слева, %').fill('80');
  await editor.getByLabel('Сверху, %').fill('75');
  await editor.getByRole('button', { name: 'Сохранить слой' }).click();
  await expect(editor.getByText('Вход', { exact: true })).toBeVisible();

  const map = (await api(admin, 'GET', 'chak-maps/' + mapId)).data.attributes;
  const scene = [...map.scene,
    { kind: 'overlay', label: 'Дорога', visible: true, x: 0.58, y: 0.1, right: 0.9, bottom: 0.35, color: '#55aa33' },
    { kind: 'marker', label: 'Секретный вход', visible: true, x: 0.2, y: 0.2, color: '#55aa33' },
    { kind: 'overlay', label: 'Скрытая ловушка', visible: false, x: 0.6, y: 0.1, right: 0.8, bottom: 0.3, color: '#55aa33' },
    { kind: 'fog', label: 'Левый сектор', visible: true, x: 0, y: 0, right: 0.5, bottom: 1 },
  ];
  await api(admin, 'PATCH', 'chak-maps/' + mapId, { scene, sceneVersion: 'stale' }, 409);
  await api(admin, 'PATCH', 'chak-maps/' + mapId, { scene, sceneVersion: map.sceneVersion }, 200);
  await api(admin, 'PATCH', 'chak-maps/' + mapId, { backgroundUrl: 'https://example.test/secret.jpg' }, 400);

  await admin.goto(target.url);
  const controls = savedPost(admin, target.id);
  await controls.getByRole('button', { name: 'Настройки сессии' }).click();
  await controls.getByLabel('Название игровой сессии').fill('Осада форта');
  await controls.getByLabel('Ведущий этой сессии (имя пользователя)').fill(gm.username);
  await controls.getByRole('button', { name: 'Сохранить сессию' }).click();
  await expect(controls.getByText('Осада форта', { exact: true })).toBeVisible();

  const playerContext = await browser.newContext({ baseURL: testInfo.project.use.baseURL });
  const gmContext = await browser.newContext({ baseURL: testInfo.project.use.baseURL });
  try {
    const player = await playerContext.newPage();
    const host = await gmContext.newPage();
    await login(player, owner.username, owner.password);
    await login(host, gm.username, gm.password);
    const first = 'chak-map-embeds/' + target.id;
    const second = 'chak-map-embeds/' + other.id;
    const playerMap = await api(player, 'GET', first);
    const playerLabels = playerMap.data.attributes.scene.map(item => item.label);
    expect(playerLabels).toEqual(['Вход', 'Дорога']);
    expect(playerMap.included.map(item => item.id)).toEqual([publicToken]);
    expect(playerMap.included[0].attributes.condition).toBe('Скрытность');

    const asset = playerMap.data.attributes.backgroundUrl;
    expect(await pixel(player, await player.request.get(asset + '&staff=1'), 120, 120)).toEqual([29, 36, 52, 255]);
    expect(await pixel(player, await player.request.get(asset), 700, 120)).toEqual([77, 114, 129, 255]);
    expect(await pixel(player, await player.request.get(map.backgroundUrl), 120, 120)).toEqual([29, 36, 52, 255]);
    const staffBoard = await api(host, 'GET', first);
    expect(staffBoard.included.map(item => item.id)).toEqual([publicToken, hiddenToken, fogToken]);
    const hiddenAsset = staffBoard.included.find(item => item.id === hiddenToken).attributes.imageUrl;
    expect((await player.request.get(hiddenAsset)).status()).toBe(404);
    expect((await host.request.get(hiddenAsset)).status()).toBe(200);
    expect(await pixel(host, await host.request.get(staffBoard.data.attributes.backgroundUrl), 120, 120)).toEqual([77, 114, 129, 255]);
    const otherBoard = await api(host, 'GET', second);
    expect(otherBoard.included.map(item => item.id)).toEqual([publicToken]);
    expect(await pixel(host, await host.request.get(otherBoard.data.attributes.backgroundUrl), 120, 120)).toEqual([29, 36, 52, 255]);
    const synced = await api(host, 'GET', 'chak-map-sync?postIds=' + target.id + ',' + other.id);
    expect(synced.data.map(snapshot => snapshot.attributes.tokens.length)).toEqual([3, 1]);
    expect(synced.data.map(snapshot => snapshot.attributes.canManageMaps)).toEqual([true, false]);

    const move = '/tokens/' + publicToken + '/move';
    const version = playerMap.included[0].attributes.moveVersion;
    await api(host, 'GET', 'chak-maps/' + mapId, undefined, 403);
    await api(host, 'POST', second + move, { moveVersion: version, x: 0.7, y: 0.7 }, 403, 'chak-tokens');
    await api(host, 'POST', first + move, { x: 0.7, y: 0.7 }, 200, 'chak-tokens');
    await api(host, 'PATCH', first + '/session', { name: 'Осада форта', paused: true, gmUsername: owner.username }, 403, 'chak-map-sessions');
    await api(host, 'PATCH', first + '/session', { name: 'Осада форта', paused: true }, 200, 'chak-map-sessions');
    await player.goto(target.url);
    const board = savedPost(player, target.id).locator('.ChakMapEmbed');
    await expect(board.getByText('Ходы игроков приостановлены')).toBeVisible();
    await expect(board.getByText('Вход', { exact: true })).toBeVisible();
    await expect(board.getByAltText('Adventurer')).not.toHaveClass(/is-mine/);
    await expect(board.getByAltText('Secret sentry')).toHaveCount(0);
    const current = (await api(player, 'GET', first)).included[0].attributes.moveVersion;
    await api(player, 'POST', first + move, { moveVersion: current, x: 0.8, y: 0.8 }, 403, 'chak-tokens');
    await api(player, 'POST', second + move, { x: 0.8, y: 0.8 }, 200, 'chak-tokens');
    await api(host, 'PATCH', first + '/session', { name: 'Осада форта', paused: false }, 200, 'chak-map-sessions');
    await api(player, 'POST', first + move, { x: 0.9, y: 0.9 }, 200, 'chak-tokens');
  } finally {
    await Promise.all([playerContext.close(), gmContext.close()]);
  }
});
