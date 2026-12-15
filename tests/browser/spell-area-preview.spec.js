const { test, expect } = require('@playwright/test');
const { api, createMap, discussion, login, mapImage, savedPost } = require('./helpers');

const toggleArea = (embed) => embed.getByRole('button', { name: 'Область заклинания', exact: true });
const cell = 64;
const sourceWidth = 800;
const sourceHeight = 600;

async function circleGeometry(circle) {
  return circle.evaluate((element) => ({
    x: Number(element.getAttribute('cx')),
    y: Number(element.getAttribute('cy')),
    radius: Number(element.getAttribute('r')),
  }));
}

async function circleScale(circle) {
  return circle.evaluate((element) => {
    const transform = element.getScreenCTM();
    return { x: transform.a, y: transform.d };
  });
}

test('spell areas stay local and scale with a clipped map without moving an owned token', async ({ page, browser }, testInfo) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await mapImage(page);
  await login(page);
  const { id: postId, url } = await discussion(page, 'Spell area preview');
  const mapId = await createMap(page, 'Spell area map ' + Date.now());
  await api(page, 'PATCH', 'chak-maps/' + mapId, { gridEnabled: true, gridSize: cell, snapToGrid: false });

  const username = 'spellplayer' + Date.now();
  const password = 'Disposable-preview-only-9821';
  await api(page, 'POST', 'users', {
    username, password, email: username + '@example.test', isEmailConfirmed: true,
  }, 201, 'users');
  const { data: ownedToken } = await api(page, 'POST', 'chak-maps/' + mapId + '/tokens', {
    name: 'Owned preview token', imageUrl: '/smoke-map.svg', ownerUsername: username,
  }, 201, 'chak-tokens');
  await api(page, 'POST', 'chak-map-embeds', { postId: Number(postId), mapId: Number(mapId) }, 201, 'chak-map-embeds');
  await page.reload();
  const adminEmbed = savedPost(page, postId).locator('.ChakMapEmbed');
  await expect(toggleArea(adminEmbed)).toHaveAttribute('aria-pressed', 'false');

  const context = await browser.newContext({ baseURL: testInfo.project.use.baseURL });
  try {
    const player = await context.newPage();
    player.on('pageerror', (error) => errors.push(error.message));
    await mapImage(player);
    await login(player, username, password);
    await player.goto(url);
    const embed = savedPost(player, postId).locator('.ChakMapEmbed');
    const token = embed.getByAltText(ownedToken.attributes.name, { exact: true });
    await expect(token).toHaveClass(/is-mine/);
    const writes = [];
    player.on('request', (request) => {
      const { pathname } = new URL(request.url());
      if (pathname.startsWith('/api/chak-') && !['GET', 'HEAD', 'OPTIONS'].includes(request.method())) {
        writes.push(request.method() + ' ' + pathname);
      }
    });

    const toggle = toggleArea(embed);
    const area = embed.locator('.ChakMap-spellArea');
    const shape = embed.getByLabel(/^Форма области/);
    const size = embed.getByLabel('Размер области в клетках', { exact: true });
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    await expect(shape).toHaveValue('circle');
    await expect(size).toHaveValue('2');
    const circle = area.locator('circle');
    await expect(circle).toBeVisible();
    const original = await circleGeometry(circle);
    expect(original.x).toBeCloseTo(sourceWidth / 2, 2);
    expect(original.y).toBeCloseTo(sourceHeight / 2, 2);
    expect(original.radius).toBe(2 * cell);
    const fitScale = await circleScale(circle);

    const zoom = embed.getByRole('slider', { name: 'Масштаб игровой карты', exact: true });
    await zoom.fill('200');
    await zoom.dispatchEvent('input');
    await expect(embed.locator('.ChakMap-zoomValue')).toHaveText('200%');
    expect(await circleGeometry(circle)).toEqual(original);
    // A non-scaling stroke contributes a constant width to the visual bounds.
    const zoomedScale = await circleScale(circle);
    expect(zoomedScale.x / fitScale.x).toBeCloseTo(2, 2);
    expect(zoomedScale.y / fitScale.y).toBeCloseTo(2, 2);

    const viewport = embed.locator('.ChakMap-viewport');
    await viewport.scrollIntoViewIfNeeded();
    const viewportBox = await viewport.boundingBox();
    const canvasBox = await embed.locator('.ChakMap-canvas').boundingBox();
    expect(canvasBox.width / canvasBox.height).toBeCloseTo(sourceWidth / sourceHeight, 2);
    expect(canvasBox.height).toBeGreaterThan(viewportBox.height);
    expect(await viewport.evaluate((element) => getComputedStyle(element).overflow)).toBe('hidden');

    const target = { x: 496, y: 408 };
    await player.mouse.click(canvasBox.x + target.x * canvasBox.width / sourceWidth,
      canvasBox.y + target.y * canvasBox.height / sourceHeight);
    await expect.poll(async () => {
      const geometry = await circleGeometry(circle);
      return Math.max(Math.abs(geometry.x - target.x), Math.abs(geometry.y - target.y));
    }).toBeLessThan(2);
    const beforeKey = await circleGeometry(circle);
    await embed.getByRole('group', { name: 'Расположение области', exact: true }).press('ArrowLeft');
    await expect.poll(async () => (await circleGeometry(circle)).x).toBeCloseTo(beforeKey.x - cell, 2);
    expect((await circleGeometry(circle)).y).toBe(beforeKey.y);

    await size.selectOption('4');
    await expect.poll(async () => (await circleGeometry(circle)).radius).toBeCloseTo(original.radius * 2, 2);
    await shape.selectOption('square');
    await expect(area.locator('rect')).toBeVisible();
    await shape.selectOption('cone');
    const cone = area.locator('path');
    await expect(cone).toBeVisible();
    const firstCone = await cone.getAttribute('d');
    expect(firstCone).toBeTruthy();
    await embed.getByLabel(/^Направление конуса/).selectOption('90');
    await expect(cone).not.toHaveAttribute('d', firstCone);
    await expect(toggleArea(adminEmbed)).toHaveAttribute('aria-pressed', 'false');
    await expect(adminEmbed.locator('.ChakMap-spellArea')).toHaveCount(0);

    await shape.selectOption('circle');
    await viewport.scrollIntoViewIfNeeded();
    const tokenBox = await token.boundingBox();
    const tokenX = tokenBox.x + tokenBox.width / 2;
    const tokenY = tokenBox.y + tokenBox.height / 2;
    const placedAwayFromToken = await circleGeometry(circle);
    await player.mouse.click(tokenX, tokenY);
    await expect.poll(async () => (await circleGeometry(circle)).x).not.toBe(placedAwayFromToken.x);
    await player.mouse.move(tokenX, tokenY);
    await player.mouse.down();
    await player.mouse.move(tokenX + 40, tokenY + 25, { steps: 5 });
    await player.mouse.up();
    const saved = await api(player, 'GET', 'chak-map-embeds/' + postId);
    const tokenAfter = saved.included.find((item) => item.id === ownedToken.id);
    expect(tokenAfter.attributes).toMatchObject({ x: ownedToken.attributes.x, y: ownedToken.attributes.y });
    expect(writes).toEqual([]);

    await shape.press('Escape');
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await expect(area).toHaveCount(0);
    await toggle.click();
    await expect(area).toBeVisible();
    await toggle.click();
    await expect(area).toHaveCount(0);
    await toggle.click();
    await expect(area).toBeVisible();
    await player.reload();
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await expect(area).toHaveCount(0);
    expect(writes).toEqual([]);
    expect(errors).toEqual([]);
  } finally {
    await context.close();
  }
});
