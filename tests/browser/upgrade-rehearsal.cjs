// Run only from the disposable upgrade workflow; keep this outside Playwright's *.spec discovery.
const fs = require('node:fs');
const path = require('node:path');
const { chromium, expect } = require('@playwright/test');
const { login, api, discussion, openPicker, savedPost, createMap, mapImage } = require('./helpers');

const baseURL = 'http://127.0.0.1:8888';
const buildOnly = process.env.UPGRADE_ROUTE === 'build-only';
const player = 'upgradeplayer';
const password = 'Rehearsal-only-player-9821';
const mapTitle = 'Карта до обновления';
const tokenName = 'Фишка до обновления';

async function seed(page) {
  await login(page);
  await api(page, 'POST', 'users', { username: player, password, email: player + '@example.test', isEmailConfirmed: true }, 201, 'users');
  const target = await discussion(page, 'Upgrade rehearsal');
  const mapId = await createMap(page, mapTitle);
  const token = await api(page, 'POST', 'chak-maps/' + mapId + '/tokens', {
    name: tokenName, imageUrl: '/smoke-map.svg', ownerUsername: player,
  }, 201, 'chak-tokens');
  const modal = await openPicker(target.post, page);
  await modal.locator('#chak-map-search').fill(String(mapId));
  await modal.getByRole('button', { name: 'Прикрепить карту #' + mapId, exact: true }).click();
  await expect(target.post.locator('.ChakMapEmbed')).toContainText(mapTitle);
  if (buildOnly) {
    await api(page, 'PATCH', 'chak-map-embeds/' + target.id,
      { displayPosition: 'above', startsCollapsed: true }, 200, 'chak-map-embeds');
  }
  return { postId: target.id, pathname: new URL(target.url).pathname, mapId, tokenId: token.data.id };
}

async function openSavedLayout(post, board) {
  const show = board.getByRole('button', { name: 'Показать карту', exact: true });
  await expect(show).toHaveAttribute('aria-expanded', 'false');
  expect(await post.evaluate(node => Boolean(node.querySelector('.ChakMapEmbed').compareDocumentPosition(
    node.querySelector('.Post-body')) & Node.DOCUMENT_POSITION_FOLLOWING))).toBe(true);
  await show.click();
}

async function readAsPlayer(page, ids, before) {
  await login(page, player, password);
  await page.goto(ids.pathname);
  const post = savedPost(page, ids.postId);
  await expect(post.locator('.Post-body b, .Post-body strong')).toHaveText('Original smoke post');
  const board = post.locator('.ChakMapEmbed');
  const token = board.getByAltText(tokenName, { exact: true });
  if (buildOnly) await openSavedLayout(post, board);
  await expect(token).toHaveClass(/is-mine/);
  if (before) {
    await api(page, 'POST', 'chak-map-embeds/' + ids.postId + '/tokens/' + ids.tokenId + '/move',
      { x: 0.375, y: 0.625 }, 200, 'chak-tokens');
    await page.reload();
    if (buildOnly) await openSavedLayout(post, board);
  } else if (!buildOnly) {
    await expect(board.getByRole('button', { name: 'Свернуть карту', exact: true })).toHaveAttribute('aria-expanded', 'true');
    expect(await post.evaluate(node => Boolean(node.querySelector('.Post-body').compareDocumentPosition(
      node.querySelector('.ChakMapEmbed')) & Node.DOCUMENT_POSITION_FOLLOWING))).toBe(true);
  }
  await expect(token).toBeVisible();
  const position = await token.evaluate(node => [parseFloat(node.style.left), parseFloat(node.style.top)]);
  expect(position).toEqual([37.5, 62.5]);
  const doc = await api(page, 'GET', 'chak-map-embeds/' + ids.postId);
  expect(doc.data.id).toBe(ids.mapId);
  expect(doc.data.attributes.title).toBe(mapTitle);
  expect(doc.included).toHaveLength(1);
  expect(doc.included[0]).toMatchObject({ id: ids.tokenId, attributes: { ownerUsername: player, x: 0.375, y: 0.625 } });
  return { map: doc.data, token: doc.included[0] };
}

async function postReply(page, ids) {
  await page.getByRole('button', { name: 'Reply', exact: true }).click();
  await expect(page.locator('.TextEditor-controls')).toBeVisible();
  await page.locator('.TextEditor textarea').fill('[b]Reply after upgrade[/b]');
  const response = page.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/posts');
  await page.getByRole('button', { name: 'Post Reply', exact: true }).click();
  const saved = await response;
  expect(saved.status()).toBe(201);
  const replyId = (await saved.json()).data.id;
  await page.reload();
  await expect(savedPost(page, replyId).locator('.Post-body b, .Post-body strong')).toHaveText('Reply after upgrade');
  const original = savedPost(page, ids.postId);
  if (buildOnly) await openSavedLayout(original, original.locator('.ChakMapEmbed'));
  await expect(original.getByAltText(tokenName, { exact: true })).toBeVisible();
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
    await mapImage(page);
    return page;
  }
  try {
    if (mode === 'before') {
      const admin = await session();
      const ids = await seed(admin);
      await admin.close();
      const data = await readAsPlayer(await session(), ids, true);
      fs.writeFileSync(receipt, JSON.stringify({ ids, data }), { flag: 'wx', mode: 0o600 });
    } else {
      const { ids, data } = JSON.parse(fs.readFileSync(receipt, 'utf8'));
      const page = await session();
      expect(await readAsPlayer(page, ids, false)).toEqual(data);
      await postReply(page, ids);
    }
    expect(errors).toEqual([]);
    console.log(mode === 'before' ? 'Old post, player-owned token and saved position verified.' :
      'Same saved post, map, owner and position verified; a BBCode reply survived reload.');
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
