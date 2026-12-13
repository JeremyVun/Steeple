import assert from 'node:assert/strict';
import puppeteer from 'puppeteer';
import { createServer } from 'vite';

const server = process.env.STEEPLE_WEB ? null : await createServer({
  plugins: [{
    name: 'discard-test-beacons',
    configureServer(vite) {
      vite.middlewares.use('/api/v1/events', (_request, response) => response.writeHead(204).end());
    },
  }],
  envDir: false, server: { host: '127.0.0.1', port: 0 }, logLevel: 'error',
});
await server?.listen();
const origin = process.env.STEEPLE_WEB || server.resolvedUrls.local[0];
const browser = await puppeteer.launch({ headless: true, pipe: true });

async function search(width, height, suggestions) {
  const page = await browser.newPage();
  const touch = width < 600;
  const errors = [];
  const press = async selector => {
    await page.waitForSelector(selector, { visible: true });
    await (touch ? page.tap(selector) : page.click(selector));
  };
  const value = selector => page.$eval(selector, input => input.value);
  const done = async () => {
    if (await page.$eval('.dm-pop__foot', node => node.clientHeight > 0)) await press('.dm-pop__foot button');
  };
  page.setDefaultTimeout(10000);
  page.on('pageerror', error => errors.push(error.message));
  await page.setViewport({ width, height, isMobile: touch, hasTouch: touch });
  if (server) {
    await page.setRequestInterception(true);
    page.on('request', request => {
      const path = new URL(request.url()).pathname;
      if (!path.startsWith('/api/v1/')) return request.continue();
      const fixtures = {
        '/api/v1/suburbs': suggestions ? ['Leesburg', 'Vienna'] : [],
        '/api/v1/flags': {},
        '/api/v1/geofence': {
          areaName: 'Washington metropolitan area',
          center: { latitude: 38.9, longitude: -77.1 },
          beachhead: { south: 38, north: 40, west: -78, east: -76 },
        },
      };
      const body = fixtures[path] ?? { items: [], totalCount: 0, page: 1, pageSize: 100, isZeroResult: true };
      return request.respond({ status: path.endsWith('/auth/refresh') ? 401 : 200,
        contentType: 'application/json', body: JSON.stringify(body) });
    });
  }
  await page.goto(origin, { waitUntil: 'domcontentloaded' });
  await press('.arrival .dm-seg--where');
  assert.equal(await page.$('.dm-typeahead__item'), null);
  await page.keyboard.type(suggestions ? 'Lee' : 'Leesburg');
  if (suggestions) {
    await press('.dm-typeahead__item');
    assert.equal(await value('#dm-where'), 'Leesburg');
  }
  await press('.dm-seg--when');
  assert.equal(await value('#dm-where'), 'Leesburg');
  await page.waitForSelector('.dm-calendar__day', { visible: true });
  assert.ok(await page.$('[aria-label="Previous month"]:disabled'));
  assert.ok(await page.$eval('.dm-pop', n => n.scrollHeight <= n.clientHeight + 1), 'calendar clipped at ' + width);
  await press('[aria-label="Next month"]');
  const day = '.dm-calendar__day[data-outside="false"][data-date$="-15"]';
  const date = await page.$eval(day, n => n.dataset.date);
  await press(day);
  await press('.pill--band[data-band="Morning"]');
  await done();
  await press('.dm-seg--many');
  await press('.dm-step:last-child');
  assert.equal(await value('.dm-capacity__input'), '1');
  await press('.dm-step:first-child');
  assert.equal(await value('.dm-capacity__input'), '');
  await press('.dm-step:last-child');
  const answered = page.waitForResponse(response => {
    const url = new URL(response.url());
    return url.pathname.endsWith('/listings/search') && url.searchParams.get('minCapacity') === '18';
  });
  await press('.dm-capacity__input');
  await page.keyboard.type('18');
  await done();
  await press('.arrival__cta');
  const response = await answered;
  assert.equal(response.status(), 200);
  const query = new URL(response.url()).searchParams;
  assert.equal(query.get('suburb'), 'Leesburg');
  assert.equal(query.get('date'), date);
  assert.equal(query.get('timeOfDay'), 'morning');
  await page.waitForFunction(() => location.pathname === '/browse' && document.querySelector('.browse #dm-where'));
  assert.equal(await value('#dm-where'), 'Leesburg');
  if (server) await page.waitForFunction(() => document.body.innerText.includes('No spaces match this search'));
  assert.equal(await page.$eval('.dm-seg--many .dm-seg__value', n => n.textContent), '18 people');
  await page.goBack();
  await page.waitForSelector('.arrival #dm-where', { visible: true });
  assert.equal(await value('#dm-where'), 'Leesburg');
  await press('.dm-seg--when');
  assert.ok(await page.$(day + '[aria-pressed="true"]'));
  if (!touch) {
    await page.focus(day);
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Enter');
    assert.ok(await page.$('.dm-calendar__day[data-date$="-16"][aria-pressed="true"]'));
  }
  await press('.dm-switch__option[data-mode="weekly"]');
  await press('.pill--day[data-day="2"]');
  await press('.dm-when .dm-group__clear');
  await done();
  await press('.dm-clear-place');
  assert.equal(await value('#dm-where'), '');
  await press('.dm-seg--filters');
  await press('[data-group="amenities"] summary');
  const piano = '.dm-filters input[value="Piano"]';
  await press('.dm-filters label:has(input[value="Piano"])');
  assert.ok(await page.$(piano + ':checked'));
  if (!touch) {
    await page.focus(piano);
    await page.keyboard.press('Space');
    assert.ok(await page.$(piano + ':not(:checked)'));
    await page.keyboard.press('Space');
  }
  assert.equal(await page.$eval('.dm-seg__badge', n => n.textContent), '1');
  await press('.dm-pop--filters .dm-group__clear');
  assert.ok(await page.$(piano + ':not(:checked)'));
  await press('.dm-pop__foot .pill--primary');
  assert.ok(await page.$('.dm-seg__badge[hidden]'));
  assert.deepEqual(errors, []);
  console.log(width, suggestions ? 'selected' : 'typed', response.status(), query.toString());
  await page.close();
}

try {
  for (const [width, height] of [[1366, 768], [390, 844], [320, 568], [1440, 900]]) {
    if (!server && (width === 320 || width === 1440)) continue;
    await search(width, height, Boolean(server && (width === 390 || width === 1440)));
  }
} finally {
  await browser.close();
  await server?.close();
}
