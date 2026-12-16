// Booking decisions and host messages, from real writes to the real v2 inbox.
//
//   node tools/booking-notification-test.mjs
//   STEEPLE_WEB=http://localhost:5173/?q=low&world=off node tools/…   (another origin)
//
// Needs the Development API on :5200 (STEEPLE_API moves it) and Vite on :5173
// with its proxy pointed at that same API. Rows are minted under unique
// accounts; no database reset is needed and no seed count is asserted.
//
// The bug this suite exists for: a guest who is **already on the page** when the
// host acts. Opening the inbox has to re-read the notification feed rather than
// reuse the one fetched at sign-in — so the press on `.letters` here is a real
// press and nothing reloads the page.
//
import {
  MAILBOX,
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
const roomName = `Fellowship Hall ${stamp}`;
const venueName = `Trinity Community Centre ${stamp}`;

let checks = 0;
let failures = 0;
function check(label, ok, detail = '') {
  checks++;
  if (!ok) failures++;
  console.log(`${ok ? '  ok  ' : ' FAIL '} ${label}${detail ? ` — ${detail}` : ''}`);
}

async function press(page, selector) {
  await page.locator(selector).click();
}

if (!(await apiIsUp())) {
  console.log('The steeple API is not answering; this test needs the Development API.');
  process.exit(2);
}

try {
  const host = await mintVenue({
    email: `notification-host-${stamp}@example.org`,
    name: 'Host Hana',
    venueName,
    roomName,
    bookingMode: 'manual',
  });
  await agreeCurrent(host.token);

  const guest = await mintGuest({
    email: `notification-guest-${stamp}@example.org`,
    name: 'Guest Gia',
  });
  await agreeCurrent(guest.token);

  const browser = await launch();
  const hostPage = await browser.newPage();
  await hostPage.goto(APP, { waitUntil: 'domcontentloaded' });
  await hostPage.waitForFunction(() => window.__steepleReady);
  await signInPage(hostPage, host.email, host.name);
  await press(hostPage, '.letters');
  await hostPage.waitForSelector('.journal__empty', { visible: true });
  const application = await apply(guest, host);
  await hostPage.waitForSelector('.jrow[data-kind="applicationReceived"]', { visible: true });
  await hostPage.waitForSelector(`.jrow--hosting[data-id="${application.id}"]`, { visible: true });
  check('the live host inbox counts a request and its update only once',
    await hostPage.$eval('.letters__count', el => el.textContent === '1'));
  await press(hostPage, '.jrow[data-kind="applicationReceived"]');
  await hostPage.waitForSelector('.letterpage.is-open [data-action="approve"]', { visible: true });
  check('the host can act on a new request from the inbox', true);

  const page = await (await browser.createBrowserContext()).newPage();
  await page.setViewport({ width: 1440, height: 900 });
  const pageProblems = [];
  page.on('pageerror', (error) => pageProblems.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error' && !isEnvironmentNoise(message)) pageProblems.push(message.text());
  });
  const home = new URL(APP);
  home.searchParams.delete('world');
  await page.goto(home.href, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__steepleReady && document.querySelector('.arrival.is-open'));
  await signInPage(page, guest.email, guest.name);

  const message = await call('POST', `/applications/${application.id}/messages`, {
    token: host.token,
    body: { body: 'Your dates work well for us.' },
  });
  check('the host sent a standalone message', message.status === 200, `answered ${message.status}`);

  const decision = await call('POST', `/applications/${application.id}/decision`, {
    token: host.token,
    body: { decision: 'approve', message: 'We look forward to welcoming you.' },
  });
  check('the host approved the booking with a note', decision.status === 200, `answered ${decision.status}`);

  const notifications = await call('GET', '/me/notifications?pageSize=24', { token: guest.token });
  const rows = notifications.body?.items ?? [];
  const messageRow = rows.find((row) => row.type === 'applicationMessage');
  const approvalRow = rows.find((row) => row.type === 'applicationApproved');
  check('steeple wrote the message event', messageRow?.payload?.senderName === venueName);
  check('steeple wrote one combined approval-and-note event', approvalRow?.payload?.messageAdded === true);

  await page.waitForFunction(() => document.querySelector('.arrival.is-open .letters__count')?.textContent === '2');
  check('the home page badge shows both updates without opening search or reloading', true);
  await page.click('.letters');
  const messageCopy = `${venueName} sent you a message about ${roomName}.`;

  const approvalSelector = `.jrow[data-update="${approvalRow.id}"]`;
  await page.waitForSelector(approvalSelector, { visible: true });
  const approval = await page.$eval(approvalSelector, node => node.textContent);
  check('the booking names the space and venue', approval.includes(roomName) && approval.includes(venueName), approval);
  check('the combined message calls out the host note', approval.includes('Host message'), approval);
  check('one unread booking replaces the duplicate approval row', await page.$eval(approvalSelector, n => n.dataset.unread === 'yes') &&
    !await page.$(`.jmsg[data-id="${approvalRow.id}"]`));

  await page.waitForFunction(
    (id) => Boolean(document.querySelector(`.jmsg[data-id="${id}"]`)),
    { timeout: 30000 },
    messageRow.id
  );
  const standalone = await page.evaluate(
    (id) => document.querySelector(`.jmsg[data-id="${id}"] .jmsg__line span:last-child`)?.textContent ?? '',
    messageRow.id
  );
  check('and the standalone message is a row of its own', standalone === messageCopy, standalone);

  await press(page, approvalSelector);
  await page.waitForFunction(
    (id) => window.__steeple.state.view === 'letter' && window.__steeple.state.applicationId === id,
    { timeout: 30000 },
    application.id
  );
  await page.waitForSelector('.opened .thread__item', { visible: true });
  await press(page, '.opened [data-panel="details"]');
  check('following the message lands on the booking conversation', true);
  const cancel = '[data-action="cancel-booking"]';
  await page.waitForSelector(cancel, { visible: true });
  await press(page, cancel);
  await press(page, '[data-action="keep-booking"]');
  const bookingId = (await call('GET', `/applications/${application.id}`, guest)).body.bookingId;
  const status = async () => (await call('GET', `/bookings/${bookingId}`, guest)).body.status;
  check('backing out leaves the booking confirmed', await status() === 'confirmed');
  await press(page, cancel);
  await hostPage.reload({ waitUntil: 'domcontentloaded' });
  await hostPage.waitForSelector('.letterpage.is-open [data-action="rescind"]', { visible: true, timeout: 10000 });
  await press(hostPage, '.letterpage.is-open [data-action="rescind"]');
  await hostPage.waitForSelector('[data-action="rescind-confirm"]', { visible: true });
  await press(page, '[data-action="confirm-cancel"]');
  await page.waitForFunction(() => document.querySelector('.opened__status')?.textContent.includes('Cancelled'));
  check('the guest sees cancellation and no upcoming dates', await status() === 'cancelled' && !await page.$('.held__tally'));
  await hostPage.bringToFront();
  const cancelled = '.letterpage.is-open .outcome--cancelled';
  await hostPage.waitForSelector(cancelled, { visible: true, timeout: 8000 });
  check('the open host view updates after guest cancellation without navigating',
    !await hostPage.$('.letterpage.is-open :is([data-action="rescind"], [data-action="rescind-confirm"])'));
  await hostPage.goBack();
  await hostPage.waitForSelector('.jmsg[data-kind="bookingCancelled"]', { visible: true });
  await press(hostPage, '.jmsg[data-kind="bookingCancelled"]');
  await hostPage.waitForSelector('.letterpage.is-open .outcome--cancelled', { visible: true });
  check('the cancellation opens the cancelled booking for the host', true);
  if (process.env.STEEPLE_TEST_MAILBOX === '1') {
    let inbox = [];
    for (let attempt = 0; attempt < 40; attempt++) {
      inbox = await (await fetch(MAILBOX)).json();
      if (inbox.some(item => item.to === host.email && item.subject.includes('cancelled'))) break;
      await new Promise(resolve => setTimeout(resolve, 250));
    }
    const mail = inbox.find(item => item.to === host.email && item.subject.includes('cancelled'));
    const link = mail?.textBody.match(/https?:\/\/[^\s]+\?goto=[^\s]+/)?.[0];
    check('the development mailbox contains the cancellation link for the host',
      link && new URL(link).searchParams.get('goto') === `/bookings/${bookingId}`);
    if (link && new URL(link).origin === new URL(APP).origin) {
      await hostPage.goto(link, { waitUntil: 'domcontentloaded' });
      await hostPage.waitForSelector('.letterpage.is-open .outcome--cancelled', { visible: true });
      check('opening the email link returns the host to the cancelled booking',
        await hostPage.evaluate(id => window.__steeple.state.applicationId === id, application.id));
    }
    check('request, message and approval emails reach their intended local recipients',
      inbox.some(item => item.to === host.email && item.subject.includes('New request')) &&
      inbox.filter(item => item.to === guest.email && item.textBody.includes(application.id)).length >= 2);
  }
  await hostPage.goto(new URL('desk', APP).href, { waitUntil: 'domcontentloaded' });
  await press(hostPage, '.desk [data-tab="spaces"]');
  hostPage.once('dialog', dialog => dialog.accept());
  await press(hostPage, `.space [data-room="${host.roomSlug}"][data-action="unlist"]`);
  await hostPage.waitForFunction(() => document.querySelector('.space .tag')?.textContent === 'Unlisted');
  check('after cancellation the host can unlist and the guest link no longer resolves',
    host.listingStatus === 200 && (await call('GET', `/listings/by-slug/${host.venueSlug}/${host.roomSlug}`)).status === 404);
  check('the browser stayed free of app errors', pageProblems.length === 0, pageProblems.join(' | '));
} finally {
  await closeBrowsers();
}

console.log(`\n${checks - failures}/${checks} checks passed`);
process.exit(failures ? 1 : 0);
