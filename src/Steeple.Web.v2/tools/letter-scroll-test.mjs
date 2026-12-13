// THE GUEST LETTER, READ — what stays put, what scrolls, and how you leave.
//
//   node tools/letter-scroll-test.mjs
//   STEEPLE_SHOTS=/tmp/letterscroll node tools/letter-scroll-test.mjs
//
// Needs the Development API on :5200 (dev sign-in) and Vite on :5173 with its
// proxy pointed at that same API. Every row is minted; no seed count asserted.
//
import {
  agreeCurrent,
  apiIsUp,
  apply,
  call,
  closeBrowsers,
  isEnvironmentNoise,
  launch,
  mintGuest,
  mintVenue,
  signInPage,
  stamp,
} from './fixtures.mjs';

const APP = process.env.STEEPLE_WEB ?? 'http://localhost:5173/?q=low&world=off';
const SHOTS = process.env.STEEPLE_SHOTS ?? null;

let checks = 0;
let failures = 0;
function check(label, ok, detail = '') {
  checks++;
  if (!ok) failures++;
  console.log(`${ok ? '  ok  ' : ' FAIL '} ${label}${detail ? ` — ${detail}` : ''}`);
}
const eq = (label, got, want) =>
  check(label, got === want, `got ${JSON.stringify(got)} want ${JSON.stringify(want)}`);

const problems = [];

// A cold browser profile carries no refresh cookie, so steeple's first question
// of the page — is anybody remembered here? — is answered 401 before anyone has
// signed in. That is the session seam working, not the page failing.
const isColdRefresh = (message) =>
  message.text().includes('401') && (message.location?.().url ?? '').includes('/auth/refresh');

/** The letter as the reader meets it: what is on the sheet, and where it sits. */
const letterState = (page) =>
  page.evaluate(() => {
    const sheet = document.querySelector('.opened');
    const scroll = document.querySelector('.opened .thread__list');
    if (!sheet || !scroll) return null;
    const box = sheet.getBoundingClientRect();
    const seen = (node) => {
      if (!node) return false;
      const r = node.getBoundingClientRect();
      return r.height > 0 && r.top >= box.top - 1 && r.bottom <= box.bottom + 1;
    };
    const last = [...scroll.querySelectorAll('.thread__item')].at(-1) ?? null;
    return {
      sheetScrollTop: sheet.scrollTop,
      sheetOverflows: sheet.scrollHeight > sheet.clientHeight + 1,
      scrollTop: Math.round(scroll.scrollTop),
      scrollable: scroll.scrollHeight - scroll.clientHeight,
      headSeen: seen(sheet.querySelector('.conversation__title')),
      composerSeen: seen(sheet.querySelector('#letter-reply')),
      lastMessageSeen: seen(last),
      lastMessage: last?.querySelector('.thread__body')?.textContent ?? null,
      messages: scroll.querySelectorAll('.thread__item').length,
    };
  });

const shot = async (page, name) => {
  if (!SHOTS) return;
  await page.screenshot({ path: `${SHOTS}/${name}.png` }).catch(() => {});
};

if (!(await apiIsUp())) {
  console.log('The steeple API is not answering; this test needs the Development API.');
  process.exit(2);
}

const venueName = `Longthread Parish ${stamp}`;
const roomName = `Reading Room ${stamp}`;
let page = null;

try {
  // ── the world: a booking with a thread too long for one screen ────────────
  const host = await mintVenue({
    email: `scroll-host-${stamp}@example.org`,
    name: 'Host Hana',
    venueName,
    roomName,
    bookingMode: 'instant',
  });
  await agreeCurrent(host.token);
  const guest = await mintGuest({ email: `scroll-guest-${stamp}@example.org`, name: 'Guest Gia' });
  await agreeCurrent(guest.token);
  const booked = await apply(guest, host);
  eq('the guest booked it there and then', booked.status, 'approved');

  const said = [];
  // The guest's booking and four messages share the five-write window.
  for (let i = 1; i <= 7; i += 1) {
    const who = i % 2 ? host : guest;
    const body = `${i % 2 ? 'From the hall' : 'From the group'} — message ${i} of 7.`;
    const answer = await call('POST', `/applications/${booked.id}/messages`, {
      token: who.token,
      body: { body },
    });
    if (answer.status !== 200) throw new Error(`message ${i} answered ${answer.status}`);
    said.push(body);
  }
  check('seven messages are on the booking', said.length === 7);

  // ── the page ──────────────────────────────────────────────────────────────
  const browser = await launch();
  page = await browser.newPage();
  // Short on purpose: the letter must overflow on a laptop, not only a phone.
  await page.setViewport({ width: 1440, height: 800 });
  page.on('pageerror', (error) => problems.push(`page: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error' && !isEnvironmentNoise(message) && !isColdRefresh(message)) {
      problems.push(`page: ${message.text()} (${message.location?.().url ?? 'no url'})`);
    }
  });
  await page.goto(APP, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__steepleReady === true && window.__steeple?.state?.roll >= 1, {
    timeout: 30000,
  });
  await signInPage(page, guest.email, guest.name);
  await page.evaluate(() => window.__steeple.setView('journal'));
  await page.waitForSelector('.journal', { timeout: 15000 });
  await page.waitForFunction((id) => Boolean(document.querySelector(`.jrow[data-id="${id}"]`)), {
    timeout: 30000,
  }, booked.id);
  await page.click(`.jrow[data-id="${booked.id}"]`);
  await page.waitForFunction(
    (n) => document.querySelectorAll('.opened .thread__item').length >= n,
    { timeout: 30000 },
    said.length
  );

  await shot(page, 'guest-detail');
  await page.click('.opened [data-panel="messages"]');
  const opened = await letterState(page);
  check('the letter has more to say than fits', opened.scrollable > 40, `${opened.scrollable}px over`);
  check(
    'and it opens at the bottom of the thread',
    opened.scrollable - opened.scrollTop <= 2,
    `${opened.scrollTop} of ${opened.scrollable}`
  );
  eq('so the last thing said is on the sheet', opened.lastMessageSeen, true);
  eq('and it is the last thing that was said', opened.lastMessage, said.at(-1));

  eq('the conversation title stays in view', opened.headSeen, true);
  eq('the reply field stays in view', opened.composerSeen, true);
  eq('and the sheet itself does not scroll', opened.sheetOverflows, false);
  eq('nor has it been scrolled', opened.sheetScrollTop, 0);

  // Read from the top: the reader's own place, and it must survive a redraw.
  await page.evaluate(() => {
    document.querySelector('.opened .thread__list').scrollTop = 0;
  });
  const top = await letterState(page);
  eq('scrolled back to the top, the head is still there', top.headSeen, true);
  eq('and the sheet still has not moved', top.sheetScrollTop, 0);
  await page.evaluate(() => window.__steeple.bus.emit('store:change', {}));
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(r)));
  const redrawn = await letterState(page);
  eq('a redraw does not throw the reader back to the bottom', redrawn.scrollTop, 0);
  eq('and the thread is still whole', redrawn.messages, said.length);

  await page.focus('#letter-reply');
  await page.keyboard.type('Is there parking?');
  const incoming = await call('POST', `/applications/${booked.id}/messages`, {
    token: host.token, body: { body: 'The side entrance is open.' },
  });
  eq('the host sent a live update', incoming.status, 200);
  await page.waitForFunction(() => document.querySelectorAll('.opened .thread__item').length === 8);
  eq('a live message preserves the reading position', (await letterState(page)).scrollTop, 0);
  eq('typing survives a live reply', await page.evaluate(() => document.activeElement.value), 'Is there parking?');
  await page.waitForSelector('.opened .conversation__latest', { visible: true });
  await page.click('.opened .conversation__latest');
  eq('the new message shortcut reaches the last reply', (await letterState(page)).lastMessageSeen, true);
  for (const [width, height] of [[812, 375], [390, 844], [320, 568]]) {
    await page.setViewport({ width, height });
    await page.evaluate(() => {
      const list = document.querySelector('.opened .thread__list');
      list.scrollTop = list.scrollHeight;
    });
    const phone = await letterState(page);
    check(`${width}px keeps the latest message and composer visible`, phone.lastMessageSeen && phone.composerSeen);
    check(`${width}px has no clipped controls`, await page.$eval('.opened', n => n.scrollWidth <= n.clientWidth));
    await shot(page, 'messages-' + width);
  }
  await page.evaluate(() => {
    const request = window.fetch;
    window.fetch = (url, options) => {
      if (options?.method === 'POST' && String(url).endsWith('/messages')) {
        window.fetch = request;
        return Promise.resolve(Response.json({}, { status: 503 }));
      }
      return request(url, options);
    };
  });
  await page.click('.opened [data-action="send-reply"]');
  await page.waitForSelector('.opened .conversation__error:not(:empty)', { visible: true });
  eq('a rejected send keeps the draft', await page.$eval('#letter-reply', n => n.value), 'Is there parking?');
  await page.keyboard.press('Escape');
  await page.waitForSelector('.guest__surface--journal.is-open');
  await shot(page, 'inbox-phone');
  eq('Escape restores focus to the booking', await page.evaluate(() => document.activeElement.dataset.id), booked.id);
  await page.goForward();
  await page.waitForSelector('#letter-reply', { visible: true });
  eq('Forward restores the draft', await page.$eval('#letter-reply', n => n.value), 'Is there parking?');
  await page.click('.opened [data-action="send-reply"]');
  await page.waitForFunction(() => !document.querySelector('#letter-reply').value);
  const messages = (await call('GET', `/applications/${booked.id}`, host)).body.messages;
  eq('retry sends the draft exactly once', messages.filter(m => m.body === 'Is there parking?').length, 1);
  await page.setViewport({ width: 1440, height: 800 });
  await page.mouse.click(60, 700);
  await page.waitForFunction(() => window.__steeple.state.view === 'journal', { timeout: 10000 });
  await shot(page, 'inbox-desktop');
  await page.click('.journal__back');
  await page.waitForFunction(() => window.__steeple.state.view === 'village', { timeout: 10000 });
  check('Escape, outside click and Back retrace the steps', true);
} finally {
  await closeBrowsers();
}

for (const problem of problems) check(`no console trouble: ${problem}`, false);
console.log(`\n${checks - failures}/${checks} checks passed`);
process.exit(failures ? 1 : 0);
