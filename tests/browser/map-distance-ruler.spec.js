const { test, expect } = require('@playwright/test');
const { api, createMap, discussion, login, mapImage, savedPost } = require('./helpers');

const cell = 64;
const imageWidth = 800;
const imageHeight = 600;
const rulerToggle = (embed) => embed.getByRole('button', { name: 'Линейка', exact: true });
const areaToggle = (embed) => embed.getByRole('button', { name: 'Область заклинания', exact: true });

async function clickMapPoint(page, viewport, canvas, point) {
  await viewport.scrollIntoViewIfNeeded();
  const position = await canvas.evaluate((element, point) => {
    const image = element.getBoundingClientRect();
    const clip = element.parentElement.getBoundingClientRect();
    const x = image.left + point.x * image.width / point.width;
    const y = image.top + point.y * image.height / point.height;
    const visible = x > Math.max(0, clip.left) && x < Math.min(window.innerWidth, clip.right)
      && y > Math.max(0, clip.top) && y < Math.min(window.innerHeight, clip.bottom);
    return { x, y, visible };
  }, { ...point, width: imageWidth, height: imageHeight });
  expect(position.visible).toBe(true);
  await page.mouse.click(position.x, position.y);
}

async function endpoints(line) {
  return line.evaluate((element) => ({
    x1: Number(element.getAttribute('x1')),
    y1: Number(element.getAttribute('y1')),
    x2: Number(element.getAttribute('x2')),
    y2: Number(element.getAttribute('y2')),
  }));
}

async function scale(line) {
  return line.evaluate((element) => {
    const transform = element.getScreenCTM();
    return { x: transform.a, y: transform.d };
  });
}

test('a gridded post map measures locally across zoom without moving an owned token', async ({ page, browser }, testInfo) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await mapImage(page);
  await login(page);
  const { id: postId, url } = await discussion(page, 'Map distance ruler');
  const mapId = await createMap(page, 'Distance ruler map ' + Date.now());
  await api(page, 'PATCH', 'chak-maps/' + mapId, { gridEnabled: true, gridSize: cell, snapToGrid: false });

  const username = 'rulerplayer' + Date.now();
  const password = 'Disposable-ruler-only-9821';
  await api(page, 'POST', 'users', {
    username, password, email: username + '@example.test', isEmailConfirmed: true,
  }, 201, 'users');
  const { data: ownedToken } = await api(page, 'POST', 'chak-maps/' + mapId + '/tokens', {
    name: 'Owned ruler token', imageUrl: '/smoke-map.svg', ownerUsername: username,
  }, 201, 'chak-tokens');
  await api(page, 'POST', 'chak-map-embeds', { postId: Number(postId), mapId: Number(mapId) }, 201, 'chak-map-embeds');
  await page.reload();
  const adminEmbed = savedPost(page, postId).locator('.ChakMapEmbed');
  await expect(rulerToggle(adminEmbed)).toHaveAttribute('aria-pressed', 'false');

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

    const toggle = rulerToggle(embed);
    const area = areaToggle(embed);
    const ruler = embed.locator('.ChakMap-ruler');
    const line = ruler.locator('line.ChakMap-rulerLine');
    const result = embed.locator('output[aria-label="Расстояние в клетках"]');
    const viewport = embed.locator('.ChakMap-viewport');
    const canvas = embed.locator('.ChakMap-canvas');
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await area.click();
    await expect(area).toHaveAttribute('aria-pressed', 'true');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    await expect(area).toHaveAttribute('aria-pressed', 'false');
    await expect(embed.locator('.ChakMap-spellArea')).toHaveCount(0);
    await expect(ruler).toBeVisible();
    await expect(line).toHaveCount(0);

    const start = { x: 304, y: 172 };
    const end = { x: 496, y: 428 };
    await clickMapPoint(player, viewport, canvas, start);
    await expect(line).toHaveCount(0);
    await clickMapPoint(player, viewport, canvas, end);
    await expect(line).toBeVisible();
    const measured = await endpoints(line);
    expect(Math.abs(measured.x1 - start.x)).toBeLessThan(2);
    expect(Math.abs(measured.y1 - start.y)).toBeLessThan(2);
    expect(Math.abs(measured.x2 - end.x)).toBeLessThan(2);
    expect(Math.abs(measured.y2 - end.y)).toBeLessThan(2);
    const reportedDistance = parseFloat((await result.innerText()).replace(',', '.'));
    expect(reportedDistance).toBeCloseTo(5, 1);
    const fitScale = await scale(line);

    const zoom = embed.getByRole('slider', { name: 'Масштаб игровой карты', exact: true });
    await zoom.fill('200');
    await zoom.dispatchEvent('input');
    await expect(embed.locator('.ChakMap-zoomValue')).toHaveText('200%');
    expect(await endpoints(line)).toEqual(measured);
    const zoomedScale = await scale(line);
    expect(zoomedScale.x / fitScale.x).toBeCloseTo(2, 2);
    expect(zoomedScale.y / fitScale.y).toBeCloseTo(2, 2);
    expect(parseFloat((await result.innerText()).replace(',', '.'))).toBe(reportedDistance);
    await expect(rulerToggle(adminEmbed)).toHaveAttribute('aria-pressed', 'false');
    await expect(adminEmbed.locator('.ChakMap-ruler')).toHaveCount(0);

    await clickMapPoint(player, viewport, canvas, { x: 424, y: 272 });
    await expect(line).toHaveCount(0);
    await token.scrollIntoViewIfNeeded();
    const tokenBox = await token.boundingBox();
    const tokenX = tokenBox.x + tokenBox.width / 2;
    const tokenY = tokenBox.y + tokenBox.height / 2;
    await player.mouse.move(tokenX, tokenY);
    await player.mouse.down();
    await player.mouse.move(tokenX + 30, tokenY + 20, { steps: 5 });
    await player.mouse.up();
    const saved = await api(player, 'GET', 'chak-map-embeds/' + postId);
    const tokenAfter = saved.included.find((item) => item.id === ownedToken.id);
    expect(tokenAfter.attributes).toMatchObject({ x: ownedToken.attributes.x, y: ownedToken.attributes.y });
    expect(writes).toEqual([]);

    await area.click();
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await expect(ruler).toHaveCount(0);
    await zoom.fill('100');
    await zoom.dispatchEvent('input');
    const keyboardMap = embed.getByRole('group', { name: 'Расположение точек линейки', exact: true });
    await toggle.press('Enter');
    await expect(keyboardMap).toBeFocused();
    await keyboardMap.press('Enter');
    for (let i = 0; i < 3; i++) await keyboardMap.press('ArrowRight');
    for (let i = 0; i < 4; i++) await keyboardMap.press('ArrowDown');
    await keyboardMap.press('Enter');
    await expect(result).toHaveText('5 кл.');
    const keyboardPoints = await endpoints(line);
    expect(keyboardPoints.x2 - keyboardPoints.x1).toBeCloseTo(3 * cell, 2);
    expect(keyboardPoints.y2 - keyboardPoints.y1).toBeCloseTo(4 * cell, 2);
    await keyboardMap.press('Escape');
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await expect(ruler).toHaveCount(0);

    await toggle.click();
    await keyboardMap.press('Enter');
    await keyboardMap.press('ArrowRight');
    await keyboardMap.press('Enter');
    await expect(result).toHaveText('1 кл.');
    await player.reload();
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await expect(ruler).toHaveCount(0);
    expect(writes).toEqual([]);
    expect(errors).toEqual([]);
  } finally {
    await context.close();
  }
});
