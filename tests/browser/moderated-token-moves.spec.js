const { test, expect } = require('@playwright/test');
const { login, api, savedPost, discussion, mapImage, createMap } = require('./helpers');

const REVIEW_MOVES = 'chakchakman-interactive-maps.token.reviewMoves';

async function createMember(admin, prefix) {
  const username = prefix + Date.now();
  const password = 'Moderation-fixture-only-9821';
  const created = await api(admin, 'POST', 'users', {
    username, password, email: username + '@example.test', isEmailConfirmed: true,
  }, 201, 'users');
  return { id: created.data.id, username, password };
}

async function reviewGrant(admin, groupIds) {
  const response = await admin.request.post('/api/permission', {
    headers: { 'X-CSRF-Token': await admin.evaluate(() => app.session.csrfToken) },
    data: { permission: REVIEW_MOVES, groupIds },
  });
  expect(response.status(), await response.text()).toBe(204);
}

test('moderated maps retain the token position until authorized approval and keep free mode available', async ({ page: admin, browser }, testInfo) => {
  const errors = [];
  await login(admin);
  await mapImage(admin);
  const owner = await createMember(admin, 'player');
  const reviewer = await createMember(admin, 'reviewer');
  const group = (await api(admin, 'POST', 'groups', {
    nameSingular: 'Move reviewer ' + Date.now(), namePlural: 'Move reviewers',
    color: '#445566', icon: 'fas fa-check',
  }, 201, 'groups')).data.id;
  const assignment = await admin.request.patch('/api/users/' + reviewer.id, {
    headers: { 'X-CSRF-Token': await admin.evaluate(() => app.session.csrfToken) },
    data: { data: { type: 'users', id: reviewer.id, relationships: { groups: { data: [{ type: 'groups', id: group }] } } } },
  });
  expect(assignment.status(), await assignment.text()).toBe(200);
  const target = await discussion(admin, 'Moderated moves');
  const mapId = await createMap(admin, 'Moderated board');
  await api(admin, 'PATCH', 'chak-maps/' + mapId, { snapToGrid: false });
  const tokenId = (await api(admin, 'POST', 'chak-maps/' + mapId + '/tokens', {
    name: 'Player figure', imageUrl: '/smoke-map.svg', ownerUsername: owner.username,
  }, 201, 'chak-tokens')).data.id;
  await api(admin, 'POST', 'chak-map-embeds', { postId: Number(target.id), mapId: Number(mapId) }, 201, 'chak-map-embeds');
  const base = 'chak-map-embeds/' + target.id;
  const move = base + '/tokens/' + tokenId + '/move';
  const review = id => base + '/tokens/' + tokenId + '/move-requests/' + id;
  const current = async () => (await api(admin, 'GET', base)).included[0].attributes;
  const submit = async (player, x, y) => (await api(player, 'POST', move,
    { x, y, moveVersion: (await current()).moveVersion }, 202, 'chak-tokens')).meta.moveRequest;
  const decision = (actor, id, value, code) => api(actor, 'PATCH', review(id), { decision: value }, code, 'chak-token-move-requests');

  await admin.goto('/admin');
  const original = await admin.evaluate(() => app.data.permissions['chakchakman-interactive-maps.token.reviewMoves'] || []);
  await reviewGrant(admin, [...original, group]);
  const playerContext = await browser.newContext({ baseURL: testInfo.project.use.baseURL });
  const reviewerContext = await browser.newContext({ baseURL: testInfo.project.use.baseURL });
  try {
    const player = await playerContext.newPage();
    const moderator = await reviewerContext.newPage();
    for (const page of [admin, player, moderator]) page.on('pageerror', error => errors.push(error.message));
    await login(player, owner.username, owner.password);
    await login(moderator, reviewer.username, reviewer.password);
    await mapImage(player);
    await mapImage(moderator);
    await api(moderator, 'GET', 'chak-maps/' + mapId, undefined, 403);

    // Existing maps begin in immediate-move mode.
    await api(player, 'POST', move, { x: 0.4, y: 0.4 }, 200, 'chak-tokens');
    await admin.goto('/maps/' + mapId);
    const mode = admin.getByLabel('Режим перемещения игроков');
    await expect(mode).toHaveValue('free');
    const saveMode = async value => {
      const response = admin.waitForResponse(r => r.request().method() !== 'GET' && r.url().endsWith('/chak-maps/' + mapId));
      await mode.selectOption(value);
      expect((await response).status()).toBe(200);
      await expect(mode).toBeEnabled();
      await expect(mode).toHaveValue(value);
    };
    await saveMode('review');

    await moderator.goto(target.url);
    const moderation = savedPost(moderator, target.id).getByRole('region', { name: 'Заявки на перемещение' });
    await expect(moderation).toContainText('Заявок пока нет');
    await player.goto(target.url);
    const board = savedPost(player, target.id).locator('.ChakMapEmbed');
    const token = board.getByAltText('Player figure', { exact: true });
    await expect(token).toBeVisible();
    const box = await token.boundingBox();
    const canvas = await board.locator('.ChakMap-canvas').boundingBox();
    const filed = player.waitForResponse(r => r.request().method() === 'POST' && r.url().endsWith('/' + move));
    await player.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await player.mouse.down();
    await player.mouse.move(canvas.x + canvas.width * 0.6, canvas.y + canvas.height * 0.65);
    await player.mouse.up();
    const submission = await filed;
    expect(submission.status()).toBe(202);
    const originalRequest = (await submission.json()).meta.moveRequest;
    await expect(board.getByRole('status')).toContainText('Ход ждёт подтверждения');
    expect(await current()).toMatchObject({ x: 0.4, y: 0.4 });

    // A user cannot decide their own move without the review grant.
    await decision(player, originalRequest.id, 'approve', 403);
    await expect(moderation.getByText('Player figure')).toBeVisible({ timeout: 12000 });
    await expect(savedPost(moderator, target.id).getByAltText('Цель хода: Player figure')).toBeVisible();
    await moderation.getByRole('button', { name: 'Подтвердить' }).click();
    await expect(board.getByRole('status')).toContainText('Ход подтверждён', { timeout: 12000 });
    expect((await current()).x).toBeCloseTo(originalRequest.x, 8);
    expect((await current()).y).toBeCloseTo(originalRequest.y, 8);
    await decision(moderator, originalRequest.id, 'approve', 409);

    const earlier = await submit(player, 0.25, 0.3);
    const latest = await submit(player, 0.8, 0.7);
    await decision(moderator, earlier.id, 'approve', 404);
    await decision(moderator, latest.id, 'reject', 200);
    await expect(board.getByRole('status')).toContainText('Ход отклонён', { timeout: 12000 });
    expect((await current()).x).toBeCloseTo(originalRequest.x, 8);

    const hidden = await submit(player, 0.2, 0.3);
    const discussionId = new URL(target.url).pathname.split('/').pop().split('-')[0];
    await api(admin, 'PATCH', 'discussions/' + discussionId, { isHidden: true }, 200, 'discussions');
    await decision(moderator, hidden.id, 'approve', 404);
    await decision(admin, hidden.id, 'approve', 409); // Requester lost visibility.
    expect((await current()).x).toBeCloseTo(originalRequest.x, 8);
    await api(admin, 'PATCH', 'discussions/' + discussionId, { isHidden: false }, 200, 'discussions');

    const manual = await submit(player, 0.24, 0.31);
    const { moveVersion } = await current();
    await api(admin, 'POST', 'chak-tokens/' + tokenId + '/move', { x: 0.49, y: 0.51, moveVersion }, 200, 'chak-tokens');
    await decision(moderator, manual.id, 'approve', 404);
    expect(await current()).toMatchObject({ x: 0.49, y: 0.51 });

    const reassigned = await submit(player, 0.2, 0.1);
    for (const ownerUsername of [reviewer.username, owner.username]) {
      await api(admin, 'PATCH', 'chak-tokens/' + tokenId + '/owner', { ownerUsername }, 200, 'chak-tokens');
    }
    await decision(moderator, reassigned.id, 'approve', 404);

    const pending = await submit(player, 0.1, 0.2);
    await reviewGrant(admin, original);
    await decision(moderator, pending.id, 'approve', 403);
    expect((await api(moderator, 'GET', base)).meta.moveRequests).toEqual([]);

    await saveMode('free');
    await decision(admin, pending.id, 'approve', 404);
    await api(player, 'POST', move, { x: 0.9, y: 0.9 }, 200, 'chak-tokens');
    expect(await current()).toMatchObject({ x: 0.9, y: 0.9 });

    // A reviewer who also plays sees both requests, but only their own status.
    await reviewGrant(admin, [...original, group]);
    await saveMode('review');
    await submit(player, 0.4, 0.6);
    const own = (await api(admin, 'POST', 'chak-maps/' + mapId + '/tokens', {
      name: 'Reviewer figure', imageUrl: '/smoke-map.svg', ownerUsername: reviewer.username,
    }, 201, 'chak-tokens')).data;
    const ownBase = base + '/tokens/' + own.id;
    const proposed = await api(moderator, 'POST', ownBase + '/move',
      { x: 0.7, y: 0.2, moveVersion: own.attributes.moveVersion }, 202, 'chak-tokens');
    await moderator.goto(target.url);
    const rows = moderation.getByRole('listitem');
    await expect(rows).toHaveCount(2);
    const approveButton = { name: 'Подтвердить' };
    await expect(rows.filter({ hasText: 'Player figure' }).getByRole('button', approveButton)).toBeEnabled();
    await expect(rows.filter({ hasText: 'Reviewer figure' }).getByRole('button', approveButton)).toBeDisabled();
    await expect(savedPost(moderator, target.id).locator('.ChakMapEmbed [role="status"]'))
      .toHaveText(['Reviewer figure · Ход ждёт подтверждения']);
    await api(moderator, 'PATCH', ownBase + '/move-requests/' + proposed.meta.moveRequest.id,
      { decision: 'approve' }, 403, 'chak-token-move-requests');
    expect(errors).toEqual([]);
  } finally {
    await reviewGrant(admin, original);
    await Promise.all([playerContext.close(), reviewerContext.close()]);
  }
});
