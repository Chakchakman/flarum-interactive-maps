const { test, expect } = require('@playwright/test');
const { login, api, mapImage, createMap } = require('./helpers');

test('catalog create dialog is shared by the toolbar and every centered plus, including on small screens', async ({ page }) => {
  await login(page);
  await mapImage(page);
  const name = 'Перевал ' + Date.now();
  await createMap(page, name);
  await createMap(page, 'Верховья' + 'р'.repeat(145));
  await page.goto('/maps');
  const rows = page.locator('.ChakMaps-cardRow');
  const dialog = page.getByRole('dialog');
  const open = page.getByRole('button', { name: 'Создать карту', exact: true });
  await expect(open).toBeVisible();
  await expect(page.locator('#chak-map-title, .ChakImageUpload')).toHaveCount(0);
  await expect(rows.nth(1)).toContainText(name);
  const count = await rows.count();
  await expect(rows.locator('.ChakMaps-addButton')).toHaveCount(count);
  await expect(rows.locator('.ChakMaps-deleteButton')).toHaveCount(count);
  for (const width of [1280, 390, 320]) {
    await page.setViewportSize({ width, height: 820 });
    expect(await page.locator('.ChakMaps-page').evaluate(node => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
    for (const row of [rows.first(), rows.nth(1)]) {
      const card = await row.getByRole('link').boundingBox();
      const plus = await row.getByRole('button', { name: 'Создать новую карту' }).boundingBox();
      const trash = await row.getByRole('button', { name: /Удалить карту/ }).boundingBox();
      expect(Math.abs(card.x + card.width / 2 - plus.x - plus.width / 2)).toBeLessThan(1);
      expect(plus.y).toBeGreaterThanOrEqual(card.y + card.height - 1);
      expect(trash.x).toBeGreaterThan(card.x);
      expect(trash.x + trash.width).toBeLessThanOrEqual(card.x + card.width);
      expect(trash.y).toBeGreaterThan(card.y);
      expect(trash.y + trash.height).toBeLessThanOrEqual(card.y + card.height);
    }
  }
  await open.click();
  await expect(dialog.getByRole('heading', { name: 'Новая карта' })).toBeVisible();
  await expect(dialog.locator('#chak-map-title')).toBeFocused();
  await dialog.locator('#chak-map-title').fill('Отменить');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(rows).toHaveCount(count);
  await rows.nth(1).getByRole('button', { name: 'Создать новую карту' }).press('Enter');
  await expect(dialog.getByRole('heading', { name: 'Новая карта' })).toBeVisible();
  await expect(dialog.locator('#chak-map-title')).toHaveValue('');
  await expect(dialog.locator('#chak-map-background-url')).toHaveValue('');
  await dialog.locator('#chak-map-title').fill('Другая карта');
  await dialog.locator('#chak-map-background-url').fill('/smoke-map.svg');
  let creates = 0;
  page.on('request', r => {
    if (r.method() === 'POST' && new URL(r.url()).pathname === '/api/chak-maps') creates++;
  });
  await dialog.getByRole('button', { name: 'Создать карту' }).dblclick();
  await page.waitForURL(/\/maps\/\d+$/);
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Другая карта', exact: true })).toBeVisible();
  expect(creates).toBe(1);
});

test('trash confirms the selected map without following its link and leaves adjacent links usable', async ({ page }) => {
  await login(page);
  await mapImage(page);
  const other = await createMap(page, 'Keep ' + Date.now());
  const title = 'Удалить только эту ' + Date.now();
  const id = await createMap(page, title);
  await page.goto('/maps');
  const row = page.locator('.ChakMaps-cardRow').filter({ hasText: title });
  const trash = row.getByRole('button', { name: /Удалить карту/ });
  const deletes = [];
  page.on('request', request => {
    if ((request.headers()['x-http-method-override'] || request.method()).toUpperCase() === 'DELETE') {
      deletes.push(new URL(request.url()).pathname);
    }
  });
  let message;
  page.once('dialog', d => { message = d.message(); return d.dismiss(); });
  await trash.click();
  expect(message).toContain(title);
  await expect(page).toHaveURL(/\/maps$/);
  await expect(row).toBeVisible();
  expect(deletes).toEqual([]);
  page.once('dialog', d => d.accept());
  await trash.press('Enter');
  await expect(row).toHaveCount(0);
  await expect(page).toHaveURL(/\/maps$/);
  expect(deletes).toEqual(['/api/chak-maps/' + id]);
  await page.locator('.ChakMaps-card[href$="/maps/' + other + '"]').click();
  await expect(page).toHaveURL(new RegExp('/maps/' + other + '$'));
  await expect(page.locator('.ChakMap-board')).toBeVisible();
});

test('an empty catalog has one create action and a player never receives catalog tools', async ({ page, browser }, info) => {
  await login(page);
  const username = 'catalog' + Date.now(), password = 'Catalog-fixture-only-9821';
  await api(page, 'POST', 'users', { username, password, email: username+'@example.test', isEmailConfirmed: true }, 201, 'users');
  await page.route('**/api/chak-maps', route => route.fulfill({ json:{data:[],meta:{canManage:true}} }));
  await page.goto('/maps');
  await expect(page.locator('.ChakMaps-empty')).toBeVisible();
  await expect(page.locator('.ChakMaps-addButton, .ChakMaps-deleteButton')).toHaveCount(0);
  await page.getByRole('button', { name: 'Создать карту' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Отмена' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const context = await browser.newContext({ baseURL: info.project.use.baseURL });
  try {
    const player = await context.newPage();
    await login(player, username, password);
    await player.goto('/maps');
    await expect(player.locator('.ChakMaps-error')).toContainText('Каталог карт доступен только');
    await expect(player.locator('.ChakMaps-page button, .ChakMaps-card')).toHaveCount(0);
    expect((await player.request.get('/api/chak-maps')).status()).toBe(403);
  } finally { await context.close(); }
});
