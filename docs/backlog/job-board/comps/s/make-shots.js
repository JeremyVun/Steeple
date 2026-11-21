/* Writes the instrument's batch files for the round 3 synthesis.
   node s/make-shots.js  ->  s/shots-address-<frame>.json, s/shots-press-<frame>-<n>.json

   address: every scenario opened by its address, index.html?s=<name>.
   press:   the journeys the brief names, reached from the first screen by real
            clicks, taps and the browser's Back button. A journey scenario's
            shot is s-<name>; the same state by address is s-<name>-address. */
const fs = require('fs');
const path = require('path');

const FILE = 's/index.html';
const FRAMES = ['desktop', 'phone', 'narrow'];
const ROWS = '#js-listwrap .js-row';

const DEEP = 'walnut-hills-office-manager';
const FIXTURE = 'christ-the-king-childrens-ministry-director';
const WHERE_ROLE = 'restoration-youth-ministries-associate-director-or-coordinator';
const BACK_ROLE = 'oakland-associate-pastor-worship-connections';
const WEST_ROLE = 'first-baptist-staunton-family-pastor';
const APPLY_ROLE = 'oakland-associate-pastor-worship-connections';

/* Scenarios whose named shot is taken by presses; their address gets -address. */
const JOURNEYS = ['selected-list', 'selected-map', 'focus-area', 'focus-town', 'focus-clear', 'back',
  'filters-interim-pastor', 'apply-signin', 'apply-form', 'apply-sent', 'post-import', 'post-publish', 'post-published',
  'post-unknown'];

const ADDRESSES = [
  ['browse-list', { count: ROWS }], ['browse-map', {}], ['selected-list', { count: ROWS }], ['selected-map', {}],
  ['filtered', { count: ROWS }], ['filters-open', {}], ['filters-interim-pastor', { count: ROWS }],
  ['role', {}], ['role-long-employer', {}], ['role-nopay', {}], ['no-results', {}], ['no-fixed-place', {}],
  ['focus-area', { count: ROWS }], ['focus-town', {}], ['focus-clear', {}], ['role-where', {}], ['back', {}],
  ['apply-signin', {}], ['apply-form', {}], ['apply-sent', {}], ['role-applied', {}], ['applied-list', {}],
  ['post-start', {}], ['post-import', {}], ['post-publish', {}], ['post-published', {}], ['post-unknown', {}],
  ['inbox', {}], ['deep-scroll', { count: ROWS }], ['where', {}], ['send', {}],
];

function addressShots(frame) {
  const desktop = frame === 'desktop';
  const out = ADDRESSES.map(([name, extra]) => Object.assign({
    file: FILE, frame, query: `s=${name}`,
    name: `s-${name}${JOURNEYS.indexOf(name) === -1 && !(name === 'role-where' && !desktop) ? '' : '-address'}`,
  }, extra));
  const add = (name, query, extra) => out.push(Object.assign({ file: FILE, frame, name: `s-${name}`, query }, extra || {}));

  add('role-url', 'role=live-oaks-director-of-engagement');
  add('role-remote', 'role=alpha-usa-confirmation-and-spanish-coordinator');
  add('role-faith', 'role=st-joseph-herndon-director-of-youth-ministry');
  add('role-scrolled', 's=role', { do: desktop ? 'scroll:#js-sheet=620 | wait:200' : 'scroll:window=720 | wait:200' });
  add('post-import-end', 's=post-import', { do: desktop ? 'scroll:#js-sheet=end | wait:200' : 'scroll:window=end | wait:200' });
  if (!desktop) {
    add('filters-open-end', 's=filters-open', { do: 'scroll:#js-filters=end | wait:200' });
    add('browse-list-full', 's=browse-list', { full: true });
    add('role-full', 'role=st-joseph-herndon-director-of-youth-ministry', { full: true });
    add('post-import-full', 's=post-import', { full: true });
  }
  return out;
}

function pressShots(frame) {
  const desktop = frame === 'desktop';
  const press = desktop ? 'click' : 'tap';
  const out = [];
  const add = (name, steps, extra) => out.push(Object.assign({
    file: FILE, frame, query: 's=browse-list', name: `s-${name}`, do: steps.join(' | '),
  }, extra || {}));

  /* On a phone the page is scrolled to each control first, as a thumb would. */
  const go = (sel) => (desktop ? [`click:${sel}`]
    : [`eval:document.querySelector('${sel}').scrollIntoView({block:'center'})`, 'wait:80', `tap:${sel}`]);
  const row = (id) => `${ROWS}[data-role="${id}"]`;
  const reach = (id) => `eval:document.querySelector('${row(id)}').scrollIntoView({block:'center'})`;
  const open = (id) => [reach(id), 'wait:80', `${press}:${row(id)}`, desktop ? 'waitfor:#js-sheet .js-role' : 'waitfor:#js-back'];
  const mark = (key) => `.js-mk[data-key="${key}"] .js-mk__hit`;
  const toMap = desktop ? [] : ['tap:#js-view-map', 'wait:1100'];
  const toList = desktop ? [] : ['tap:#js-view-list', 'wait:250'];

  /* A role selected deep in the list, then list and map. */
  const picked = open(DEEP).concat(desktop ? [] : ['tap:#js-back', 'wait:250']);
  add('selected-list', picked, { count: ROWS });
  add('selected-map', picked.concat(desktop ? ['click:#js-back', 'wait:1300'] : ['tap:#js-view-map', 'wait:1300']));
  if (!desktop) {
    add('selected-role', open(DEEP));
    add('selected-list-return', picked.concat(['tap:#js-view-map', 'wait:1000', 'tap:#js-view-list', 'wait:250']), { count: ROWS });
    add('selected-map-cleared', picked.concat(['tap:#js-view-map', 'wait:1000', 'tap:[data-act="deselect"]', 'wait:900']));
  }

  /* Desktop: an open role sits beside the list with the map still in view and
     the role's own pin on it. Opening does not move the map, unless the pin
     would be under the role or off screen. */
  if (desktop) {
    add('role-open-list', open(FIXTURE));
    add('role-open-shift', open(WEST_ROLE));
    add('role-open-mark', [`click:${mark('place:dc-metro')}`, 'wait:500'].concat(open('st-nicholas-germantown-rector'), ['wait:300']));
    add('role-open-pin', open(FIXTURE).concat(['click:#js-back', 'wait:600', 'click:.js-mk.is-pinned .js-mk__hit', 'waitfor:#js-sheet .js-role', 'wait:300']));
    add('role-open-zoomed', ['click:.leaflet-control-zoom-in', 'wait:700', 'click:.leaflet-control-zoom-in', 'wait:900'].concat(open(FIXTURE), ['wait:300']));
    add('role-open-zoomed-before', ['click:.leaflet-control-zoom-in', 'wait:700', 'click:.leaflet-control-zoom-in', 'wait:900']);
  }

  /* Focus: pressing a mark, a band or a way out narrows the list and never
     moves the map. Marks split into towns only when the person zooms. Each
     shot here has a 'before' shot so the probe can show centre and zoom held. */
  const zoomIn = (n) => Array.from({ length: n }, () => [`${press}:.leaflet-control-zoom-in`, 'wait:700']).reduce((x, y) => x.concat(y), []);
  const area = toMap.concat([`${press}:${mark('place:dc-metro')}`, 'wait:500']);
  const zoomed = area.concat(zoomIn(desktop ? 2 : 3), ['wait:500']);
  const town = zoomed.concat([`${press}:${mark('town:alexandria-va')}`, 'wait:500']);
  add('map-start', toMap.concat(['wait:300']));
  add('focus-area', area, { count: ROWS });
  add('focus-area-pill', area.concat([`${press}:#js-mapout`, 'wait:500']));
  add('focus-zoomed', zoomed);
  add('focus-town', town, { count: ROWS });
  add('focus-town-pill', town.concat([`${press}:#js-mapout`, 'wait:500']));
  add('focus-clear', town.concat(desktop
    ? ['click:#js-out', 'wait:500', 'click:#js-mapout', 'wait:500']
    : ['tap:#js-mapout', 'wait:500', 'tap:#js-mapout', 'wait:500']), { count: ROWS });
  add('focus-back', town.concat(['back:1', 'wait:500', 'back:1', 'wait:500']), { count: ROWS });
  const band = `${press}:.js-band[data-id='dc-metro']`;
  add('focus-area-band', [band, 'wait:500'], { count: ROWS });
  if (!desktop) {
    add('focus-area-band-map', toMap.concat(['wait:300'], toList, [band, 'wait:300'], toMap, ['wait:300']));
    const closer = area.concat(zoomIn(2), ['wait:500']);
    add('focus-zoomed-joined', closer);
    add('focus-cluster', closer.concat([`tap:${mark('cluster:alexandria-va')}`, 'wait:500']));
    add('focus-area-list', area.concat(toList), { count: ROWS });
    add('focus-town-list', town.concat(toList), { count: ROWS });
  }

  /* From an open role: where it is and what is near it, one press. */
  const youth = [`${press}:#js-filters-open`].concat(go('.js-chip[data-key="youth"]'), [`${press}:#js-filters-done`, 'wait:300']);
  const where = youth.concat(open(WHERE_ROLE), go('#js-near'), ['wait:1500']);
  add('role-where-from', youth.concat(open(WHERE_ROLE)));
  /* The row that leads from a role to the map is the phone's; on desktop the
     map is already beside the role. */
  if (!desktop) {
    add('role-where', where, { count: ROWS });
    add('role-where-zoom', where.concat(['tap:.leaflet-control-zoom-in', 'wait:900', 'tap:.leaflet-control-zoom-in', 'wait:1400']));
    add('role-where-hidden', where.concat(toList, ["eval:document.getElementById('js-hidden').scrollIntoView({block:'center'})", 'wait:200']));
    add('role-where-back', where.concat(['back:1', 'wait:600']));
  }

  /* Browser Back from an open role: place, filters, view and scroll kept. */
  const fullTime = [`${press}:#js-filters-open`].concat(go('.js-chip[data-key="fullTime"]'), [`${press}:#js-filters-done`, 'wait:300']);
  add('back-start', fullTime.concat([reach(BACK_ROLE), 'wait:150']), { count: ROWS });
  add('back-open', fullTime.concat(open(BACK_ROLE)));
  add('back', fullTime.concat(open(BACK_ROLE), ['back:1', 'wait:600']), { count: ROWS });
  if (desktop) {
    add('back-focus', [`click:${mark('place:dc-metro')}`, 'wait:500'].concat(open('st-nicholas-germantown-rector'), ['back:1', 'wait:900']));
  } else {
    add('back-map', town.concat([`tap:#js-mapcard .js-row[data-role="${FIXTURE}"]`, 'waitfor:#js-back', 'back:1', 'wait:1300']));
  }

  /* Words in the filters. */
  const interim = [`${press}:#js-filters-open`].concat(go('.js-chip[data-key="interimPastor"]'), ['wait:200']);
  add('filters-interim-pastor-open', interim);
  add('filters-interim-pastor', interim.concat([`${press}:#js-filters-done`, 'wait:1000']), { count: ROWS });
  const schools = [`${press}:#js-filters-open`].concat(go('.js-chipset__main'), ['wait:200']);
  add('filters-schools', schools);
  add('filters-schools-grade', schools.concat(go('.js-chipset__part[data-key="k6"]'), ['wait:200']));
  add('filters-schools-list', schools.concat([`${press}:#js-filters-done`, 'wait:1000']), { count: ROWS });
  add('where-remote', [`${press}:#js-where`, 'type:#js-where-input=remote', 'wait:250']);
  add('where-remote-picked', [`${press}:#js-where`, 'type:#js-where-input=remote', 'press:Enter', 'wait:400'], { count: ROWS });
  add('where-college', [`${press}:#js-where`, 'type:#js-where-input=liberty', 'press:Enter', 'wait:1400'], { count: ROWS });

  /* Applying, start to finish. The file is attached by script; the picker is the browser's. */
  const file = "eval:(function(){var i=document.getElementById('js-file-input');var dt=new DataTransfer();"
    + "dt.items.add(new File(['x'],'Sam-Carter-resume.pdf',{type:'application/pdf'}));i.files=dt.files;"
    + "i.dispatchEvent(new Event('change',{bubbles:true}));})()";
  const signin = open(APPLY_ROLE).concat(go('#js-apply'), ['waitfor:#js-sso-google']);
  const form = signin.concat([`${press}:#js-sso-google`, 'waitfor:#js-q-note',
    'type:#js-q-note=I have led worship and a connections team for six years and would be glad to talk.', file, 'wait:200']);
  const sent = form.concat(go('#js-send-application'), ['waitfor:#js-see-applied']);
  add('apply-signin', signin);
  add('apply-form', form);
  add('apply-sent', sent);
  add('flow-applied-list', sent.concat([`${press}:#js-see-applied`, 'wait:1000']));
  add('flow-role-applied', sent.concat(go('#js-apply-done'), ['wait:500']));
  add('flow-apply-back', sent.concat(['back:1', 'wait:500']));

  /* Every press answers: the send menu. */
  const menu = open(FIXTURE).concat(go('#js-send'), ['wait:150']);
  add('send-copy', menu.concat(go('#js-send-copy'), ['wait:200']));
  /* No scripted scrolling here: the menu and the message must already be where
     the person is looking. */
  add('send-menu', menu);
  add('send-email', menu.concat([`${press}:#js-send-email`, 'wait:250']));
  add('send-email-copied', menu.concat([`${press}:#js-send-email`, 'wait:250', `${press}:#js-send-draft-copy`, 'wait:200']));

  /* Posting, start to finish: answered, unanswered, with the fewest presses,
     and a second role from an organization that has posted before. */
  const nav = desktop ? '#js-nav' : '#js-top';
  const leave = (q) => go(`[data-act="post-leave"][data-q="${q}"]`);
  const answer = (q, value) => go(`[data-act="post-answer"][data-q="${q}"][data-value="${value}"]`);
  const imported = [`${press}:${nav}-post`, 'waitfor:#js-url', 'type:#js-url=https://justchurchjobs.com/job/7529/executive-pastor',
    `${press}:#js-import`, 'waitfor:#js-q-pay'];
  const answered = imported.concat(['type:#js-pay-min=95000', 'type:#js-pay-max=115000'], answer('pay', 'range'),
    answer('closes', 'none'), answer('sof', 'yes'), ['wait:150']);
  const unknown = imported.concat(leave('pay'), leave('closes'), leave('sof'), ['wait:150']);
  const onward = [`${press}:#js-continue`, 'waitfor:#js-sso-google'];
  const sign = onward.concat([`${press}:#js-sso-google`, 'waitfor:#js-confirm']);
  const publish = [`${press}:#js-confirm`, 'wait:100', `${press}:#js-publish`, 'waitfor:#js-see-roles'];
  add('flow-post-start', [`${press}:${nav}-post`, 'waitfor:#js-url']);
  add('post-import', imported);
  add('post-answered', answered);
  add('post-signin', answered.concat(onward));
  add('post-statement', answered.concat(sign));
  add('post-publish', answered.concat(sign, [`${press}:#js-confirm`, 'wait:150']));
  add('post-published', answered.concat(sign, publish));
  add('flow-published-role', answered.concat(sign, publish, [`${press}:#js-see-role`, desktop ? 'waitfor:#js-sheet .js-role' : 'waitfor:#js-back', 'wait:900']));
  add('flow-posted', answered.concat(sign, publish, [`${press}:#js-see-roles`, 'wait:400']));
  add('post-unknown-check', unknown);
  add('post-unknown', unknown.concat(sign, publish));
  add('post-fewest', imported.concat(sign, publish));
  const returning = [`${press}:${nav}-posted`, 'waitfor:#js-sso-google', `${press}:#js-sso-google`, 'waitfor:#js-post-another'];
  const second = returning.concat(go('#js-post-another'), ['waitfor:#js-url'], go('#js-blank'), ['waitfor:#js-f-title',
    'type:#js-f-title=Worship Leader', 'type:#js-f-summary=Leads sung worship on Sundays and trains the volunteer band.',
    /* Putting the keyboard away, which brings the phone's Publish bar back. */
    'eval:document.activeElement.blur()', 'wait:150']);
  add('post-second-check', second.concat([desktop ? 'scroll:#js-sheet=0' : 'scroll:window=0', 'wait:150']));
  add('post-second', second.concat([`${press}:#js-continue`, 'waitfor:#js-see-roles']));
  add('flow-posted-two', second.concat([`${press}:#js-continue`, 'waitfor:#js-see-roles', `${press}:#js-see-roles`, 'wait:400']));
  add('post-blank', [`${press}:${nav}-post`, 'waitfor:#js-url'].concat(go('#js-blank'), ['wait:300']));
  add('post-back', answered.concat(onward, ['back:1', 'wait:500']));
  add('post-date-error', imported.concat(['type:#js-closes=next spring'], answer('closes', 'date'), ['wait:150']));

  /* Applications, and the résumé that opens on the page. */
  const inbox = [`${press}:${nav}-posted`, 'waitfor:#js-sso-google'].concat(go('#js-sso-google'), ['wait:300'],
    desktop ? [] : ['tap:#js-inbox-role-0', 'wait:300']);
  add('flow-inbox', inbox);
  add('inbox-resume', inbox.concat(go('[data-act="resume-open"][data-id="a1"]'), ['wait:250']));
  add('inbox-reply', inbox.concat(go('[data-act="reply"][data-id="a1"]'), ['wait:300']));
  add('flow-applied-signin', [`${press}:${nav}-applied`, 'waitfor:#js-sso-google']);
  add('flow-applied-empty', [`${press}:${nav}-applied`, 'waitfor:#js-sso-google'].concat(go('#js-sso-google'), ['wait:300']));

  return out;
}

const CHUNK = 22;
let total = 0;
FRAMES.forEach((frame) => {
  const address = addressShots(frame);
  fs.writeFileSync(path.join(__dirname, `shots-address-${frame}.json`), JSON.stringify(address, null, 1));
  total += address.length;
  const press = pressShots(frame);
  total += press.length;
  for (let i = 0, n = 1; i < press.length; i += CHUNK, n += 1) {
    fs.writeFileSync(path.join(__dirname, `shots-press-${frame}-${n}.json`), JSON.stringify(press.slice(i, i + CHUNK), null, 1));
  }
  console.log(`${frame}: ${address.length} by address, ${press.length} by presses`);
});
console.log(`${total} shots`);

/* Presses it takes to post a role from a pasted link, counted from the steps
   the fewest-press journey really makes. */
FRAMES.forEach((frame) => {
  const shot = pressShots(frame).filter((x) => x.name === 's-post-fewest')[0];
  const presses = shot.do.split(' | ').filter((step) => /^(click|tap):/.test(step));
  console.log(`${frame}: post-fewest is ${presses.length} presses: ${presses.map((p) => p.replace(/^(click|tap):/, '')).join(', ')}`);
});
