const { test, expect } = require('@playwright/test');
const { login, api, savedPost, discussion, createWithImage } = require('./helpers');

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const inspector = page => page.getByRole('region', { name: 'Слои карты' });

async function gesture(page, from, to) {
  const surface = page.locator('.ChakArt-surface');
  await expect(surface).toBeVisible();
  await surface.scrollIntoViewIfNeeded();
  const box = await surface.boundingBox();
  const move = (p, steps) => page.mouse.move(box.x + box.width * p[0], box.y + box.height * p[1], { steps });
  await move(from, 1);
  await page.mouse.down();
  await move(to, 10);
  await page.mouse.up();
}

async function fixture(page, title) {
  await login(page);
  const post = await discussion(page, title);
  const id = await createWithImage(page, 'chak-maps', { title }, 'image/png');
  await api(page, 'PATCH', 'chak-maps/' + id, { gridEnabled: true, gridSize: 40 });
  await api(page, 'POST', 'chak-map-embeds', { postId: Number(post.id), mapId: Number(id) }, 201, 'chak-map-embeds');
  const username = 'art' + Date.now();
  const password = 'Disposable-art-only-9821';
  await api(page, 'POST', 'users', {
    username, password, email: username + '@example.test', isEmailConfirmed: true,
  }, 201, 'users');
  return { post, id, username, password, read: async () => (await api(page, 'GET', 'chak-maps/' + id)).data.attributes };
}

test('several spell previews remain private until an editor publishes and reopens the layer', async ({ page, browser }, testInfo) => {
  const { post, id, username, password, read } = await fixture(page, 'Several spells');
  const context = await browser.newContext({ baseURL: testInfo.project.use.baseURL });
  try {
    const player = await context.newPage();
    await login(player, username, password);
    await player.goto(post.url);
    const board = savedPost(player, post.id).locator('.ChakMapEmbed');
    await button(board, 'Область заклинания').click();
    await button(board, 'Добавить фигуру').click();
    await expect(board.locator('.ChakMap-spellArea circle')).toHaveCount(2);
    await expect(button(board, 'Сохранить как слой')).toHaveCount(0);
    await expect(button(board, 'Карандаш')).toHaveCount(0);
    await button(board, 'Удалить фигуру').click();
    await expect(board.locator('.ChakMap-spellArea circle')).toHaveCount(1);
    await button(board, 'Область заклинания').click();
    await page.reload();
    const embed = savedPost(page, post.id).locator('.ChakMapEmbed');
    await button(embed, 'Область заклинания').click();
    await expect(embed.locator('.ChakMap-grid')).toHaveAttribute('viewBox', '0 0 800 600');
    await gesture(page, [0.5, 0.5], [0.2, 0.3]);
    await button(embed, 'Добавить фигуру').click();
    await embed.getByLabel(/^Форма области/).selectOption('cone');
    await embed.getByLabel('Угол конуса', { exact: true }).fill('60');
    const handle = embed.locator('.ChakArt-resize');
    await handle.scrollIntoViewIfNeeded();
    const box = await handle.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + 35, box.y + 54, { steps: 5 });
    await page.mouse.up();
    await expect(embed.getByLabel('Поворот', { exact: true })).not.toHaveValue('0');
    await embed.getByLabel('Выбранная фигура').selectOption('0');
    await expect(embed.getByLabel(/^Форма области/)).toHaveValue('circle');
    await embed.getByLabel('Размер области в клетках', { exact: true }).selectOption('1.5');
    await expect(embed.locator('.ChakMap-spellArea circle')).toHaveAttribute('r', '60');
    await button(embed, 'Сохранить как слой').click();
    await embed.getByLabel('Название слоя').fill('Две области');
    expect((await read()).scene).toEqual([]);
    await button(embed, 'Показать всем').click();
    await expect(embed.locator('.ChakArt-surface')).toHaveCount(0);
    const map = await read();
    expect(map.scene[0].figures).toHaveLength(2);
    expect(map.scene[0].figures[0].anchor.x).toBeCloseTo(0.2, 2);
    expect(map.scene[0].figures[1]).toMatchObject({ shape: 'cone', aperture: 60 });
    await button(board, 'Обновить карту').click();
    await expect(board.locator('.ChakArt-spells path')).toHaveCount(1);
    await expect(board.locator('.ChakArt-spells circle')).toHaveAttribute('r', '60');
    await api(player, 'PATCH', 'chak-maps/' + id, { scene: map.scene, sceneVersion: map.sceneVersion }, 403);
    await page.goto('/maps/' + id);
    await button(inspector(page), 'Изменить').click();
    await page.getByLabel('Выбранная фигура').selectOption('1');
    await expect(page.getByLabel(/^Форма области/)).toHaveValue('cone');
    await page.getByLabel(/^Форма области/).selectOption('line');
    await page.getByLabel('Ширина области в клетках').selectOption('2.5');
    await button(inspector(page), 'Сохранить слой').click();
    await expect(inspector(page).getByText('Две области', { exact: true })).toBeVisible();
    await page.reload();
    await expect(page.locator('.ChakArt-spells rect')).toHaveAttribute('height', '100');
    await expect(page.locator('.ChakArt-spells circle')).toHaveAttribute('r', '60');
    await button(inspector(page), 'Область заклинания').click();
    await page.getByLabel(/^Форма области/).selectOption('rectangle');
    await expect(page.locator('.ChakMap-spellArea rect')).toBeVisible();
    await button(inspector(page), 'Отмена').click();
    expect((await read()).scene).toHaveLength(1);
  } finally {
    await context.close();
  }
});

test('only map editors draw, erase and publish strokes, including across fog, rotation and sync', async ({ page, browser }, testInfo) => {
  const { post, id, username, password, read } = await fixture(page, 'Pencil strokes');
  const path = 'chak-maps/' + id;
  const embedPath = 'chak-map-embeds/' + post.id;
  await page.goto('/maps/' + id);
  const editor = inspector(page);
  await button(editor, 'Карандаш').click();
  await editor.getByLabel('Название', { exact: true }).fill('Тропа');
  await page.getByLabel('Толщина', { exact: true }).fill('10');
  await gesture(page, [0.7, 0.25], [0.85, 0.75]);
  await gesture(page, [0.3, 0.75], [0.2, 0.4]);
  const strokes = page.locator('.ChakArt-drawing path');
  await expect(strokes).toHaveCount(2);
  await button(page, 'Шаг назад').click();
  await expect(strokes).toHaveCount(1);
  await button(page, 'Шаг вперёд').click();
  await expect(strokes).toHaveCount(2);
  await button(page, 'Ластик').click();
  await strokes.last().click();
  await expect(strokes).toHaveCount(1);
  await button(page, 'Шаг назад').click();
  await expect(strokes).toHaveCount(2);
  expect((await read()).scene).toEqual([]);
  await button(editor, 'Сохранить слой').click();
  await expect(button(editor, 'Тропа')).toBeVisible();
  const saved = await read();
  expect(saved.scene[0].strokes[0].width).toBe(10);
  await button(editor, 'Изменить').click();
  await button(page, 'Очистить').click();
  await expect(strokes).toHaveCount(0);
  await button(editor, 'Отмена').click();
  await expect(strokes).toHaveCount(2);
  const first = await strokes.first().getAttribute('d');
  await api(page, 'PATCH', path, { rotation: 90 });
  await page.reload();
  await expect(strokes).toHaveCount(2);
  await expect(strokes.first()).not.toHaveAttribute('d', first);
  const scene = [...saved.scene,
    { kind: 'drawing', label: 'Hidden', visible: false, strokes: saved.scene[0].strokes },
    { kind: 'fog', label: 'Left', visible: true, x: 0, y: 0, right: 0.5, bottom: 1 },
  ];
  await api(page, 'PATCH', path, { scene, sceneVersion: saved.sceneVersion });
  const context = await browser.newContext({ baseURL: testInfo.project.use.baseURL });
  try {
    const player = await context.newPage();
    await login(player, username, password);
    const visible = (await api(player, 'GET', embedPath)).data.attributes.scene;
    expect(visible).toHaveLength(1);
    expect(visible[0].strokes).toEqual([saved.scene[0].strokes[0]]);
    const sync = await api(player, 'GET', 'chak-map-sync?postIds=' + post.id);
    expect(sync.data[0].attributes.scene).toEqual(visible);
    await player.goto(post.url);
    const board = savedPost(player, post.id).locator('.ChakMapEmbed');
    await expect(board.locator('.ChakArt-drawing path')).toHaveCount(1);
    await expect(button(board, 'Карандаш')).toHaveCount(0);
    const write = { scene: saved.scene, sceneVersion: (await read()).sceneVersion };
    await api(player, 'PATCH', path, write, 403);
    await api(page, 'PATCH', embedPath + '/session', { name: 'GM', paused: false, gmUsername: username }, 200, 'chak-map-sessions');
    await player.reload();
    await button(board, 'Область заклинания').click();
    await expect(button(board, 'Сохранить как слой')).toHaveCount(0);
    await expect(button(board, 'Карандаш')).toHaveCount(0);
    await api(player, 'PATCH', path, write, 403);
    await api(player, 'GET', path, undefined, 403);
    await api(page, 'PATCH', path, { scene: saved.scene, sceneVersion: saved.sceneVersion }, 409);
    await api(page, 'PATCH', path, { ...write, scene: [{ ...saved.scene[0], strokes: [{ points: [[0, 10001]], color: '#ffffff', width: 2 }] }] }, 400);
    expect((await read()).scene).toHaveLength(3);
  } finally {
    await context.close();
  }
});

test('a narrow touch board can sketch, cancel a gesture and switch back to token controls', async ({ browser }, testInfo) => {
  const context = await browser.newContext({
    baseURL: testInfo.project.use.baseURL, hasTouch: true, isMobile: true, viewport: { width: 1280, height: 820 },
  });
  try {
    const page = await context.newPage();
    await login(page);
    const id = await createWithImage(page, 'chak-maps', { title: 'Touch drawing' }, 'image/png');
    await createWithImage(page, 'chak-maps/' + id + '/tokens', { name: 'Scout' }, 'image/png');
    await page.setViewportSize({ width: 320, height: 760 });
    await page.goto('/maps/' + id);
    const editor = inspector(page);
    const writes = [];
    page.on('request', req => { if (req.url().endsWith('/move')) writes.push(req.url()); });
    const client = await context.newCDPSession(page);
    const surface = page.locator('.ChakArt-surface');
    const strokes = page.locator('.ChakArt-drawing path');
    const fit = async () => {
      await expect(surface).toBeVisible();
      await expect.poll(() => page.locator('.ChakArt-tools').evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    };
    await button(editor, 'Карандаш').tap();
    await fit();
    await surface.scrollIntoViewIfNeeded();
    const box = await surface.boundingBox();
    const x = box.x + box.width / 2, y = box.y + box.height / 2;
    const send = (type, touchPoints) => client.send('Input.dispatchTouchEvent', { type, touchPoints });
    for (const end of ['touchCancel', 'touchEnd']) {
      await send('touchStart', [{ x, y, id: 1 }]);
      await send('touchMove', [{ x: x + 55, y: y - 30, id: 1 }]);
      await send(end, []);
      await expect(strokes).toHaveCount(end === 'touchCancel' ? 0 : 1);
    }
    await button(editor, 'Сохранить слой').tap();
    await button(editor, 'Область заклинания').tap();
    await button(page, 'Добавить фигуру').tap();
    await expect(page.getByLabel('Выбранная фигура')).toHaveValue('1');
    await page.getByLabel(/^Форма области/).selectOption('cone');
    await fit();
    await button(editor, 'Отмена').tap();
    await expect(surface).toHaveCount(0);
    await expect(page.getByAltText('Scout', { exact: true })).toHaveClass(/is-mine/);
    expect(writes).toEqual([]);
  } finally {
    await context.close();
  }
});
