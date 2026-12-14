const { test, expect } = require('@playwright/test');
const { api, createWithImage, discussion, login, rasterFile, savedPost } = require('./helpers');

async function frame(page) {
  const canvas = page.locator('.ChakMap-canvas');
  await canvas.evaluate(node => node.parentElement.scrollIntoView({ block: 'center' }));
  const rect = await canvas.boundingBox();
  return (x, y) => [rect.x + rect.width * x, rect.y + rect.height * y];
}

async function draw(page, from, to) {
  await expect(page.locator('.ChakScene-picker')).toBeVisible();
  const at = await frame(page);
  await page.mouse.move(...at(...from));
  await page.mouse.down();
  await page.mouse.move(...at(...to), { steps: 6 });
  await expect(page.locator('.ChakScene-outline')).toBeVisible();
  await page.mouse.up();
  await expect(page.locator('.ChakScene-inline .ChakScene-caption')).toBeVisible();
}

async function name(page, text, label = 'Название области') {
  await page.getByRole('button', { name: label, exact: true }).click();
  const input = page.locator('.ChakScene-nameForm input');
  await expect(input).toBeFocused();
  await input.fill(text);
  await expect(page.locator('.ChakScene-form input.FormControl').first()).toHaveValue(text);
  await input.press('Enter');
  await expect(page.locator('.ChakScene-nameForm')).toHaveCount(0);
}

test('drag or pick two corners, name on the canvas, rename and cancel without moving tokens', async ({page}) => {
  await login(page);
  const id = await createWithImage(page, 'chak-maps', {title:'Vault'}, 'image/png');
  await createWithImage(page, 'chak-maps/' + id + '/tokens', { name:'Guard' }, 'image/png');
  const read = () => api(page, 'GET', 'chak-maps/' + id);
  const original = (await read()).included[0].attributes;
  const writes = [];
  page.on('request', req => { if (/\/api\/chak-/.test(req.url()) && req.method() !== 'GET') writes.push(req.headers()['x-http-method-override']?.toUpperCase() ?? req.method()); });
  await page.goto('/maps/' + id);
  const button = label => page.getByRole('button', { name: label, exact: true });
  const zoom = page.getByLabel('Масштаб игровой карты');
  await zoom.focus();
  await zoom.press('ArrowRight');
  await expect(zoom).toHaveValue('110');
  await button('Добавить слой').click();
  await draw(page, [0.5,0.5], [0.18,0.21]);
  expect(writes).toEqual([]);
  await name(page, 'Хранилище');
  expect(writes).toEqual(['PATCH']);
  const area = (await read()).data.attributes.scene[0];
  expect(area).toMatchObject({ label:'Хранилище', kind:'overlay' });
  expect(area.x).toBeCloseTo(0.18,2);
  expect(area.y).toBeCloseTo(0.21,2);
  expect(area.right).toBeCloseTo(0.5,2);
  expect(area.bottom).toBeCloseTo(0.5,2);
  await button('Переименовать Хранилище').click();
  await page.locator('.ChakScene-nameForm input').fill('Черновик');
  await page.keyboard.press('Escape');
  await expect(button('Переименовать Хранилище')).toBeVisible();
  expect(writes).toEqual(['PATCH']);
  await name(page, 'Склад', 'Переименовать Хранилище');
  await button('Добавить туман').click();
  const picker = page.locator('.ChakScene-picker');
  await expect(picker).toBeVisible();
  const at = await frame(page);
  await page.mouse.click(...at(0.6,0.3));
  await expect(page.locator('.ChakScene-corner')).toBeVisible();
  await page.mouse.click(...at(0.83,0.54));
  await name(page, 'Тайная комната');
  await button('Добавить метку').click();
  // The canvas already exists before Mithril mounts the placement surface.
  await expect(picker).toBeVisible();
  const box = await picker.boundingBox();
  await picker.click({ position: { x: box.width * 0.55, y: box.height * 0.75 } });
  await expect(page.locator('.ChakScene-draft .ChakScene-caption')).toBeVisible();
  await name(page, 'У двери', 'Название метки');
  await page.reload();
  for (const text of ['Склад','Тайная комната','У двери']) await expect(button('Переименовать ' + text)).toBeVisible();
  await button('Добавить слой').click();
  await expect(picker).toBeVisible();
  const point = await frame(page);
  await page.mouse.move(...point(0.9,0.85));
  await page.mouse.down();
  await page.mouse.move(...point(0.7,0.72));
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await expect(page.locator('.ChakScene-picker')).toHaveCount(0);
  const after = await read();
  expect(after.data.attributes.scene[0]).toEqual({ ...area, label:'Склад' });
  expect(after.data.attributes.scene).toHaveLength(3);
  expect(after.included[0].attributes).toMatchObject({x:original.x,y:original.y});
  expect(writes).toEqual(['PATCH','PATCH','PATCH','PATCH']);
});

test('portrait rotation fits the board and preserves source coordinates, player fog and token dragging', async ({page, browser}, info) => {
  await login(page);
  const user = 'turn' + Date.now(), password = 'Disposable-test-9821';
  await api(page, 'POST', 'users', { username:user,password,email:user+'@example.test',isEmailConfirmed:true }, 201, 'users');
  const target = await discussion(page, 'Portrait map');
  const response = await page.request.post('/api/chak-maps', {
    headers: { 'X-CSRF-Token': await page.evaluate(() => app.session.csrfToken) },
    multipart: { title:'Tower', image:await rasterFile(page, 'image/png', 480, 960) },
  });
  expect(response.status()).toBe(201);
  const id = (await response.json()).data.id;
  const path = 'chak-maps/' + id;
  await api(page, 'PATCH', path, {rotation:45}, 400);
  await api(page, 'PATCH', path, {rotation:'90'}, 400);
  await api(page, 'PATCH', path, {snapToGrid:false,gridOffsetX:7,gridOffsetY:13});
  const token = await createWithImage(page, path+'/tokens', {name:'Scout',ownerUsername:user}, 'image/png');
  await api(page, 'POST', 'chak-map-embeds', {postId:Number(target.id),mapId:Number(id)},201,'chak-map-embeds');
  await page.goto('/maps/'+id);
  const canvas=page.locator('.ChakMap-canvas');
  const ratio=()=>canvas.evaluate(e=>e.clientWidth/e.clientHeight);
  await expect.poll(ratio).toBeCloseTo(0.5,2);
  const zoom=page.getByLabel('Масштаб игровой карты');
  await zoom.press('ArrowRight');
  await page.getByRole('button',{name:'Повернуть карту на 90° вправо'}).click();
  await expect.poll(ratio).toBeCloseTo(2,2);
  await expect(zoom).toHaveValue('100');
  await expect(canvas.locator('pattern')).toHaveAttribute('x','947');
  await expect(canvas.locator('pattern')).toHaveAttribute('y','7');
  await page.getByRole('button',{name:'Добавить туман'}).click();
  await draw(page,[0.1,0.2],[0.35,0.6]);
  await name(page, 'Север');
  const saved = (await api(page,'GET',path)).data.attributes;
  expect(saved.rotation).toBe(90);
  const region = saved.scene[0];
  expect(region.x).toBeCloseTo(0.2,2);
  expect(region.y).toBeCloseTo(0.65,2);
  expect(region.right).toBeCloseTo(0.6,2);
  expect(region.bottom).toBeCloseTo(0.9,2);
  await page.reload();
  await expect.poll(ratio).toBeCloseTo(2,2);
  const context=await browser.newContext({baseURL:info.project.use.baseURL});
  try {
    const player=await context.newPage();
    await login(player,user,password);
    await api(player,'PATCH',path,{rotation:180},403);
    await player.goto(target.url);
    const post=savedPost(player,target.id);
    await expect(post.locator('.ChakMap-rotatedBackground')).toBeVisible();
    await expect(post.locator('.ChakScene-caption,.ChakMap-rotation')).toHaveCount(0);
    await expect(post.getByText('Север')).toHaveCount(0);
    const at=await frame(player);
    const piece=post.getByAltText('Scout');
    const bounds=await piece.boundingBox();
    await player.mouse.move(bounds.x+bounds.width/2,bounds.y+bounds.height/2);
    await player.mouse.down();
    await player.mouse.move(...at(0.72,0.37),{steps:5});
    await player.mouse.up();
    const readToken=async()=> (await api(page,'GET',path)).included.find(t=>t.id===token).attributes;
    await expect.poll(async()=> (await readToken()).x).toBeCloseTo(0.37,2);
    expect((await readToken()).y).toBeCloseTo(0.28,2);
    await api(page, 'PATCH', path, { requiresMoveApproval: true });
    const current = await readToken();
    await api(player, 'POST', 'chak-map-embeds/' + target.id + '/tokens/' + token + '/move',
      { x: 0.25, y: 0.125, moveVersion: current.moveVersion }, 202, 'chak-tokens');
    const reviewer = await page.context().newPage();
    await reviewer.goto(target.url);
    const preview = reviewer.getByAltText('Цель хода: Scout');
    await expect(preview).toBeVisible();
    expect(await preview.evaluate(el => [el.style.left, el.style.top])).toEqual(['87.5%', '25%']);
    await reviewer.close();
    await page.getByRole('button',{name:'Повернуть карту на 90° влево'}).click();
    await expect.poll(ratio).toBeCloseTo(0.5,2);
    await expect(post.locator('.ChakMap-rotatedBackground')).toHaveCount(0,{timeout:12000});
    expect((await readToken()).y).toBeCloseTo(0.28,2);
    expect((await api(page,'GET',path)).data.attributes.scene).toEqual(saved.scene);
  } finally {await context.close();}
});

test('marker size and drag persist on a rotated map, clicks rename and players only see the label', async ({page,browser}, info) => {
  await login(page);
  const user='mark'+Date.now(), password='Tag-fixture-only-9821';
  await api(page,'POST','users',{username:user,password,email:user+'@example.test',isEmailConfirmed:true},201,'users');
  const post = await discussion(page,'Marker');
  const id = await createWithImage(page, 'chak-maps', {title:'Marker town'}, 'image/png');
  const path = 'chak-maps/'+id;
  await api(page,'POST','chak-map-embeds',{postId:Number(post.id),mapId:Number(id)},201,'chak-map-embeds');
  const read = async () => (await api(page,'GET',path)).data.attributes;
  const legacy = { kind:'marker',label:'Башня',x:0.25,y:0.25,color:'#5981ad',visible:true };
  const sceneVersion = (await read()).sceneVersion;
  for (const size of [9,33,11.5,'15',null]) {
    await api(page,'PATCH',path,{scene:[{...legacy,size}],sceneVersion},400);
  }
  await api(page,'PATCH',path,{scene:[legacy],rotation:90,sceneVersion});
  await page.goto('/maps/'+id);
  const label=page.getByRole('button',{name:'Переименовать Башня'});
  await expect(label).toHaveCSS('font-size','11px');
  const writes=[];
  page.on('request',request=>{ if (request.url().endsWith('/api/'+path) && request.method()!=='GET') writes.push(request.method()); });
  const button = text => page.getByRole('button',{name:text,exact:true});
  await button('Изменить').click();
  const slider=page.getByRole('slider',{name:'Размер метки'});
  await slider.press('End');
  const draft=page.locator('.ChakScene-draft .ChakScene-caption');
  await expect(draft).toHaveCSS('font-size','32px');
  await button('Отмена').click();
  await expect(label).toHaveCSS('font-size','11px');
  await button('Изменить').click();
  await slider.press('PageUp');
  const size=Number(await slider.inputValue());
  expect(size).toBeGreaterThan(11);
  const drag = async (locator, x, y, cancel=false) => {
    const at = await frame(page);
    const box=await locator.boundingBox();
    await page.mouse.move(box.x+box.width/2,box.y+box.height/2);
    await page.mouse.down();
    await page.mouse.move(...at(x,y),{steps:6});
    if(cancel) await page.keyboard.press('Escape');
    await page.mouse.up();
    await expect(page.locator('.ChakScene-nameForm')).toHaveCount(0);
  };
  await drag(draft,0.60,0.40);
  expect(writes).toHaveLength(0);
  await button('Сохранить слой').click();
  await expect(label).toHaveCSS('font-size',size+'px');
  const [initial]=(await read()).scene;
  expect(initial.x).toBeCloseTo(0.4,2);
  expect(initial.y).toBeCloseTo(0.4,2);
  expect(initial.size).toBe(size);
  await page.getByLabel('Масштаб игровой карты').press('ArrowRight');
  await drag(label,0.28,0.65,true);
  expect((await read()).scene[0]).toEqual(initial);
  await drag(label,0.30,0.75);
  await expect.poll(async()=> (await read()).scene[0].x).toBeCloseTo(0.75,2);
  const [saved]=(await read()).scene;
  expect(saved.y).toBeCloseTo(0.70,2);
  expect(saved.size).toBe(size);
  expect(writes).toHaveLength(2);
  await page.reload();
  await expect(label).toHaveCSS('font-size',size+'px');
  await name(page, 'Дозор','Переименовать Башня');
  const context=await browser.newContext({baseURL:info.project.use.baseURL});
  try {
    const player=await context.newPage();
    await login(player,user,password);
    await player.goto(post.url);
    const marker=savedPost(player,post.id).locator('.ChakScene-item--marker');
    await expect(marker).toHaveText('Дозор');
    await expect(marker).toHaveCSS('font-size',size+'px');
    await expect(marker.locator('button')).toHaveCount(0);
    await api(player,'PATCH',path,{scene:[legacy],sceneVersion:(await read()).sceneVersion},403);
    expect((await read()).scene[0]).toEqual({...saved,label:'Дозор'});
  } finally {await context.close();}
});
