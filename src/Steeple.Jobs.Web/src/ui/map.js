// The map. A mark is a place: a count in a disc and its name. Pressing one
// narrows the list. The one pin is the selected role, drawn at its own town at
// every zoom.
//
// merged() and place() are the prototype's (comps/s/js-map.js), tuned on real
// screens. Neither may depend on what is focused or filtered out, or a press
// reshuffles the marks.

import L from 'leaflet';

import { REGION_ID, board, inRegion, inWhere, jobById, townKey } from '../data/board.js';
import { esc, plural } from '../data/vocab.js';

const TILES = 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';
const TEARDROP = '<svg class="dm-pin__mark" viewBox="0 0 30 38" width="30" height="38" aria-hidden="true" focusable="false">'
  + '<path class="dm-pin__body" d="M15 37.4C15 37.4 27.6 21.9 27.6 13.4 27.6 6.5 22 1 15 1S2.4 6.5 2.4 13.4C2.4 21.9 15 37.4 15 37.4Z"/>'
  + '<circle class="dm-pin__eye" cx="15" cy="13.3" r="4.6"/></svg>';

let map = null;
let layer = null;
let handlers = {};
let view = {
  where: null, kept: [], hidden: [], frame: [], selectedId: null, focusTowns: [], focusPlace: null,
  reserve: { top: 0, bottom: 0 }, cover: { top: 0, bottom: 0, left: 0, under: 0 },
};
let marks = [];
let pinWasInView = false;
const MERGE_PX = 31;

function levelFor(zoom) {
  if (zoom < 5.5) return 'region';
  return zoom < 7.75 ? 'place' : 'town';
}

function selectedJob() {
  const job = view.selectedId ? jobById(view.selectedId) : null;
  return job && !job.noFixedPlace ? job : null;
}

/* The open role's pin stands at its street address when it has one, else at its town's centre. */
const pinPoint = (job) => job.at ?? job;

function pinLatLng() {
  const job = selectedJob();
  return job ? L.latLng(pinPoint(job).lat, pinPoint(job).lng) : null;
}

function focusLatLng() {
  if (view.focusTowns.length) {
    const t = board.towns[view.focusTowns[0]];
    return L.latLng(t.lat, t.lng);
  }
  const p = view.focusPlace ? board.placeById[view.focusPlace] : null;
  return p ? L.latLng(p.lat, p.lng) : null;
}

/* The zoom buttons keep the selected role, or else the focused place, where
   it is on screen. */
function zoomBy(delta, options) {
  const zoom = map.getZoom() + delta;
  const anchor = [pinLatLng(), focusLatLng()].filter((at) => at && map.getBounds().contains(at))[0];
  if (anchor) return map.setZoomAround(anchor, zoom, options);
  return map.setZoom(zoom, options);
}

function coverPadding(top, side, bottom) {
  return {
    paddingTopLeft: [side + view.cover.left, top + view.cover.top],
    paddingBottomRight: [side, bottom + view.cover.bottom + view.cover.under],
    animate: false,
  };
}

export function ensure(el, on) {
  handlers = on;
  if (map) return map;
  map = L.map(el, { zoomSnap: 0.5, zoomControl: false, attributionControl: true });
  map.zoomIn = (delta, options) => zoomBy(delta || map.options.zoomDelta, options);
  map.zoomOut = (delta, options) => zoomBy(-(delta || map.options.zoomDelta), options);
  L.control.zoom({ position: 'topright', zoomInTitle: 'Zoom in', zoomOutTitle: 'Zoom out' }).addTo(map);
  // Added before the first view is set, never later: a map given its tiles
  // late starts with no zoom and every later fit fails (docs/contracts/web.md).
  L.tileLayer(TILES, {
    maxZoom: 18,
    className: 'dm-tiles',
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  }).addTo(map);
  layer = L.layerGroup().addTo(map);
  map.setView([38, -77.9], 7, { animate: false });
  map.on('zoomstart', () => { pinWasInView = pinInView() === true; });
  map.on('zoomend', () => {
    const pin = pinLatLng();
    if (pin && pinWasInView && !map.getBounds().pad(-0.08).contains(pin)) map.panInside(pin, coverPadding(90, 70, 60));
  });
  map.on('moveend', build);
  return map;
}

function items() {
  const level = levelFor(map.getZoom());
  const towns = {};
  const add = (job, hidden) => {
    const key = townKey(job);
    if (!towns[key]) towns[key] = { town: board.towns[key], kept: [], hidden: [] };
    towns[key][hidden ? 'hidden' : 'kept'].push(job);
  };
  view.kept.forEach((job) => { add(job, false); });
  view.hidden.forEach((job) => { add(job, true); });

  const selected = selectedJob();
  const selectedTown = selected ? townKey(selected) : null;
  const out = [];
  const places = {};
  const here = (job) => inWhere(job, view.where);

  Object.keys(towns).forEach((key) => {
    const t = towns[key];
    const all = t.kept.concat(t.hidden);
    let placeId = null;
    if (level === 'place') placeId = t.town.area === REGION_ID ? null : t.town.area;
    if (level === 'region') placeId = inRegion(t.town.state) ? REGION_ID : t.town.area;
    if (!placeId) {
      const at = key === selectedTown ? pinPoint(selected) : t.town;
      out.push({
        key: 'town:' + key, kind: 'town', id: key, lat: at.lat, lng: at.lng,
        name: t.town.name, full: t.town.name + ', ' + t.town.state, count: t.kept.length, hiddenCount: t.hidden.length,
        away: !all.some(here), pinned: key === selectedTown, focus: view.focusTowns.indexOf(key) !== -1,
      });
      return;
    }
    const p = places[placeId] || (places[placeId] = { count: 0, hiddenCount: 0, here: false });
    p.count += t.kept.length;
    p.hiddenCount += t.hidden.length;
    if (all.some(here)) p.here = true;
  });

  /* Where the selected role's town is counted inside an area, or left out by
     the filters, the role still gets its own pin. */
  if (selected && !out.some((item) => item.pinned)) {
    const own = towns[selectedTown];
    out.push({
      key: 'town:' + selectedTown, kind: 'town', id: selectedTown, lat: pinPoint(selected).lat, lng: pinPoint(selected).lng,
      name: selected.city, full: selected.city + ', ' + selected.state, count: own ? own.kept.length : 0,
      hiddenCount: own ? own.hidden.length : 0, away: false, pinned: true, focus: false,
    });
  }

  Object.keys(places).forEach((id) => {
    const p = board.placeById[id];
    out.push({
      key: 'place:' + id, kind: 'place', id, lat: p.lat, lng: p.lng, name: p.name, full: p.name,
      count: places[id].count, hiddenCount: places[id].hiddenCount, away: !places[id].here,
      pinned: false, focus: id === view.focusPlace,
    });
  });
  return merged(out);
}

/* Towns whose counts would sit on top of each other at this zoom are drawn
   as one mark that names them; pressing it narrows the list to them. Which
   towns join depends on the zoom and the counts only, never on what is
   focused, so a press cannot change the set of marks. The selected role's
   town always stands alone. */
function merged(list) {
  const groups = [];
  const rank = (item) => (item.pinned ? 1e6 : 0) + (item.count + item.hiddenCount) * 10 + item.count;
  list.slice().sort((a, b) => rank(b) - rank(a) || (a.name < b.name ? -1 : 1)).forEach((item) => {
    const pt = map.latLngToContainerPoint([item.lat, item.lng]);
    const alone = item.pinned || item.kind !== 'town';
    const host = alone ? null : groups.filter((g) => !g.alone && Math.sqrt(Math.pow(g.pt.x - pt.x, 2) + Math.pow(g.pt.y - pt.y, 2)) < MERGE_PX)[0];
    if (host) host.members.push(item);
    else groups.push({ item, pt, alone, members: [item] });
  });
  return groups.map((g) => {
    if (g.members.length === 1) return g.item;
    const sum = (key) => g.members.reduce((n, m) => n + m[key], 0);
    const name = g.members.length === 2 ? g.item.name + ' and ' + g.members[1].name
      : g.item.name + ' and ' + (g.members.length - 1) + ' more';
    return {
      key: 'cluster:' + g.item.id, kind: 'cluster', id: g.item.id, lat: g.item.lat, lng: g.item.lng,
      name, full: name, count: sum('count'), hiddenCount: sum('hiddenCount'),
      away: g.members.every((m) => m.away), pinned: false,
      focus: g.members.some((m) => m.focus), members: g.members,
    };
  });
}

const isPin = (item) => item.pinned && item.kind === 'town';

/* The open role's pin must not hide another place's count. Where it would,
   the pin is drawn at the nearest point that clears every count: standing on
   the count its own town is under when it can, otherwise beside it with a stem
   back to the town. No other mark moves for it. */
const REACH = 120;

function dodge(pin, others) {
  const tip = map.latLngToContainerPoint([pin.lat, pin.lng]);
  const discs = others.map((item) => map.latLngToContainerPoint([item.lat, item.lng]));
  const covers = (x, y, c) => Math.abs(x - c.x) < 31 && y > c.y - 16 && y < c.y + 54;
  const clear = (x, y) => !discs.some((c) => covers(x, y, c));
  if (clear(tip.x, tip.y)) return { dx: 0, dy: 0, stem: null };
  const own = discs.filter((c) => Math.abs(tip.x - c.x) < 19 && Math.abs(tip.y - c.y) < 19)[0];
  const stands = (x, y) => !!own && Math.abs(x - own.x) <= 12 && y === own.y - 16;
  let best = null;
  for (let dy = 0; dy >= -REACH; dy -= 1) {
    for (let dx = -REACH; dx <= REACH; dx += 1) {
      const x = tip.x + dx;
      const y = tip.y + dy;
      if (!clear(x, y)) continue;
      const cost = Math.hypot(dx, dy * 0.75) - (stands(x, y) ? 1000 : 0);
      if (!best || cost < best.cost) best = { dx, dy, cost };
    }
  }
  if (!best) return { dx: 0, dy: 0, stem: null };
  if (stands(tip.x + best.dx, tip.y + best.dy)) return { dx: best.dx, dy: best.dy, stem: null };
  /* A stem that starts under a count starts at that count's edge instead. */
  let from = 0;
  if (own) {
    while (from < 1 && Math.hypot(tip.x + best.dx * from - own.x, tip.y + best.dy * from - own.y) < 17) from += 0.02;
  }
  return { dx: best.dx, dy: best.dy, stem: { x: Math.round(best.dx * from), y: Math.round(best.dy * from), bare: !!own } };
}

function stemHTML(shift) {
  if (!shift.stem) return '';
  const dx = shift.dx - shift.stem.x;
  const dy = shift.dy - shift.stem.y;
  const angle = Math.atan2(dy, dx) * 180 / Math.PI;
  return '<span class="js-mk__stem' + (shift.stem.bare ? ' js-mk__stem--bare' : '') + '" style="left:' + shift.stem.x + 'px;top:'
    + (shift.stem.y - 1) + 'px;width:' + Math.round(Math.hypot(dx, dy)) + 'px;transform:rotate(' + angle.toFixed(1) + 'deg)"></span>';
}

function markHTML(item) {
  const selected = selectedJob();
  const total = item.count + item.hiddenCount;
  const say = item.full + ', ' + plural(total, 'role') + (item.hiddenCount && item.count ? ', ' + item.hiddenCount + ' outside your filters' : '')
    + (item.hiddenCount && !item.count ? ', outside your filters' : '');
  if (isPin(item)) {
    const others = Math.max(0, total - 1);
    const shift = item.shift;
    const moved = shift.dx || shift.dy ? ' style="transform:translate(' + shift.dx + 'px,' + shift.dy + 'px)"' : '';
    return stemHTML(shift)
      + '<button type="button" class="js-mk__hit js-mk__hit--pin"' + moved + ' aria-label="' + esc(selected.title + ', ' + selected.employer + ', ' + item.full) + '">'
      + TEARDROP + '</button>'
      + '<span class="js-mk__tag js-mk__tag--pin"><span class="js-mk__name">' + esc(item.full) + '</span>'
      + '<span class="js-mk__who">' + esc(selected.employer) + '</span>'
      + (others > 0 ? '<span class="js-mk__who">and ' + plural(others, 'more role') + ' here</span>' : '')
      + '</span>';
  }
  const shown = item.count || item.hiddenCount;
  return '<button type="button" class="js-mk__hit" aria-label="' + esc(say) + '"><span class="js-mk__disc">' + shown + '</span></button>'
    + '<span class="js-mk__tag"><span class="js-mk__name">' + esc(item.name) + '</span>'
    + (item.count && item.hiddenCount ? '<span class="js-mk__more">' + item.hiddenCount + ' more outside your filters</span>' : '')
    + '</span>';
}

function build() {
  if (!map) return;
  /* The marks are drawn again on every move; the keyboard keeps its mark. */
  const active = document.activeElement && map.getContainer().contains(document.activeElement)
    ? document.activeElement.closest('.js-mk') : null;
  const heldKey = active ? active.getAttribute('data-key') : null;
  layer.clearLayers();
  marks = [];
  const list = items();
  list.forEach((item) => {
    if (isPin(item)) item.shift = dodge(item, list.filter((other) => other !== item));
  });
  list.forEach((item) => {
    const cls = 'js-mk js-mk--' + (item.kind === 'cluster' ? 'town js-mk--cluster' : item.kind)
      + (item.away && !item.pinned ? ' is-away' : '')
      + (!item.count && item.hiddenCount && !item.pinned ? ' is-hidden' : '')
      + (item.pinned ? ' is-pinned' : '')
      + (item.focus ? ' is-focus' : '');
    const marker = L.marker([item.lat, item.lng], {
      icon: L.divIcon({ className: cls, html: markHTML(item), iconSize: [0, 0] }),
      keyboard: false,
      zIndexOffset: item.pinned ? 2000 : item.focus ? 1500 : item.count * 10 + (item.away ? 0 : 400),
    }).addTo(layer);
    const el = marker.getElement();
    el.setAttribute('data-key', item.key);
    el.addEventListener('click', (event) => {
      if (!event.target.closest('.js-mk__hit, .js-mk__tag')) return;
      event.stopPropagation();
      if (isPin(item)) handlers.onPin(view.selectedId);
      else if (item.kind === 'cluster') handlers.onTowns(item.members.map((m) => m.id));
      else if (item.kind === 'place') handlers.onPlace(item.id);
      else handlers.onTown(item.id);
    });
    el.addEventListener('mouseenter', () => { el.classList.add('is-hover'); });
    el.addEventListener('mouseleave', () => { el.classList.remove('is-hover'); });
    marks.push({ item, el, marker });
  });
  place();
  const again = heldKey ? marks.filter((m) => m.item.key === heldKey)[0] : null;
  if (again) again.el.querySelector('.js-mk__hit').focus({ preventScroll: true });
}

function overlap(a, b) {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

function boxOf(el, origin) {
  const r = el.getBoundingClientRect();
  return { x: r.left - origin.left, y: r.top - origin.top, w: r.width, h: r.height };
}

/* A name that hugs a neighbour’s count reads as that neighbour’s name. */
function halo(b) {
  return { x: b.x - 5, y: b.y - 5, w: b.w + 10, h: b.h + 10 };
}

/* The order names are placed in does not depend on what is focused, so a
   press leaves every other name where it was.
   Each name takes whichever side of its count is clear. A name with no clear
   side is withheld until the pointer is on its count; the list still names it. */
function place() {
  const size = map.getSize();
  const origin = map.getContainer().getBoundingClientRect();
  const inside = { x: 6, y: 6 + view.reserve.top, w: size.x - 12, h: size.y - 12 - view.reserve.top - view.reserve.bottom };
  /* With a role open beside the map, or across its lower part, names keep out
     from under it. The marks themselves do not move. */
  inside.x += view.cover.left;
  inside.w -= view.cover.left;
  inside.h -= view.cover.under;
  const fixed = [];
  const zoom = map.getContainer().querySelector('.leaflet-control-zoom');
  if (zoom) fixed.push(boxOf(zoom, origin));
  (view.reserve.rects || []).forEach((r) => { fixed.push(r); });

  const entries = marks.map((m) => {
    m.el.classList.remove('is-bare', 'is-brief');
    m.el.style.display = '';
    const at = map.latLngToContainerPoint([m.item.lat, m.item.lng]);
    const shift = m.item.shift || { dx: 0, dy: 0 };
    return { m, at, pt: { x: at.x + shift.dx, y: at.y + shift.dy }, tag: m.el.querySelector('.js-mk__tag') };
  });
  const bodies = entries.map((e) => (isPin(e.m.item)
    ? { x: e.pt.x - 15, y: e.pt.y - 38, w: 30, h: 38, owner: e }
    : { x: e.pt.x - 14, y: e.pt.y - 14, w: 28, h: 28, owner: e }));
  const placed = [];

  const rank = (item) => (item.pinned ? 1e6 : 0) + (item.count ? 1e3 : 0) + item.count + item.hiddenCount;
  entries.sort((a, b) => rank(b.m.item) - rank(a.m.item) || b.m.item.lat - a.m.item.lat);

  entries.forEach((e) => {
    const item = e.m.item;
    const must = item.pinned || item.focus;
    if (e.at.x < -10 || e.at.x > size.x + 10 || e.at.y < -10 || e.at.y > size.y + 10) {
      e.m.el.style.display = 'none';
      return;
    }
    let w = e.tag.offsetWidth;
    let h = e.tag.offsetHeight;
    const pin = isPin(item);
    const covered = (view.cover.left && e.pt.x < view.cover.left + 14)
      || (view.cover.under && e.pt.y > size.y - view.cover.under - 14);
    if (covered) {
      e.m.el.classList.add('is-bare');
      e.tag.style.left = (16 + e.pt.x - e.at.x) + 'px';
      e.tag.style.top = (-h / 2 + e.pt.y - e.at.y) + 'px';
      return;
    }
    const cy = pin ? e.pt.y - 22 : e.pt.y;
    const r = pin ? 17 : 15;
    const top = pin ? e.pt.y - 40 : e.pt.y - 15;
    const bottom = pin ? e.pt.y + 3 : e.pt.y + 15;
    const choose = () => {
      const spots = [
        [e.pt.x + r + 3, cy - h / 2],
        [e.pt.x - r - 3 - w, cy - h / 2],
        [e.pt.x - w / 2, top - 4 - h],
        [e.pt.x - w / 2, bottom + 4],
        [e.pt.x + r - 2, top - h + 6],
        [e.pt.x - r + 2 - w, top - h + 6],
        [e.pt.x + r - 2, bottom - 6],
        [e.pt.x - r + 2 - w, bottom - 6],
      ];
      let found = null;
      const own = bodies.filter((b) => b.owner === e)[0];
      const consider = (rect, order) => {
        /* A name cut off by the edge is worse than one that touches a neighbour. */
        const cut = rect.w * rect.h - overlap(rect, inside);
        let clash = cut * 6;
        let hides = 0;
        fixed.forEach((f) => { clash += overlap(rect, f); });
        placed.forEach((p) => { clash += overlap(rect, p); });
        bodies.forEach((b) => {
          if (b.owner === e) return;
          clash += overlap(rect, halo(b)) * 2;
          hides += overlap(rect, { x: b.x + 3, y: b.y + 3, w: b.w - 6, h: b.h - 6 });
        });
        /* The open role's name is always drawn, so it must not lie on a count
           or be cut by an edge. */
        if (pin) clash += (hides + cut) * 60;
        const cost = clash * 10 + order;
        if (!found || cost < found.cost) found = { rect, cost, clash, hides, cut };
      };
      spots.forEach((spot, order) => {
        const rect = { x: spot[0] - 2, y: spot[1] - 2, w: w + 4, h: h + 4 };
        consider(rect, order);
        if (!pin) return;
        /* Beside an edge, the open role's name slides along it instead of being cut. */
        const slid = {
          x: Math.min(Math.max(rect.x, inside.x), inside.x + inside.w - rect.w),
          y: Math.min(Math.max(rect.y, inside.y), inside.y + inside.h - rect.h),
          w: rect.w,
          h: rect.h,
        };
        if ((slid.x !== rect.x || slid.y !== rect.y) && !overlap(slid, halo(own))) consider(slid, order + spots.length);
      });
      return found;
    };
    let best = choose();
    /* With no room for the whole name, the open role's pin keeps its town only. */
    if (pin && (best.hides > 0 || best.cut > 0)) {
      e.m.el.classList.add('is-brief');
      const full = { best, w, h };
      w = e.tag.offsetWidth;
      h = e.tag.offsetHeight;
      best = choose();
      if (best.cost >= full.best.cost) {
        e.m.el.classList.remove('is-brief');
        ({ best, w, h } = full);
      }
    }

    if (best.clash > 0.05 * w * h && !must) {
      e.m.el.classList.add('is-bare');
      best = { rect: { x: e.pt.x + r + 1, y: cy - h / 2 - 2, w: w + 4, h: h + 4 } };
    } else {
      placed.push(best.rect);
    }
    e.tag.style.left = (best.rect.x + 2 - e.at.x) + 'px';
    e.tag.style.top = (best.rect.y + 2 - e.at.y) + 'px';
  });

  /* A mark the map's edge cuts can still be pressed, but Tab passes it: its focus ring would be cut too. */
  const ring = 4;
  marks.forEach((m) => {
    const hit = m.el.querySelector('.js-mk__hit');
    const r = hit.getBoundingClientRect();
    hit.tabIndex = r.left - ring >= origin.left && r.right + ring <= origin.right && r.top - ring >= origin.top && r.bottom + ring <= origin.bottom ? 0 : -1;
  });
}

function fit() {
  const pts = view.frame.map((job) => [job.lat, job.lng]);
  const selected = selectedJob();
  if (selected && view.fitSelected) pts.push([pinPoint(selected).lat, pinPoint(selected).lng]);
  const spread = pts.some((p) => p[0] !== pts[0][0] || p[1] !== pts[0][1]);
  const whole = !pts.length && view.where.bounds;
  if (!spread && !whole) {
    const centre = pts[0] || [view.where.lat, view.where.lng];
    map.setView(centre, view.where.kind === 'nation' ? 4 : Math.min(view.where.zoom || 9, 10), { animate: false });
    return;
  }
  const side = map.getSize().x < 480 ? 40 : 90;
  map.fitBounds(whole ? L.latLngBounds(view.where.bounds) : L.latLngBounds(pts), {
    paddingTopLeft: [side, 60 + view.cover.top],
    paddingBottomRight: [side + 20, 50 + view.cover.bottom],
    maxZoom: view.where.kind === 'place' ? view.where.zoom + 0.5 : 10,
    animate: false,
  });
}

/* The one move the map makes without being asked: when a role is opened and
   its pin would be off screen or under the role, just far enough to show it. */
function showPin() {
  const pin = pinLatLng();
  if (!pin) return;
  const pt = map.latLngToContainerPoint(pin);
  const size = map.getSize();
  const left = view.cover.left + 44;
  const right = size.x - 44;
  const top = view.cover.top + 62;
  const bottom = size.y - view.cover.bottom - view.cover.under - (view.cover.under ? 40 : 24);
  const dx = pt.x < left ? pt.x - left : pt.x > right ? pt.x - right : 0;
  const dy = pt.y < top ? pt.y - top : pt.y > bottom ? pt.y - bottom : 0;
  if (dx || dy) map.panBy([dx, dy], { animate: false });
}

/* A whole-region view shows every mark whole: moved by the least that brings the marks its edges cut inside, or,
   when no move fits them all, zoomed out about its centre by the least snap that does. */
function wholeMarks() {
  for (let round = 0; round < 3; round += 1) {
    const box = map.getContainer().getBoundingClientRect();
    const seen = marks.map((m) => m.el.querySelector('.js-mk__hit').getBoundingClientRect())
      .filter((r) => r.width > 0 && r.right > box.left && r.left < box.right && r.bottom > box.top && r.top < box.bottom);
    const gap = {
      left: Math.min(...seen.map((r) => r.left - box.left)) - 4,
      right: Math.min(...seen.map((r) => box.right - r.right)) - 4,
      top: Math.min(...seen.map((r) => r.top - box.top)) - 4,
      bottom: Math.min(...seen.map((r) => box.bottom - r.bottom)) - 4,
    };
    const shift = (low, high) => (low < 0 && high + low >= 0 ? -low : high < 0 && low + high >= 0 ? high : 0);
    const dx = shift(gap.left, gap.right);
    const dy = shift(gap.top, gap.bottom);
    if (gap.left + gap.right >= 0 && gap.top + gap.bottom >= 0) {
      if (dx || dy) map.panBy([-dx, -dy], { animate: false });
      return;
    }
    const half = { x: box.width / 2, y: box.height / 2 };
    let scale = 1;
    seen.forEach((r) => {
      const reach = Math.max(r.width, r.height) / 2 + 4;
      const x = Math.abs(r.left + r.width / 2 - box.left - half.x);
      const y = Math.abs(r.top + r.height / 2 - box.top - half.y);
      if (x > half.x - reach) scale = Math.min(scale, (half.x - reach) / x);
      if (y > half.y - reach) scale = Math.min(scale, (half.y - reach) / y);
    });
    if (scale >= 1) return;
    const snap = map.options.zoomSnap;
    map.setZoom(Math.floor((map.getZoom() + Math.log2(scale)) / snap) * snap, { animate: false });
  }
}

/* The other move the map makes after a press (a phone's sheet): the pressed mark and its name, just clear above the sheet. */
function liftFocus() {
  const box = map.getContainer().getBoundingClientRect();
  const parts = marks.filter((m) => m.item.focus).flatMap((m) => [...m.el.querySelectorAll('.js-mk__hit, .js-mk__tag')])
    .map((el) => el.getBoundingClientRect()).filter((r) => r.width > 0);
  if (!parts.length) return;
  const top = Math.min(...parts.map((r) => r.top)) - box.top;
  const bottom = Math.max(...parts.map((r) => r.bottom)) - box.top;
  const floor = box.height - view.cover.bottom - 8;
  const ceiling = view.cover.top + 8;
  const dy = bottom > floor ? Math.min(bottom - floor, top - ceiling) : 0;
  if (dy > 0) map.panBy([0, dy], { animate: false });
}

export function render(next, refit, reveal, lift) {
  view = next;
  if (!map) return;
  map.invalidateSize({ animate: false });
  if (refit) fit();
  build();
  if (refit && (view.where.kind === 'nation' || (view.where.kind === 'place' && view.where.id === REGION_ID))) wholeMarks();
  if (lift) liftFocus();
  if (reveal) showPin();
  const pin = pinLatLng();
  if (pin && refit && view.fitSelected && pinInView() !== true) {
    map.panInside(pin, coverPadding(110, 110, 70));
    build();
  }
}

/* true when the mark that carries the selected role is drawn inside the map
   and clear of whatever covers its edges; null when no role is selected. */
export function pinInView() {
  if (!map || !selectedJob()) return null;
  const el = map.getContainer().querySelector('.js-mk.is-pinned .js-mk__hit');
  if (!el || el.offsetParent === null) return false;
  const box = map.getContainer().getBoundingClientRect();
  const rect = el.getBoundingClientRect();
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  return cx >= box.left + 4 + view.cover.left && cx <= box.right - 4 && cy >= box.top + view.cover.top
    && cy <= box.bottom - view.cover.bottom - view.cover.under;
}

export function pinKind() {
  if (!map) return null;
  const el = map.getContainer().querySelector('.js-mk.is-pinned');
  return el ? (el.classList.contains('js-mk--town') ? 'town' : 'place') : null;
}

const shown = (selector) => [].filter.call(map.getContainer().querySelectorAll(selector), (el) => el.style.display !== 'none');

export function count(selector) {
  return map ? shown(selector).length : 0;
}

export const level = () => (map ? levelFor(map.getZoom()) : null);
export const zoom = () => (map ? map.getZoom() : null);

/* The point drawn at the middle of the map, not the centre last asked for:
   Leaflet rounds a fitted view to whole pixels and forgets the request. */
export function centre() {
  if (!map) return null;
  const c = map.containerPointToLatLng(map.getSize().divideBy(2));
  return [Math.round(c.lat * 1e5) / 1e5, Math.round(c.lng * 1e5) / 1e5];
}

export function spots() {
  if (!map) return [];
  const box = map.getContainer().getBoundingClientRect();
  return shown('.js-mk').map((el) => {
    const r = el.getBoundingClientRect();
    return el.getAttribute('data-key') + '@' + Math.round(r.left - box.left) + ',' + Math.round(r.top - box.top);
  }).sort();
}

export function keys(selector) {
  if (!map) return [];
  return shown(selector || '.js-mk').map((el) => el.getAttribute('data-key')).sort();
}

/** How far the open role's pin is drawn from its town, in pixels; null with no pin. */
export function pinShift() {
  const pinned = marks.filter((m) => isPin(m.item))[0];
  return pinned ? [pinned.item.shift.dx, pinned.item.shift.dy] : null;
}
