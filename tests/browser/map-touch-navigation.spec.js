const { test, expect } = require('@playwright/test');
const { login, api, savedPost, discussion, createWithImage } = require('./helpers');

test('touch navigation pans and zooms without sending token moves, and can restore normal scroll', async ({ page: admin, browser }, testInfo) => {
  await login(admin);
  const post = await discussion(admin, 'Touch navigation');
  const mapId = await createWithImage(admin, 'chak-maps', { title: 'Touch board' }, 'image/png');
  await createWithImage(admin, 'chak-maps/' + mapId + '/tokens', {
    name: 'Touch token', ownerUsername: 'smokeadmin',
  }, 'image/png');
  await api(admin, 'POST', 'chak-map-embeds', { postId: Number(post.id), mapId: Number(mapId) }, 201, 'chak-map-embeds');

  const context = await browser.newContext({
    baseURL: testInfo.project.use.baseURL, hasTouch: true, isMobile: true, viewport: { width: 1280, height: 820 },
  });
  try {
    const page = await context.newPage();
    await login(page);
    await page.setViewportSize({ width: 390, height: 820 });
    const moves = [];
    page.on('request', request => { if (request.url().endsWith('/move')) moves.push(request.url()); });
    await page.goto(post.url);
    const board = savedPost(page, post.id).locator('.ChakMap-board');
    const toggle = board.getByRole('button', { name: 'Жесты карты' });
    const viewport = board.locator('.ChakMap-viewport');
    const canvas = board.locator('.ChakMap-canvas');
    await expect(viewport).toHaveCSS('touch-action', 'pan-y');
    await toggle.click();
    await expect(viewport).toHaveCSS('touch-action', 'none');
    await viewport.scrollIntoViewIfNeeded();
    const box = await viewport.boundingBox();
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    const client = await context.newCDPSession(page);
    const send = (type, touchPoints) => client.send('Input.dispatchTouchEvent', { type, touchPoints });
    await send('touchStart', [{ x: x - 30, y, id: 1 }, { x: x + 30, y, id: 2 }]);
    await send('touchMove', [{ x: x - 65, y, id: 1 }, { x: x + 65, y, id: 2 }]);
    await send('touchEnd', []);
    await expect(board.getByLabel('Масштаб игровой карты')).toHaveValue('220');
    const left = await canvas.evaluate(element => element.style.left);
    await send('touchStart', [{ x, y, id: 1 }]);
    await send('touchMove', [{ x: x + 55, y, id: 1 }]);
    await send('touchEnd', []);
    await expect.poll(() => canvas.evaluate(element => element.style.left)).not.toBe(left);
    expect(moves).toEqual([]);

    await toggle.click();
    await expect(viewport).toHaveCSS('touch-action', 'pan-y');
    await expect(board.getByAltText('Touch token', { exact: true })).toHaveClass(/is-mine/);
  } finally {
    await context.close();
  }
});
