// Run only on the disposable, freshly installed package forum with flarum/tags.
const { chromium, expect } = require('@playwright/test');
const { api, login, savedPost, openPicker, createWithImage } = require('./helpers');

const baseURL = 'http://127.0.0.1:8888';
const name = 'Archive token';
const player = 'archiveplayer';
const password = 'Archive-fixture-only-9821';

async function formattedReply(page, url) {
  const fallback = new Set();
  page.on('response', response => {
    const path = new URL(response.url()).pathname;
    if (response.status() === 200 && path.startsWith('/assets/xslt-polyfill/')) fallback.add(path);
  });
  // Remove just the browser feature, never inject a replacement or mock HTTP.
  await page.addInitScript(() => { delete window.XSLTProcessor; });
  await login(page, player, password);
  await page.goto(url);
  const first = page.locator('.PostStream-item[data-number="1"] .Post-body');
  await expect(first.locator('b, strong')).toHaveText('Archive topic');
  await page.getByRole('button', { name: 'Reply', exact: true }).click();
  const editor = page.locator('.TextEditor textarea');
  await editor.fill('Archive reply');
  await editor.selectText();
  await page.locator('.MarkdownToolbar button:has(.fa-bold)').click();
  await expect(editor).toHaveValue('**Archive reply**');
  const pending = page.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/posts');
  await page.getByRole('button', { name: 'Post Reply', exact: true }).click();
  const response = await pending;
  expect(response.status()).toBe(201);
  const id = (await response.json()).data.id;
  await page.reload();
  const body = savedPost(page, id).locator('.Post-body');
  await expect(body.locator('b, strong')).toHaveText('Archive reply');
  // The minified bundle in 2.0.2 embeds WASM. A separate engine request
  // need not occur. Prove the fallback was loaded AND can transform XML.
  expect(fallback.has('/assets/xslt-polyfill/xslt-polyfill.min.js')).toBe(true);
  expect(await page.evaluate(() => {
    const parse = xml => new DOMParser().parseFromString(xml, 'application/xml');
    const processor = new XSLTProcessor();
    processor.importStylesheet(parse('<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">' +
      '<xsl:template match="/"><verified><xsl:value-of select="input"/></verified></xsl:template></xsl:stylesheet>'));
    return processor.transformToDocument(parse('<input>ok</input>')).querySelector('verified')?.textContent;
  })).toBe('ok');
  const engine = await page.request.get('/assets/xslt-polyfill/dist/xslt-wasm.js');
  expect(engine.status()).toBe(200);
  expect(engine.headers()['content-type']).toMatch(/javascript/);
  console.log('Stock XSLT fallback loaded. First post, Bold button and persisted reply verified.');
  return id;
}

async function checkTagAccess(admin, owner, tag, topic, postId, tokenId) {
  const route = 'chak-map-embeds/' + postId;
  const move = route + '/tokens/' + tokenId + '/move';
  const sync = 'chak-map-sync?postIds=' + postId;
  await api(owner, 'POST', move, { x: 0.25, y: 0.75 }, 200, 'chak-tokens');
  const original = await api(owner, 'GET', route);
  const token = original.included[0];
  expect(token).toMatchObject({ id: tokenId, attributes: { ownerUsername: player, x: 0.25, y: 0.75 } });
  const images = [original.data.attributes.backgroundUrl, token.attributes.imageUrl];
  async function checkImages(status) {
    for (const url of images) {
      expect(new URL(url, baseURL).origin).toBe(baseURL);
      const response = await owner.request.get(url);
      expect(response.status()).toBe(status);
      expect(response.headers()['cache-control']).toBe('private, no-store');
      if (status === 404) expect(response.headers()['content-type'] || '').not.toMatch(/^image\//);
    }
  }
  await checkImages(200);
  expect((await api(owner, 'GET', sync)).data[0].attributes.available).toBe(true);

  // Restrict the existing tag through Flarum's own API. Keep the same
  // authenticated session, known image URLs and valid move precondition.
  await api(admin, 'PATCH', 'tags/' + tag, { isRestricted: true }, 200, 'tags');
  await api(owner, 'GET', 'discussions/' + topic, undefined, 404);
  const hidden = await api(owner, 'GET', route, undefined, 404);
  const denied = await api(owner, 'POST', move, {
    x: 0.8, y: 0.2, moveVersion: token.attributes.moveVersion,
  }, 404, 'chak-tokens');
  for (const result of [hidden, denied]) {
    expect(result.data).toBeUndefined();
    expect(result.included).toBeUndefined();
  }
  const closed = await api(owner, 'GET', sync);
  expect(closed.data).toEqual([{ type: 'chak-map-snapshots', id: postId, attributes: { available: false } }]);
  expect(closed.included).toBeUndefined();
  await checkImages(404);
  await api(admin, 'GET', route);

  await api(admin, 'PATCH', 'tags/' + tag, { isRestricted: false }, 200, 'tags');
  expect(await api(owner, 'GET', route)).toEqual(original);
  await checkImages(200);
  await owner.reload();
  const post = savedPost(owner, postId);
  await post.scrollIntoViewIfNeeded();
  await expect(post.getByAltText(name, { exact: true })).toHaveClass(/is-mine/);
  console.log('Restricting a real tag blocked discussion, embed, move, sync data and both images. Access restored, token unchanged.');
}

async function main() {
  if (process.env.GITHUB_ACTIONS !== 'true' || !process.env.RUNNER_TEMP) throw new Error('Isolated archive CI only.');
  const browser = await chromium.launch();
  const errors = [];
  try {
    const admin = await browser.newPage({ baseURL });
    const owner = await browser.newPage({ baseURL });
    for (const page of [admin, owner]) {
      page.on('pageerror', error => errors.push(error.message));
      page.on('console', message => {
        if (message.type() === 'error' && /mithril|vnode|keyed|XSLTProcessor/i.test(message.text())) errors.push(message.text());
      });
    }
    await login(admin);
    await api(admin, 'POST', 'users', { username: player, password, email: player + '@example.test', isEmailConfirmed: true }, 201, 'users');
    const tag = (await api(admin, 'POST', 'tags', { name: 'Tabletop', slug: 'tabletop', isPrimary: true }, 201, 'tags')).data.id;
    const topic = (await api(admin, 'POST', 'discussions', {
      title: 'Installed archive', content: '[b]Archive topic[/b]',
    }, 201, 'discussions', { tags: { data: [{ type: 'tags', id: tag }] } })).data.id;
    const url = '/d/' + topic;
    const postId = await formattedReply(owner, url);
    expect(errors).toEqual([]);

    const mapId = await createWithImage(admin, 'chak-maps', { title: 'Archive board' }, 'image/png');
    const tokenId = await createWithImage(admin, 'chak-maps/' + mapId + '/tokens', { name, ownerUsername: player }, 'image/jpeg');
    await admin.goto(url);
    const modal = await openPicker(savedPost(admin, postId), admin);
    await modal.locator('#chak-map-search').fill(mapId);
    await modal.getByRole('button', { name: 'Прикрепить карту #' + mapId, exact: true }).click();
    await expect(modal).toHaveCount(0);
    await owner.reload();
    const post = savedPost(owner, postId);
    await post.scrollIntoViewIfNeeded();
    await expect(post.getByAltText(name, { exact: true })).toHaveClass(/is-mine/);
    await checkTagAccess(admin, owner, tag, topic, postId, tokenId);
    expect(errors).toEqual([]);
  } finally {
    if (errors.length) console.error('Forum script errors:', errors);
    await browser.close();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
