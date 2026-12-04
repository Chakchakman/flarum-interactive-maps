// Run only from the disposable upgrade workflow; keep this outside Playwright's *.spec discovery.
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { chromium, expect } = require('@playwright/test');
const { login, api, discussion, openPicker, savedPost, createMap, mapImage, rasterFile } = require('./helpers');

const baseURL = 'http://127.0.0.1:8888';
const buildOnly = process.env.UPGRADE_ROUTE === 'build-only';
const player = 'upgradeplayer';
const password = 'Rehearsal-only-player-9821';
const mapTitle = 'Карта до обновления';
const tokenName = 'Фишка до обновления';
const marker = id => `[interactive-map id=${id}]`;
const bold = post => post.locator('.Post-body b, .Post-body strong');

async function upload(page, route, fields, mime) {
  const result = await page.request.post('/api/' + route, {
    headers: { 'X-CSRF-Token': await page.evaluate(() => app.session.csrfToken) },
    multipart: { ...fields, image: await rasterFile(page, mime) },
  });
  expect(result.status(), route).toBe(201);
  return (await result.json()).data.id;
}

async function imageDigest(page, url, mime) {
  expect(new URL(url, baseURL).origin).toBe(baseURL);
  const response = await page.request.get(url);
  expect(response.status()).toBe(200);
  expect(response.headers()['content-type']).toBe(mime);
  expect(response.headers()['cache-control']).toBe('private, no-store');
  const bytes = await response.body();
  expect(bytes.length).toBeGreaterThan(0);
  return createHash('sha256').update(bytes).digest('hex');
}

async function seed(page) {
  await login(page);
  await api(page, 'POST', 'users', { username: player, password, email: player + '@example.test', isEmailConfirmed: true }, 201, 'users');
  const topic = await discussion(page, 'Upgrade rehearsal');
  const postId = await postReply(page, '[b]Original map post[/b]');
  // 494b41d supports private uploads. e917eaa uses the legacy URL fields.
  const mapId = buildOnly
    ? await upload(page, 'chak-maps', { title: mapTitle }, 'image/png')
    : await createMap(page, mapTitle);
  const route = 'chak-maps/' + mapId + '/tokens';
  const fields = { name: tokenName, ownerUsername: player };
  const tokenId = buildOnly
    ? await upload(page, route, fields, 'image/jpeg')
    : (await api(page, 'POST', route, { ...fields, imageUrl: '/smoke-map.svg' }, 201, 'chak-tokens')).data.id;
  const target = savedPost(page, postId);
  const modal = await openPicker(target, page);
  await modal.locator('#chak-map-search').fill(String(mapId));
  await modal.getByRole('button', { name: 'Прикрепить карту #' + mapId, exact: true }).click();
  await expect(target.locator('.ChakMapEmbed')).toContainText(mapTitle);
  if (buildOnly) {
    await api(page, 'PATCH', 'chak-map-embeds/' + postId,
      { displayPosition: 'above', startsCollapsed: true }, 200, 'chak-map-embeds');
  }
  return { firstId: topic.id, postId, pathname: new URL(topic.url).pathname, mapId, tokenId };
}

async function checkLayout(post, position, collapsed) {
  const board = post.locator('.ChakMapEmbed');
  const toggle = board.getByRole('button', { name: collapsed ? 'Показать карту' : 'Свернуть карту', exact: true });
  await expect(toggle).toHaveAttribute('aria-expanded', String(!collapsed));
  if (collapsed) await expect(board.locator('.ChakMap-board')).toHaveCount(0);
  const order = await post.evaluate(node => [...node.querySelectorAll('.Post-header, .Post-body, .ChakMapEmbed')]
    .map(el => el.matches('.Post-header') ? 'header' : el.matches('.Post-body') ? 'text' : 'map'));
  expect(order).toEqual(position === 'above' ? ['header', 'map', 'text'] : ['header', 'text', 'map']);
  return toggle;
}

async function readOriginal(page, ids, before = false) {
  const post = savedPost(page, ids.postId);
  await expect(bold(post)).toHaveText('Original map post');
  const board = post.locator('.ChakMapEmbed');
  const token = board.getByAltText(tokenName, { exact: true });
  if (buildOnly) await (await checkLayout(post, 'above', true)).click();
  else if (!before) await checkLayout(post, 'below', false);
  await board.scrollIntoViewIfNeeded();
  await expect(token).toHaveClass(/is-mine/);
  if (before) {
    await api(page, 'POST', 'chak-map-embeds/' + ids.postId + '/tokens/' + ids.tokenId + '/move',
      { x: 0.375, y: 0.625 }, 200, 'chak-tokens');
    await page.reload();
    if (buildOnly) await (await checkLayout(post, 'above', true)).click();
  }
  await expect(token).toBeVisible();
  const position = await token.evaluate(node => [parseFloat(node.style.left), parseFloat(node.style.top)]);
  expect(position).toEqual([37.5, 62.5]);
  const doc = await api(page, 'GET', 'chak-map-embeds/' + ids.postId);
  expect(doc.data.id).toBe(ids.mapId);
  expect(doc.data.attributes.title).toBe(mapTitle);
  expect(doc.included).toHaveLength(1);
  expect(doc.included[0]).toMatchObject({ id: ids.tokenId, attributes: { ownerUsername: player, x: 0.375, y: 0.625 } });
  const snapshot = { map: doc.data, token: doc.included[0] };
  if (buildOnly) {
    snapshot.background = await imageDigest(page, doc.data.attributes.backgroundUrl, 'image/png');
    snapshot.portrait = await imageDigest(page, doc.included[0].attributes.imageUrl, 'image/jpeg');
  }
  return snapshot;
}

async function postReply(page, text) {
  await page.getByRole('button', { name: 'Reply', exact: true }).click();
  await expect(page.locator('.TextEditor-controls')).toBeVisible();
  await page.locator('.TextEditor textarea').fill(text);
  const response = page.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/posts');
  await page.getByRole('button', { name: 'Post Reply', exact: true }).click();
  const saved = await response;
  expect(saved.status()).toBe(201);
  const replyId = (await saved.json()).data.id;
  await expect(savedPost(page, replyId)).toBeVisible();
  return replyId;
}

async function checkReply(post, ids) {
  await expect(bold(post)).toHaveText('Reply after upgrade');
  await expect(post.locator('.Post-body')).toContainText(marker(ids.mapId));
}

async function staffChecks(admin, reader, ids, replyId) {
  // Never target the existing association, even if the fixture IDs are wrong.
  expect([ids.firstId, ids.postId].map(String)).not.toContain(String(replyId));
  const route = 'chak-map-embeds/' + replyId;
  await api(reader, 'POST', 'chak-map-embeds', { postId: Number(replyId), mapId: Number(ids.mapId) }, 403, 'chak-map-embeds');
  await login(admin);
  await admin.goto(ids.pathname);
  const reply = savedPost(admin, replyId);
  const menu = reply.getByRole('button', { name: 'Toggle post controls dropdown menu' });
  const modal = await openPicker(reply, admin);
  await modal.locator('#chak-map-search').fill(marker(ids.mapId));
  await modal.getByRole('button', { name: 'Прикрепить карту #' + ids.mapId, exact: true }).click();
  await expect(modal).toHaveCount(0);
  await api(reader, 'PATCH', route, { displayPosition: 'above' }, 403, 'chak-map-embeds');
  await api(reader, 'DELETE', route, undefined, 403);

  // Start with the attachment defaults, then change one setting at a time.
  const layouts = [['below', false], ['above', false], ['above', true], ['below', true]];
  for (const [index, [position, collapsed]] of layouts.entries()) {
    if (index) {
      await menu.click();
      await admin.getByRole('button', { name: 'Отображение карты', exact: true }).click();
      await modal.locator('#chak-map-position').selectOption(position);
      await modal.locator('#chak-map-collapsed').selectOption(String(collapsed));
      await modal.getByRole('button', { name: 'Сохранить', exact: true }).click();
      await expect(modal).toHaveCount(0);
    }
    await reader.reload();
    const copy = savedPost(reader, replyId);
    await checkReply(copy, ids);
    const toggle = await checkLayout(copy, position, collapsed);
    if (collapsed) await toggle.click();
    await copy.locator('.ChakMapEmbed').scrollIntoViewIfNeeded();
    await expect(copy.getByAltText(tokenName, { exact: true })).toHaveClass(/is-mine/);
    await checkLayout(savedPost(reader, ids.postId), buildOnly ? 'above' : 'below', buildOnly);
    // Opening the reply locally must not change the persisted state for staff.
    await admin.reload();
    await checkLayout(reply, position, collapsed);
    console.log(`Reply layout verified in two sessions: ${position}, collapsed=${collapsed}`);
  }
  await menu.click();
  admin.once('dialog', dialog => dialog.accept());
  await admin.getByRole('button', { name: 'Открепить карту', exact: true }).click();
  await expect(reply.locator('.ChakMapEmbed')).toHaveCount(0);
  await api(reader, 'GET', route, undefined, 404);
  await reader.reload();
  await checkReply(savedPost(reader, replyId), ids);
  await expect(savedPost(reader, replyId).locator('.ChakMapEmbed')).toHaveCount(0);
}

async function main() {
  const mode = process.argv[2];
  if (process.env.GITHUB_ACTIONS !== 'true' || !process.env.RUNNER_TEMP || !['before', 'after'].includes(mode)) {
    throw new Error('Run via the isolated populated-upgrade workflow.');
  }
  const receipt = path.join(process.env.RUNNER_TEMP, 'old-forum-fixture.json');
  const browser = await chromium.launch();
  const errors = [];
  async function session() {
    const page = await browser.newPage({ baseURL });
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', message => {
      if (message.type() === 'error' && /mithril|vnode|keyed|XSLTProcessor/i.test(message.text())) errors.push(message.text());
    });
    await mapImage(page);
    return page;
  }
  async function openTopic(ids) {
    const page = await session();
    await login(page, player, password);
    await page.goto(ids.pathname);
    const first = savedPost(page, ids.firstId);
    await expect(bold(first)).toHaveText('Original smoke post');
    await expect(first.locator('.ChakMapEmbed')).toHaveCount(0);
    expect(errors).toEqual([]);
    return page;
  }
  try {
    if (mode === 'before') {
      const admin = await session();
      const ids = await seed(admin);
      await admin.close();
      const data = await readOriginal(await openTopic(ids), ids, true);
      fs.writeFileSync(receipt, JSON.stringify({ ids, data }), { flag: 'wx', mode: 0o600 });
    } else {
      const { ids, data } = JSON.parse(fs.readFileSync(receipt, 'utf8'));
      const page = await openTopic(ids);
      const replyId = await postReply(page, '[b]Reply after upgrade[/b]\n' + marker(ids.mapId));
      await page.reload();
      await checkReply(savedPost(page, replyId), ids);
      await expect(savedPost(page, replyId).locator('.ChakMapEmbed')).toHaveCount(0);
      expect(errors).toEqual([]);
      console.log('First post, editor, formatted reply and inert marker verified before map checks.');
      expect(await readOriginal(page, ids)).toEqual(data);
      expect(errors).toEqual([]);
      await staffChecks(await session(), page, ids, replyId);
      expect(await readOriginal(page, ids)).toEqual(data);
      if (buildOnly) console.log('Both private image SHA-256 values match before upgrade and after detach.');
    }
    expect(errors).toEqual([]);
    console.log(mode === 'before' ? 'Old post, player-owned token and saved position verified.' :
      'Same saved post, map, owner and position verified; a BBCode reply survived reload.');
  } finally {
    if (errors.length) console.error('Forum script errors:', errors);
    await browser.close();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
