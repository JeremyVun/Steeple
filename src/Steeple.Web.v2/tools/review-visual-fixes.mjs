// node tools/review-visual-fixes.mjs [--setup]
// Real pointer/keyboard checks with intercepted API fixtures. Owns Vite on :5487
// with environment-file loading disabled and a unique Chromium profile; both close
// before exit. Captures and measurements are written to a unique /private/tmp folder.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createServer as createVite } from 'vite';
import puppeteer from 'puppeteer';
import { AxePuppeteer } from '@axe-core/puppeteer';
import { addDays, nextWeekday, todayIso, materializeDates } from '../src/data/store/schedule.js';
import { writeRoomPhoto } from './host-photo.mjs';
import { DOCUMENTS } from '../src/data/agreements.js';
const output = await fs.mkdtemp('/private/tmp/steeple-review-visual-fixes-web-');
process.env.VITE_WORLD = 'off';
process.env.VITE_DEBUG = 'on';
const vite = await createVite({ envDir: false,
  plugins: [{ name: 'discard-test-beacons', configureServer(server) {
    server.middlewares.use('/api/v1/events', (_request, response) => response.writeHead(204).end());
  } }],
  server: { host: '127.0.0.1', port: 5487, strictPort: true } });
await vite.listen();
const port = 5487;
const origin = `http://127.0.0.1:${port}`;
let browser;
const dates = { first: nextWeekday(addDays(todayIso(), 7), 2) };
dates.last = addDays(dates.first, 70);
const rules = 'Adult supervision required for under-18 groups. Leave the room as you found it.';
const plans = 'Little Sparrows is a parent-run playgroup for children under four. We would love a regular Tuesday and Thursday morning: songs, free play and a shared snack, with every child accompanied by a parent or carer. We bring our own mats and toys and leave the room as we found it.';
const dayTokens = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const roomId = '11111111-1111-1111-1111-111111111111';
const user = { id: '22222222-2222-2222-2222-222222222222', displayName: 'Composer Reader', email: 'composer@example.test', createdAtUtc: '2026-01-01T00:00:00Z' };
const room = { roomId, roomSlug: 'youth-activity-room', roomName: 'Youth Activity Room', description: 'A carpeted multipurpose room ideal for children’s programs, tutoring, and small group activities.', capacity: 30, pricePerHour: 15, currency: 'USD', houseRules: rules, activities: ['children', 'education'], amenities: ['kitchen', 'parking'], accessibility: ['liftAccess'], photos: [], rating: null, venue: { venueId: '33333333-3333-3333-3333-333333333333', name: 'Grace Community', slug: 'audit-community-vienna', suburb: 'Vienna', postcode: '22180', latitude: 38.9, longitude: -77.2, addressLine: '123 Community Lane', venueType: 'church' }, openHours: dayTokens.map((dayOfWeek) => ({ dayOfWeek, windows: [{ startTime: '08:00', endTime: '22:00' }] })) };
const venueManaged={id:room.venue.venueId,slug:room.venue.slug,name:room.venue.name,bookingMode:'manual',addressLine:room.venue.addressLine,suburb:'Vienna',postcode:'22180',latitude:38.9,longitude:-77.2,isIdentityVerified:true,rooms:[{id:roomId,slug:room.roomSlug,name:room.roomName,capacity:30,pricePerHour:15,status:'published'}]};
const hostApplication={quote:{pricePerHour:15,currency:'USD',houseRules:rules},id:'44444444-4444-4444-4444-444444444444',roomId,roomSlug:room.roomSlug,roomName:room.roomName,venueName:room.venue.name,venueSlug:room.venue.slug,organizer:{id:'99999999-9999-9999-9999-999999999999',displayName:'Maria Alvarez'},organizationName:'Little Sparrows Playgroup',activityType:'children',groupSize:24,intentText:plans,status:'pending',createdAtUtc:'2026-10-01T00:00:00Z',schedule:{frequency:'recurringWeekly',startDate:dates.first,endDate:dates.last,daysOfWeek:['tuesday','thursday'],startTime:'09:30',endTime:'11:30'},messages:[],hasPaymentMethod:false};
let state = { signedIn: false, mode: 'manual', payments: false, availability: 'ready', submit: 'error', long: false, emptyRules: false, checks: [], posts: [] };
let lastApplication = null;
let newVenue = null;
let newRoom = null;
let writes = [];
const recorded = [];
const pageErrors = [];
const checks = [];
function check(name, condition) { assert.ok(condition, name); checks.push(name); console.log(`PASS ${name}`); }
function scheduleDates(wire) { return materializeDates({ ...wire, frequency: wire.frequency === 'recurringWeekly' ? 'weekly' : 'oneOff', daysOfWeekMask: (wire.daysOfWeek ?? []).reduce((mask, token) => mask | (1 << dayTokens.indexOf(token)), 0) }); }
async function intercept(request) {
  const url = new URL(request.url());
  if (url.origin !== origin) return request.abort();
  if (url.pathname === '/fixture-room.png') return request.respond({status:200,contentType:'image/png',body:await fs.readFile(path.join(output,'room.png'))});
  if (!url.pathname.startsWith('/api/')) return request.continue();
  const pathname = url.pathname.replace('/api/v1', '');
  const answer = (body, status = 200) => request.respond({ status, contentType: 'application/json', body: JSON.stringify(body) });
  if (state.newHost && pathname.startsWith('/manage/')) {
    const body = request.method() === 'GET' || pathname.endsWith('/photos') ? {} : JSON.parse(request.postData() || '{}');
    if (request.method() !== 'GET') writes.push({ pathname, body });
    if (pathname === '/manage/venues' && request.method() === 'GET') return answer(newVenue ? [{...newVenue, rooms: newRoom ? [newRoom] : []}] : []);
    if (pathname === '/manage/venues' && request.method() === 'POST') {
      newVenue = {...venueManaged, ...body, rooms: [], bookingMode: 'instant'};
      return answer(newVenue, 201);
    }
    if (pathname.endsWith('/rooms') && request.method() === 'POST') {
      newRoom = {id: roomId, slug: room.roomSlug, venueId: room.venue.venueId, ...body, status: 'draft', photos: []};
      return answer(newRoom, 201);
    }
    if (pathname.endsWith('/photos')) return answer({id:'photo',cardUrl: '/fixture-room.png', heroUrl: '/fixture-room.png'},201);
    if (pathname.endsWith('/availability')) return answer({roomId, timezone:'America/New_York', days:room.openHours, blackouts:[]});
    if (pathname === `/manage/rooms/${roomId}`) {
      if (body.status && state.failMode) return answer({detail:'Mode must save before publish.'},409);
      newRoom = {...newRoom, ...body};
      return answer(newRoom);
    }
    if (pathname === `/manage/venues/${room.venue.venueId}`) {
      if (body.bookingMode && state.failMode) return answer({code:'temporarily_unavailable',detail:'Booking preferences could not be saved. Try again.'},503);
      newVenue = {...newVenue,...body}; return answer({...newVenue, rooms: newRoom ? [newRoom] : []});
    }
  }
  if (pathname === `/manage/rooms/${roomId}` && request.method() === 'PATCH') {
    const body = JSON.parse(request.postData());
    writes.push({ pathname, body });
    if (state.booked) return answer({ code: 'has_active_bookings', detail: 'This room has upcoming confirmed bookings.' }, 409);
    Object.assign(venueManaged.rooms[0], body, { publishRequestedAtUtc: null });
    return answer({ ...venueManaged.rooms[0], photos: [], amenities: [], activities: [], accessibility: [] });
  }
  if (pathname === `/manage/venues/${venueManaged.id}` && request.method() === 'PATCH') {
    if (state.failMode) return answer({code:'temporarily_unavailable',detail:'Try again shortly.'},503);
    venueManaged.bookingMode = JSON.parse(request.postData()).bookingMode;
    return answer(venueManaged);
  }
  if (pathname === '/flags') return answer({ 'payments.enabled': state.payments, 'listing.availability': true });
  if (pathname === '/auth/refresh') return state.signedIn ? answer({ accessToken: 'composer-fixture', user }) : answer({}, 401);
  if (pathname === '/auth/sessions' && request.method() === 'POST') { state.signedIn = true; return answer({ accessToken: 'composer-fixture', user }); }
  if (pathname === '/me') return answer({ ...user, agreements: DOCUMENTS.map(({ docType, version }) => ({ docType, version, acceptedAtUtc: '2026-10-01T00:00:00Z' })) });
  if (pathname.startsWith('/listings/by-slug/')) return answer({ ...room, bookingMode: state.mode, houseRules: state.emptyRules ? '' : state.long ? rules.repeat(18) : rules, roomName: state.long ? 'Youth Activity Room for Community Classes, Rehearsals and After-school Groups' : room.roomName });
  if (pathname === `/listings/${roomId}/availability/check`) {
    const body = JSON.parse(request.postData()); state.checks.push(body.schedule);
    const occurrences = scheduleDates(body.schedule);
    if (state.availability === 'unsupported') return answer({}, 404);
    if (state.availability === 'failed') return answer({}, 503);
    if (state.availability === 'delayed') { await new Promise((resolve) => setTimeout(resolve, 900)); return answer({ available: false, totalOccurrences: occurrences.length, conflicts: [{ date: occurrences[0], reason: 'blackout' }] }); }
    return answer({ available: state.availability !== 'conflict', totalOccurrences: occurrences.length, conflicts: state.availability === 'conflict' ? [{ date: occurrences[0], reason: 'blackout' }, ...(occurrences.length > 1 ? [{ date: occurrences.at(-1), reason: 'booked' }] : [])] : [] });
  }
  if (pathname === `/listings/${roomId}/availability`) {
    if (state.availability === 'unsupported') return answer({}, 404);
    if (state.feedUnavailable) return answer({}, 503);
    const from = url.searchParams.get('from'), to = url.searchParams.get('to');
    const days = [];
    for (let date = from; date <= to; date = addDays(date, 1)) days.push({ date, isBlackout: false, freeWindows: [{ startTime: '08:00', endTime: '22:00' }] });
    return answer({ roomId, timezone: 'America/New_York', from, to, days });
  }
  if (pathname === `/listings/${roomId}/applications`) {
    const body = JSON.parse(request.postData()); state.posts.push({ body, key: request.headers()['idempotency-key'] });
    if (state.submit === 'error') return answer({ code: 'temporarily_unavailable', detail: 'Try again shortly.' }, 503);
    if (state.submit === 'slot_taken') return answer({ code: 'slot_taken' }, 409);
    if (state.submit === 'card') return answer({ code: 'payment_method_required' }, 402);
    lastApplication = { id: '44444444-4444-4444-4444-444444444444', roomId, roomSlug: room.roomSlug, roomName: room.roomName, venueName: room.venue.name, venueSlug: room.venue.slug, organizer: user, ...body, status: state.submit === 'instant' ? 'approved' : 'pending', createdAtUtc: new Date().toISOString(), messages: [], messageCount: 0, hasPaymentMethod: state.payments };
    return answer(lastApplication, 201);
  }
  if (pathname.endsWith('/counter-offer')) { writes.push({pathname,body:JSON.parse(request.postData())}); return answer(hostApplication); }
  if (pathname.endsWith('/decision') && state.failDecision) return answer({code:'temporarily_unavailable',detail:'Try again shortly.'},503);
  if (pathname.endsWith('/decision')) { writes.push({pathname,body:JSON.parse(request.postData())}); return answer({...hostApplication,status:'approved',decidedAtUtc:new Date().toISOString()}); }
  if (pathname.startsWith('/applications/')) return answer(hostApplication);
  if (pathname === '/me/applications') return answer({items: lastApplication ? [lastApplication] : [],totalCount: lastApplication ? 1 : 0,page:1,pageSize:25});
  if (pathname === '/manage/venues') return answer([venueManaged]); if(pathname.startsWith('/manage/venues/')) return answer(venueManaged); if(pathname === '/manage/applications') return answer({items:[hostApplication],totalCount:1,page:1,pageSize:100}); if(pathname.startsWith('/manage/rooms/')&&pathname.endsWith('/availability')) return answer({roomId,timezone:'America/New_York',days:room.openHours});
  if (pathname === '/me/payments/setup/mock-confirm') { await new Promise(resolve => setTimeout(resolve, 150)); state.submit = 'pending'; return answer({ hasPaymentMethod: true, method: {brand:'visa',last4:'4242'}, mock:true }); }
  if (pathname === '/me/payments/setup') return answer({ clientSecret: 'fixture-secret', publishableKey: 'pk_mock_steeple', mock: true });
  if (pathname === '/me/payments') return answer({ hasPaymentMethod: false, mock: true });
  if (pathname === '/listings/search') return answer({ items: [{...room, venueSlug:room.venue.slug, venueName:room.venue.name, suburb:room.venue.suburb, latitude:room.venue.latitude,longitude:room.venue.longitude}], totalCount: 1, page: 1, pageSize: 100 });
  if (pathname === '/sitemap') return answer([{venueSlug:room.venue.slug,roomSlug:room.roomSlug}]); if (pathname === '/suburbs') return answer(['Vienna']);
  if (pathname === '/geofence') return answer({ areaName: 'Vienna', center: { latitude: 38.9, longitude: -77.2 }, beachhead: { south: 38, north: 40, west: -78, east: -76 } });
  if (pathname === '/notifications/stream') return request.respond({ status: 503, body: '' });
  if (pathname === '/events') return request.respond({ status: 204 });
  return answer({ items: [], totalCount: 0, page: 1, pageSize: 25 });
}
const measurements = [];
async function capture(name) {
  await page.evaluate(() => document.fonts.ready);
  await new Promise(r => setTimeout(r, 350));
  const data = await page.evaluate(() => ({
    text: document.body.innerText,
    overflow:document.documentElement.scrollWidth > innerWidth,
    small:[...document.querySelectorAll('button,a,input,select,summary')].filter(n=>n.checkVisibility()&&!n.closest('[inert]')).map(n=>({text:(n.textContent||n.getAttribute('aria-label')||n.placeholder||'').trim().slice(0,70),cls:n.className,rect:(()=>{let r=n.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height}})()})).filter(n=>n.rect.x>=0&&n.rect.y>=0&&n.rect.y<innerHeight&&(n.rect.w<44||n.rect.h<44))
  }));
  measurements.push({name,...data});
  await page.screenshot({path:path.join(output,name+'.png')});
}
let page;
async function dateInput(selector, value) {
  await page.focus(selector);
  await page.keyboard.press('ArrowLeft'); await page.keyboard.press('ArrowLeft'); await page.keyboard.press('ArrowLeft');
  const [year,month,day]=value.split('-');
  await page.keyboard.type(day+month+year); await page.keyboard.press('Tab');
  assert.equal(await page.$eval(selector,n=>n.value),value);
}
async function type(selector, value) { await press(selector); await page.keyboard.down('Meta'); await page.keyboard.press('KeyA', {commands:['selectAll']}); await page.keyboard.up('Meta'); await page.keyboard.type(value); await page.keyboard.press('Tab'); assert.equal(await page.$eval(selector,n=>n.value),value); }
async function press(selector) { const target = await page.waitForSelector(selector,{visible:true}); assert.ok(target, selector); await target.scrollIntoView(); await target.click(); }
async function openRoute(route,width=390,sign=false){
  state.signedIn=sign;
  if(page) await page.close();
  page=await browser.newPage();
  await page.setViewport({width,height:width===1440?900:844,deviceScaleFactor:2});
  await page.emulateMediaFeatures([{name:'prefers-reduced-motion',value:'reduce'}]);
  await page.setRequestInterception(true);
  page.on('request',request=>void intercept(request));
  page.on('pageerror',e=>pageErrors.push(e.message));
  await page.goto(origin+route+'?world=off',{waitUntil:'networkidle0'});
  await page.waitForFunction('window.__steepleReady === true');
  await page.addStyleTag({content:'*,*::before,*::after{animation:none!important;transition:none!important}'});
}
try {
  const listener=execFileSync('lsof',['-tiTCP:'+port,'-sTCP:LISTEN'],{encoding:'utf8'}).trim();
  const cwd=execFileSync('lsof',['-a','-p',listener,'-d','cwd','-Fn'],{encoding:'utf8'});
  assert.ok(cwd.includes(process.cwd()));
  writeRoomPhoto(path.join(output,'room.png'));
  browser=await puppeteer.launch({headless:true,pipe:true,userDataDir:path.join(output,'chrome-profile'),args:['--no-sandbox']});
  for(const width of process.argv.includes('--setup') ? [] : [320,390,1440]) {
    writes = [];
    await openRoute('/browse',width);
    await capture('browse-'+width);
    check('Guest map shows only catalog venues '+width, await page.evaluate(() => {
      const map = document.querySelector('.dm-map');
      const markers = () => map.querySelectorAll('.leaflet-marker-icon').length;
      const before = markers();
      window.__steeple.store.upsertPlacedVenue({ id: 'private', name: 'Private draft', lat: 38.884, lng: -77.28 });
      return map.getAttribute('aria-label') === 'Venue map' && markers() === before && !map.textContent.includes('Private draft');
    }));
    check('Discovery controls meet 44px target '+width, await page.$$eval('.dm-map .leaflet-bar a,.dm-seg__input,.dm-seg__open,.dm-seg--filters,.porch button,.wordmark',nodes=>nodes.filter(n=>n.checkVisibility()).every(n=>{const r=n.getBoundingClientRect();return r.width>=43.9&&r.height>=43.9;})));
    await press('.dm-seg--when .dm-seg__open');
    await press('.dm-switch__option[data-mode=weekly]');
    await press('.pill--day[data-day="2"]');
    await capture('search-weekly-'+width);
    check('Weekly filter controls fit '+width,await page.$eval('.dm-pop',n=>n.scrollWidth<=n.clientWidth+1));
    await page.keyboard.press('Escape');
    await press('.dm-seg--filters');
    await capture('filters-'+width);
    check('Filters within viewport '+width, await page.$eval('.dm-pop:not([hidden])',n=>n.getBoundingClientRect().bottom<=innerHeight));
    await page.keyboard.press('Escape');
    await press('.dm-row');
    await page.waitForSelector('.sheet--room.is-open',{visible:true});
    await capture('room-'+width);
    check('Room facts read as plain lists '+width, await page.$eval('.sheet--room', sheet =>
      sheet.querySelectorAll('.room-facts li').length === 4 && !sheet.querySelector('.room-facts :is(.chip,button)')));
    check('Room controls meet 44px target '+width,await page.$$eval('.sheet--room .sheet__grab,.sheet--room .sheet__up,.sheet--room .sheet__foot button',nodes=>nodes.filter(n=>n.checkVisibility()).every(n=>{const r=n.getBoundingClientRect();return r.width>=43.9&&r.height>=43.9;})));
    await openRoute('/desk',width);
    await capture('host-entry-'+width);
    check('Host-specific sign-in '+width, await page.$eval('.signin__host-guide',n=>n.checkVisibility()));
    await openRoute('/desk',width,true);
    await press('[role=tab][data-tab=spaces]');
    check('Booking modes share the listing labels '+width, await page.$eval('.desk .settings', n =>
      n.querySelector('input[value=manual]').checked && n.textContent.includes('Guests book instantly') &&
      n.textContent.includes('I approve each request') && !n.querySelector('.mode__blurb')));
    check('Venue address has no sign-in badge '+width, !await page.$('.desk__address .verified'));
    check('Space details fit without crowding '+width,await page.$eval('.desk', desk =>
      !desk.querySelector('.desk__count') && desk.scrollWidth <= desk.clientWidth &&
      ['.space__name', '.space__meta', '.desk__actions button', '.tab'].every(selector =>
        [...desk.querySelectorAll(selector)].every(node => {
          const range = document.createRange();
          range.selectNodeContents(node);
          return range.getBoundingClientRect().height < 25;
        }))));
    await capture('host-spaces-'+width);
    const radio = mode => `.desk .settings input[value="${mode}"]`;
    state.failMode = true;
    await press(radio('instant'));
    await page.waitForSelector('.desk .desk__refusal', {visible:true});
    check('Failed preference change restores the saved mode '+width, Boolean(await page.$(radio('manual')+':checked:enabled')));
    state.failMode = false;
    for (const mode of ['instant','manual']) {
      await press(radio(mode));
      await page.waitForSelector(radio(mode)+':checked:enabled');
      check('Dashboard saved '+mode+' and kept the room '+width,venueManaged.bookingMode === mode &&
        Boolean(await page.$('.desk .space__name')) && !await page.$('.desk .desk__refusal'));
    }
    const roomAction = '.space [data-action=unlist]';
    const changeVisibility = async accept => {
      page.once('dialog', dialog => accept ? dialog.accept() : dialog.dismiss());
      await press(roomAction);
    };
    const spaceFits = () => page.$eval('.space', row => row.scrollWidth <= row.clientWidth &&
      [...row.querySelectorAll('button')].every(button => button.getBoundingClientRect().height >= 44));
    check('Listing actions fit '+width, await spaceFits());
    const before = writes.length;
    await changeVisibility(false);
    check('Cancel keeps listing public without a write '+width, writes.length === before && Boolean(await page.$(roomAction)));
    state.booked = true;
    await changeVisibility(true);
    await page.waitForSelector('.desk__refusal', {visible:true});
    check('Upcoming bookings keep room published '+width, await page.$eval('.space .tag', n => n.textContent === 'Published') &&
      await page.$eval('.desk__refusal', n => n.textContent.includes('upcoming confirmed bookings')));
    state.booked = false;
    await changeVisibility(true);
    await page.waitForFunction(() => document.querySelector('.space .tag')?.textContent === 'Unlisted');
    check('Unlist changes only status and focuses Edit listing '+width, JSON.stringify(writes.at(-1).body) === '{"status":"unlisted"}' &&
      Boolean(await page.$('.space [data-action=edit]:focus')) && !await page.$(roomAction));
    const reopenSpaces = async () => {
      await openRoute('/desk',width,true);
      await press('[role=tab][data-tab=spaces]');
    };
    await reopenSpaces();
    check('Unlisted survives reopening '+width, await page.$eval('.space .tag', n => n.textContent === 'Unlisted'));
    Object.assign(venueManaged.rooms[0], { status: 'draft', publishRequestedAtUtc: new Date().toISOString() });
    await reopenSpaces();
    check('Pending review offers withdrawal '+width, await page.$eval(roomAction, n => n.textContent === 'Withdraw') && await spaceFits());
    await changeVisibility(true);
    await page.waitForSelector('.space [data-action=finish]:enabled');
    check('Withdraw restores private draft '+width, writes.at(-1).body.status === 'draft' &&
      await page.$eval('.space .tag', n => n.textContent === 'Draft') && !await page.$(roomAction));
    venueManaged.rooms[0].status = 'published';
    await reopenSpaces();
    await press('[role=tab][data-tab=letters]');
    check('No layout chooser '+width, !await page.$('.desk__variant'));
    await page.waitForSelector('.desk .card',{visible:true}); await press('.desk .card');
    await page.waitForSelector('.letterpage.is-open',{visible:true});
    await capture('host-letter-'+width);
    check('Schedule precedes plans on phone '+width, await page.evaluate(()=>innerWidth>1120||document.querySelector('.letterpage__week').getBoundingClientRect().y<document.querySelector('.intent').getBoundingClientRect().y));
    check('Request shows room and availability once '+width, await page.$eval('.letterpage.is-open', n =>
      n.innerText.split('Youth Activity Room').length === 2 && !n.querySelector('.booking-calendar').open &&
      n.querySelectorAll('.verdict > p').length === 1 && n.querySelector('.verdict').textContent.includes('21')));
    await press('.letterpage .booking-calendar summary');
    await page.waitForSelector('.letterpage .legend', { visible: true });
    const tickRects=await page.$$eval('.letterpage .ribbon__tick',nodes=>nodes.map(n=>({left:n.getBoundingClientRect().left,right:n.getBoundingClientRect().right,text:n.textContent})));
    check('Schedule labels do not overlap '+width,tickRects.every((r,i)=>!i||r.left>=tickRects[i-1].right+4));
    await press('.letterpage .booking-calendar summary');
    await press('.letterpage__actions [data-action=decline]');
    check('Decline has its own note and no approve action '+width, await page.$eval('.letterpage__drawer', n =>
      n.querySelector('#decline-note').checkVisibility() && !document.querySelector('.letterpage__actions button')));
    state.failDecision = true;
    await page.type('#decline-note', 'Test note');
    await press('.letterpage__drawer [data-action=send-decline]');
    await page.waitForSelector('.letterpage__drawer .letterpage__refusal', { visible: true });
    check('Decline failure preserves the note and allows retry '+width,await page.$eval('.letterpage__drawer', n =>
      n.querySelector('#decline-note').value.includes('Test note') && !n.querySelector('[data-action=send-decline]').disabled &&
      n.querySelector('[role=alert]').getBoundingClientRect().bottom <= innerHeight));
    state.failDecision = false;
    await press('.letterpage__drawer [data-action=cancel]');
    check('Cancel returns to Decline '+width, await page.$eval('.letterpage__actions [data-action=decline]', n => n === document.activeElement));
    await press('.letterpage__actions [data-action="counter"]');
    await capture('host-counter-'+width);
    check('Offer takes focus and replaces decisions '+width, await page.$eval('.letterpage__drawer', drawer => {
      const title = drawer.querySelector('h3');
      const r = title.getBoundingClientRect();
      return document.activeElement === title && r.top >= 0 && r.bottom <= innerHeight &&
        title.contains(document.elementFromPoint(r.x+5, r.y+r.height/2)) &&
        !document.querySelector('.letterpage__actions button');
    }));
    check('Seven weekdays stay together '+width, await page.$$eval('.letterpage .day', labels =>
      labels.length === 7 && labels.every(n => n.offsetTop === labels[0].offsetTop &&
        n.offsetHeight >= 44 && n.getBoundingClientRect().right <= innerWidth)));
    await press('.letterpage .day input[value="3"]');
    check('A weekday can be selected '+width, Boolean(await page.$('.letterpage .day input[value="3"]:checked')));
    await page.keyboard.press('Escape');
    check('Escape returns focus to the offer action '+width, await page.$eval('.letterpage__actions [data-action=counter]', n => n === document.activeElement));
    await press('.letterpage__actions [data-action=counter]');
    await press('.letterpage__drawer [data-frequency=oneOff]');
    check('One-off offer shows date and hides weekly fields '+width,await page.evaluate(()=>document.querySelector('#counter-start').checkVisibility()&&!document.querySelector('#counter-end').checkVisibility()&&!document.querySelector('.letterpage .days').checkVisibility()));
    await dateInput('#counter-start',addDays(dates.first,1));
    await capture('host-counter-oneoff-'+width);
    await press('.letterpage__drawer [data-action=send-counter]');
    await page.waitForFunction(()=>!document.querySelector('.letterpage__drawer').classList.contains('is-open'));
    check('One-off offer sends selected date '+width,writes.some(w=>w.pathname.endsWith('/counter-offer')&&w.body.schedule.frequency==='oneOff'&&w.body.schedule.startDate===addDays(dates.first,1)&&!w.body.schedule.endDate&&!w.body.schedule.daysOfWeek));
    await press('.letterpage__actions [data-action=counter]');
    await press('.letterpage__drawer [data-frequency=weekly]');
    check('Weekly offer restores date range and weekdays '+width,await page.evaluate(()=>document.querySelector('#counter-start').checkVisibility()&&document.querySelector('#counter-end').checkVisibility()&&document.querySelector('.letterpage .days').checkVisibility()));
    await press('.letterpage__drawer [data-action=cancel]');
    check('Cancel returns focus to the offer action '+width, await page.$eval('.letterpage__actions [data-action=counter]', n => n === document.activeElement));
    await press('.letterpage__actions [data-action=approve]');
    await page.waitForFunction(()=>document.querySelector('.letterpage__head .eyebrow')?.textContent === 'Booking · Confirmed');
    check('Approval reaches decision API '+width,writes.some(w=>w.body.decision==='approve'));
    await capture('host-approved-'+width);
  }
  for(const [width,height] of process.argv.includes('--setup') ? [] : [[320,568],[568,320],[390,360]]) {
    await openRoute('/browse',width);
    await page.setViewport({width,height,deviceScaleFactor:2});
    await press('.dm-seg--filters');
    await press('[data-group="amenities"] summary');
    await press('[data-group="accessibility"] summary');
    const box=await page.$eval('.dm-filters',n=>n.getBoundingClientRect().toJSON());
    await page.mouse.move(box.right-20,box.bottom-20); await page.mouse.wheel({deltaY:1000});
    await new Promise(r=>setTimeout(r,180));
    check('Filters scroll '+width+'x'+height,await page.$eval('.dm-filters',n=>(n.scrollHeight<=n.clientHeight||n.scrollTop>0)&&n.getBoundingClientRect().bottom<=innerHeight));
    check('Header stays behind the filter sheet '+width+'x'+height, await page.$eval('.dm-filters', list => {
      const box = list.getBoundingClientRect();
      return [...list.querySelectorAll('summary, label')].filter(n => n.checkVisibility()).every(n => {
        const r = n.getBoundingClientRect();
        const y = r.top + r.height / 2;
        return y < box.top || y > box.bottom || n.contains(document.elementFromPoint(r.left + 8, y));
      });
    }));
    await press('.dm-pop input[value="Lift access"]');
    check('Lift access selected '+width+'x'+height,await page.$eval('.dm-pop input[value="Lift access"]',n=>n.checked));
    await press('.dm-group__clear');
    check('Clear filters remains reachable '+width+'x'+height,await page.$eval('.dm-pop input[value="Lift access"]',n=>!n.checked));
    await capture('filters-scrolled-'+width+'x'+height);
  }
  for (const [width,mode] of [[320,'instant'],[390,'manual'],[1440,'instant']]) {
    state.newHost = true; newVenue = null; newRoom = null; writes = [];
    await openRoute('/desk',width,true);
    await page.waitForSelector('#place-name',{visible:true});
    await type('#place-name','Community Hall');
    await type('#place-address','400 Maple Avenue West, Vienna, VA 22180');
    await type('#place-description','A venue for community classes and meetings.');
    await press('.listing [data-action="advance"]');
    await page.waitForSelector('#room-name',{visible:true});
    await type('#room-name','Meeting room');
    await type('#room-description','A bright room for small community groups.');
    await type('#room-capacity','30');
    await type('#room-price','15');
    await press('.chosen label:has(input[value="Kitchen"])');
    await press('.chosen label:has(input[value="Hearing loop"])');
    await press('.welcome input[value="some"]');
    await press('.welcome label:has(input[value="Sports"])');
    await press('.welcome input[value="all"]');
    check('Only show restrictions on request '+width, !await page.$('.welcome .checklist'));
    await press('.welcome input[value="some"]');
    check('Activity exceptions survive changing mode '+width, await page.$eval('.welcome input[value="Sports"]', n => !n.checked));
    check('Amenities and access are independent '+width, (await page.$$('.chosen .checklist input:checked')).length === 8);
    check('Full checkbox labels fit and are tappable '+width, await page.$$eval('.chosen .checklist label', labels =>
      labels.every(label => label.offsetHeight >= 44 && label.scrollWidth <= label.clientWidth + 1)));
    await capture('host-choices-'+width);
    await (await page.$('#room-photo')).uploadFile(path.join(output,'room.png'));
    await page.waitForSelector('.shotpick__thumb');
    await press('.listing [data-action="advance"]');
    await page.waitForSelector('.paint__quick',{visible:true});
    await press('.paint__quick button');
    const monday = '.paint__day-editor[data-day="1"]';
    await page.select(monday+' select','7');
    await press(monday+' .paint__day-title button');
    check('Split hours with native controls '+width, await page.$eval(monday, n =>
      n.querySelectorAll('select').length === 4 && n.querySelector('select').value === '7' &&
      n.scrollWidth <= n.clientWidth + 1 && !document.querySelector('.paint__grid')));
    await press(monday+' .paint__interval:last-child button');
    await capture('hours-'+width);
    await page.waitForSelector('.listing__booking',{visible:true});
    check('Instant booking preselected '+width,await page.$eval('[name="listing-booking-mode"][value="instant"]',n=>n.checked));
    if(mode==='manual') await press('[name="listing-booking-mode"][value="manual"]');
    await capture('booking-modes-'+width);
    await press('.listing [data-action="advance"]');
    await page.waitForSelector('.listing__booking-summary',{visible:true});
    check('Choice and summary agree '+width,await page.$eval('.listing__booking-summary',(n,mode)=>n.textContent===(mode==='manual'?'Manual approval':'Instant booking'),mode));
    await capture('booking-choice-'+width);
    check('Publish button and full label fit '+width,await page.$eval('.listing [data-action=advance]',n=>{const r=n.getBoundingClientRect(),s=n.closest('.listing').getBoundingClientRect();return r.left>=s.left&&r.right<=s.right&&n.scrollWidth<=n.clientWidth+1;}));
    state.failMode = mode==='manual';
    await press('.listing [data-action="advance"]');
    if(state.failMode) {
      await page.waitForFunction(()=>document.querySelector('.listing').innerText.includes('could not be reached'));
      check('Mode failure prevents publication', !writes.some(w=>w.body.status==='published'));
      state.failMode = false;
      await press('.listing [data-action="advance"]');
    }
    await page.waitForFunction(()=>document.querySelector('.listing').innerText.includes('is published'));
    check('Chosen mode saved before publish '+width,writes.findIndex(w=>w.body.bookingMode===mode)<writes.findIndex(w=>w.body.status==='published'));
    check('Chosen mode saved '+width,newVenue.bookingMode===mode);
    await capture('booking-published-'+width);
    state.newHost=false;
  }

  check('No browser runtime errors',pageErrors.length===0);
}finally{
  await fs.writeFile(path.join(output,'measurements.json'),JSON.stringify(measurements,null,2));
  await fs.writeFile(path.join(output,'errors.json'),JSON.stringify(pageErrors,null,2));
  await fs.writeFile(path.join(output,'checks.json'),JSON.stringify(checks,null,2));
  await browser?.close();
  await vite.close();
  console.log('Cleaned own Chrome and Vite; '+output);
}

process.exit(0);
