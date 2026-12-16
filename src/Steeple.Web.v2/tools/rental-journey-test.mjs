import assert from 'node:assert/strict';
import {
  API, DB, at, call, closeBrowsers, launch, mintGuest, mintVenue, nextWeekday, routes,
  agreeCurrent, signIn, signInPage, stamp,
} from './fixtures.mjs';

const base = process.argv[2] ?? 'http://localhost:5173/';
for (const url of [base, API, DB]) {
  assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname), 'Use a disposable local stack');
}

const errors = [];
const browser = await launch();

async function visit(person, path, width) {
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  page.on('pageerror', error => errors.push(error.message));
  await page.setViewport({ width, height: 844 });
  await page.goto(at(base, path), { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__steepleReady);
  await signInPage(page, person.email, person.name);
  await page.waitForSelector('.account__wrap:not(.is-out)');
  return page;
}

async function press(page, selector) {
  await page.locator(selector).click();
}

async function date(page, selector, value) {
  const result = await page.$eval(selector, (input, iso) => {
    input.value = iso;
    input.dispatchEvent(new Event('change', { bubbles: true }));
    return input.value;
  }, value);
  assert.equal(result, value);
}

async function search(page, host) {
  await press(page, '.dm-seg--where');
  await page.keyboard.type('Vien');
  await page.waitForFunction(() => document.querySelector('#dm-suburbs')?.textContent.includes('Vienna'));
  await press(page, '.dm-typeahead__item');
  assert.equal(await page.$eval('#dm-where', input => input.value), 'Vienna');
  await press(page, '.dm-seg--when');
  await press(page, '.dm-switch__option[data-mode="weekly"]');
  await press(page, '.pill--day[data-day="2"]');
  await press(page, '.pill--band[data-band="Morning"]');
  await press(page, '.dm-pop__foot button');
  await press(page, '.dm-seg--many');
  await page.type('.dm-capacity__input', '18');
  await page.keyboard.press('Escape');
  await press(page, '.arrival__cta');
  const result = `.dm-row[data-venue="${host.venueSlug}"][data-room="${host.roomSlug}"]`;
  await page.waitForSelector(result);
  await page.waitForFunction(selector => {
    const row = document.querySelector(selector);
    if (!row) return false;
    row.scrollIntoView({ block: 'center', behavior: 'instant' });
    const box = row.getBoundingClientRect();
    return row.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
  }, {}, result);
  await page.click(result);
}

async function createGuest(email, name) {
  if (process.env.STEEPLE_TEST_OFFLINE !== '1') return mintGuest({ email, name });
  const { accessToken: token } = await signIn(email, name);
  await agreeCurrent(token);
  return { token, email, name };
}

async function book(mode) {
  const weekly = mode === 'manual';
  const host = await mintVenue({
    email: `host-${mode}-${stamp}@example.org`, name: 'Sam Rivers',
    venueName: `Pine Hall ${mode} ${stamp}`, roomName: 'Garden Room',
    bookingMode: mode, pricePerHour: 15, activities: ['children'],
  });
  assert.equal(host.listingStatus, 200);
  assert.equal(host.bookingMode, mode);
  const guest = await createGuest(`guest-${mode}-${stamp}@example.org`, 'Alex Reed');
  const page = await visit(guest, weekly ? routes.title() : routes.room(host.venueSlug, host.roomSlug), 390);
  if (weekly) await search(page, host);
  await press(page, '.sheet.is-open .pill--primary');
  await page.waitForSelector('#letter-size', { visible: true });
  if (weekly) {
    assert.equal(await page.$eval('#letter-size', node => node.value), '18');
    for (const selector of ['#letter-freq-weekly', '#letter-day-2']) {
      assert.ok(await page.$eval(selector, node => node.checked), selector);
    }
  } else {
    await page.type('#letter-size', '18');
  }
  await date(page, '#letter-date', nextWeekday(2, 14));
  if (weekly) await date(page, '#letter-until', nextWeekday(2, 35));
  await page.select('#letter-start', '10:00');
  await page.select('#letter-end', '11:00');
  await page.select('#letter-activity', 'Children');
  await page.type('#letter-intent', 'A family playgroup with parents and children sharing stories and crafts.');
  await press(page, '.letter__back');
  await page.waitForSelector('.sheet.is-open .pill--primary', { visible: true });
  await page.goForward();
  await page.waitForSelector('#letter-intent', { visible: true });
  await page.goBack();
  await page.waitForSelector('.sheet.is-open .pill--primary', { visible: true });
  await page.goForward();
  await page.waitForSelector('#letter-intent', { visible: true });
  assert.equal(await page.$eval('#letter-intent', node => node.value), 'A family playgroup with parents and children sharing stories and crafts.');
  assert.equal(await page.$eval('#letter-size', node => node.value), '18');
  await page.waitForFunction(() => document.querySelector('.composer__availability').textContent.includes('available right now'));
  assert.equal(await page.$eval('.composer__total strong', node => Number(node.textContent.replace(/[^\d.]/g, ''))), weekly ? 60 : 15);
  if (process.env.STEEPLE_TEST_OFFLINE === '1') {
    assert.match(await page.$eval('.letter__foot', node => node.innerText), /Arrange payment directly with the host/);
  }
  await press(page, '.composer .letter__foot button[type="submit"]');
  await page.waitForSelector('.sent:not([hidden])', { visible: true });
  const { items } = (await call('GET', '/me/applications', guest)).body;
  assert.equal(items.length, 1);
  const [request] = items;
  assert.equal(request.status, weekly ? 'pending' : 'approved');
  if (weekly) {
    const desk = await visit(host, routes.title(), 1366);
    await press(desk, '.arrival__host');
    await press(desk, '.desk .tab[data-tab="letters"]');
    await press(desk, '.desk .card, .desk .row');
    await desk.waitForSelector('.letterpage.is-open .intent__body', { visible: true });
    await desk.setViewport({ width: 390, height: 844 });
    assert.ok(await desk.$eval('.letterpage__cols', node => {
      const decision = node.querySelector('[data-action="approve"]').getBoundingClientRect();
      return node.querySelector('.intent__body').getBoundingClientRect().bottom <= decision.top
        && node.querySelector('.booking-terms').getBoundingClientRect().bottom <= decision.top
        && node.scrollWidth <= node.clientWidth;
    }), 'A phone shows the plan and saved price before asking for approval');
    await press(desk, '.letterpage.is-open [data-action="approve"]');
    await desk.waitForSelector('.letterpage.is-open .attendance__list', { visible: true });
  }
  const approved = (await call('GET', '/applications/' + request.id, guest)).body;
  assert.equal(approved.status, 'approved');
  assert.ok(approved.bookingId);
  const booking = (await call('GET', '/bookings/' + approved.bookingId, guest)).body;
  assert.equal(booking.payment.mode, process.env.STEEPLE_TEST_OFFLINE === '1' ? 'offline' : 'inApp');
  assert.equal(booking.occurrences.length, weekly ? 4 : 1);
  await page.goto(at(base, routes.letter(request.id)), { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.held__date', { visible: true });
  assert.equal(await page.$$eval('.held__date', dates => dates.length), booking.occurrences.length);
  if (!weekly) {
    await page.goto(at(base, routes.room(host.venueSlug, host.roomSlug)), { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.account__wrap:not(.is-out)');
    await press(page, '.sheet.is-open .pill--primary');
    await page.waitForSelector('#letter-intent', { visible: true });
    await page.type('#letter-intent', 'Private draft');
    await page.evaluate(() => window.__steeple.session.signOut());
    await page.waitForFunction(() => document.querySelector('#letter-intent')?.value === '');
    console.log('PASS sign-out clears the unfinished draft');
  }
  console.log('PASS', booking.payment.mode, mode, booking.occurrences.length, 'confirmed sessions visible after reload');
}

try {
  await book('manual');
  await book('instant');
  assert.deepEqual(errors, []);
} catch (error) {
  for (const page of await browser.pages()) {
    console.error(page.url());
    if (new URL(page.url()).pathname === '/browse') {
      console.error(await page.evaluate(() => [...document.querySelectorAll('.dm-row')].map(row => row.dataset.venue)));
    }
  }
  console.error(errors);
  throw error;
} finally {
  await closeBrowsers();
}
