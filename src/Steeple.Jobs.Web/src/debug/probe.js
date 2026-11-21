// Development and debug builds only (main.js): what the screenshot tool reads
// beside each shot, and the switches a check needs that a visitor never does.
// See tools/HARNESS.md.

import { inClip, mapVisible, probeState, roleBeside, rowOf, stepFor } from '../app.js';
import { activeFilters } from '../data/listing.js';
import { S, isPhone, isStacked, model } from '../state.js';
import * as mapView from '../ui/map.js';

const root = document.getElementById('js');

function pinUncovered(mapEl) {
  const hit = mapEl.querySelector('.js-mk.is-pinned .js-mk__hit');
  if (!hit) return null;
  const r = hit.getBoundingClientRect();
  const box = mapEl.getBoundingClientRect();
  if (r.left < box.left || r.right > box.right || r.top < box.top || r.bottom > box.bottom) return false;
  const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
  return !!top && !!top.closest('.js-mk.is-pinned');
}

/* Counts the open role's pin hides: any other mark's disc whose middle is
   under the pin's own shape. */
function countsUnderPin(mapEl) {
  const hit = mapEl.querySelector('.js-mk.is-pinned .js-mk__hit');
  if (!hit) return null;
  const pin = hit.getBoundingClientRect();
  return [].filter.call(mapEl.querySelectorAll('.js-mk:not(.is-pinned) .js-mk__disc'), (disc) => {
    const d = disc.getBoundingClientRect();
    if (!d.width) return false;
    const cx = d.left + d.width / 2;
    const cy = d.top + d.height / 2;
    return cx > pin.left && cx < pin.right && cy > pin.top && cy < pin.bottom;
  }).length;
}

function probe() {
  const { depth, sheetEl, listEl, mapEl, mapOverEl } = probeState();
  const m = model();
  const pane = sheetEl.querySelector('.js-role');
  const row = S.selectedId ? rowOf(S.selectedId) : null;
  const shown = mapVisible();
  const beside = roleBeside();
  const listShown = S.screen === 'browse' && (!isPhone() || (root.getAttribute('data-pane') === 'left' && S.view === 'list'));
  const mapBox = mapEl.getBoundingClientRect();
  const sheetBox = sheetEl.getBoundingClientRect();
  return {
    screen: S.screen,
    step: stepFor(),
    board: root.getAttribute('data-board'),
    place: S.where.label,
    placeId: S.where.id,
    placeKind: S.where.kind,
    around: S.where.around || null,
    filters: activeFilters(S.filters).map((a) => a[2]),
    view: isPhone() ? S.view : 'both',
    layout: isPhone() ? 'phone' : isStacked() ? 'stacked' : 'wide',
    rolesHere: m.here.length,
    selectedId: S.selectedId,
    openId: pane && sheetEl.offsetParent !== null ? pane.getAttribute('data-role') : null,
    listShown,
    rowMarked: listShown && !!row && row.classList.contains('is-current'),
    rowInView: listShown && !!row && inClip(row),
    rowsAboveFold: listShown ? [].filter.call(listEl.querySelectorAll('.js-row'), (el) => {
      const r = el.getBoundingClientRect();
      return r.height > 0 && r.top >= 0 && r.bottom <= window.innerHeight;
    }).length : 0,
    mapShown: shown,
    pinInView: shown ? mapView.pinInView() : null,
    pinKind: shown ? mapView.pinKind() : null,
    pinUncovered: shown ? pinUncovered(mapEl) : null,
    pinShift: shown ? mapView.pinShift() : null,
    countsUnderPin: shown ? countsUnderPin(mapEl) : null,
    pinLabel: (() => {
      const tag = shown ? mapEl.querySelector('.js-mk.is-pinned .js-mk__tag') : null;
      return tag ? [].map.call(tag.children, (el) => el.textContent).join(' / ') : null;
    })(),
    sendInView: (() => {
      const menu = document.getElementById('js-send-menu');
      if (!menu) return null;
      const r = menu.getBoundingClientRect();
      const clip = isPhone() ? { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight } : sheetBox;
      return r.left >= clip.left && r.right <= clip.right && r.top >= clip.top && r.bottom <= clip.bottom;
    })(),
    rolePanelWidth: beside ? Math.round(sheetBox.width) : null,
    mapWidthInView: !shown ? null
      : Math.round(mapBox.right - (beside && !isStacked() ? sheetBox.right : mapBox.left)),
    mapHeightInView: !shown ? null
      : Math.round((beside && isStacked() ? sheetBox.top : mapBox.bottom) - mapBox.top),
    mapLevel: mapView.level(),
    mapZoom: mapView.zoom(),
    mapCentre: mapView.centre(),
    markKeys: shown ? mapView.keys().join(' ') : '',
    markSpots: shown ? mapView.spots().join(' ') : '',
    focusMarks: shown ? mapView.keys('.js-mk.is-focus').join(' ') : '',
    listBands: listShown ? [].map.call(listEl.querySelectorAll('.js-band__name'), (el) => el.textContent) : [],
    listRows: listShown ? listEl.querySelectorAll('.js-row').length : 0,
    listFoot: listShown && !!listEl.querySelector('.js-foot'),
    employerGroups: document.querySelectorAll('.js-group, .js-row--sub').length,
    hiddenRows: listEl.querySelectorAll('.js-row--quiet').length,
    hiddenMarks: shown ? mapView.count('.js-mk.is-hidden') : 0,
    marks: shown ? mapView.count('.js-mk') : 0,
    cardShows: (() => {
      const named = mapOverEl.querySelector('.js-mapcard .js-row.is-current');
      return shown && named ? named.getAttribute('data-role') : null;
    })(),
    listScroll: Math.round(isPhone() ? window.scrollY : listEl.scrollTop),
    historyLength: window.history.length,
    depth,
    address: window.location.pathname + window.location.search,
  };
}

/* ?debug=empty: the board as it is with no role posted. The answer to
   GET /jobs is emptied on its way in; nothing else is touched. */
function emptyBoard() {
  const real = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    const response = await real(input, init);
    const url = typeof input === 'string' ? input : input.url;
    if (!/(^|\/)api\/v1\/jobs$/.test(url.split('?')[0]) || !response.ok) return response;
    const answer = await response.json();
    return new Response(JSON.stringify({ ...answer, items: [], totalCount: 0 }), {
      status: 200, headers: { 'content-type': 'application/json' },
    });
  };
}

export function install() {
  if (new URLSearchParams(window.location.search).get('debug') === 'empty') emptyBoard();
  window.__probe = probe;
}
