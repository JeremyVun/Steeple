/* Round 3 synthesis: the map. A mark is a place: a count in a disc and its name.
   Pressing one narrows the list. The one pin is the selected role, drawn at
   its own town at every zoom. */
(function () {
  'use strict';

  var SJ = window.SJ;
  var L = window.L;
  var esc = SJ.esc;

  var TILES = 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';
  var TEARDROP = '<svg class="dm-pin__mark" viewBox="0 0 30 38" width="30" height="38" aria-hidden="true" focusable="false">'
    + '<path class="dm-pin__body" d="M15 37.4C15 37.4 27.6 21.9 27.6 13.4 27.6 6.5 22 1 15 1S2.4 6.5 2.4 13.4C2.4 21.9 15 37.4 15 37.4Z"/>'
    + '<circle class="dm-pin__eye" cx="15" cy="13.3" r="4.6"/></svg>';

  var map = null;
  var layer = null;
  var handlers = {};
  var view = {
    where: null, kept: [], hidden: [], frame: [], selectedId: null, focusTowns: [], focusPlace: null,
    reserve: { top: 0, bottom: 0 }, cover: { top: 0, bottom: 0, left: 0 },
  };
  var marks = [];
  var pinWasInView = false;
  var MERGE_PX = 31;

  function levelFor(zoom) {
    if (zoom < 5.5) return 'region';
    return zoom < 7.75 ? 'place' : 'town';
  }

  function selectedJob() {
    var job = view.selectedId ? SJ.jobById(view.selectedId) : null;
    return job && !job.noFixedPlace ? job : null;
  }

  function pinLatLng() {
    var job = selectedJob();
    return job ? L.latLng(job.lat, job.lng) : null;
  }

  function focusLatLng() {
    if (view.focusTowns.length) {
      var t = SJ.TOWNS[view.focusTowns[0]];
      return L.latLng(t.lat, t.lng);
    }
    var p = view.focusPlace ? SJ.placeById[view.focusPlace] : null;
    return p ? L.latLng(p.lat, p.lng) : null;
  }

  /* The zoom buttons keep the selected role, or else the focused place, where
     it is on screen. */
  function zoomBy(delta, options) {
    var zoom = map.getZoom() + delta;
    var anchor = [pinLatLng(), focusLatLng()].filter(function (at) { return at && map.getBounds().contains(at); })[0];
    if (anchor) return map.setZoomAround(anchor, zoom, options);
    return map.setZoom(zoom, options);
  }

  function ensure(el, on) {
    handlers = on;
    if (map) return map;
    map = L.map(el, { zoomSnap: 0.5, zoomControl: false, attributionControl: true });
    map.zoomIn = function (delta, options) { return zoomBy(delta || map.options.zoomDelta, options); };
    map.zoomOut = function (delta, options) { return zoomBy(-(delta || map.options.zoomDelta), options); };
    L.control.zoom({ position: 'topright', zoomInTitle: 'Zoom in', zoomOutTitle: 'Zoom out' }).addTo(map);
    L.tileLayer(TILES, {
      maxZoom: 18,
      className: 'dm-tiles',
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(map);
    layer = L.layerGroup().addTo(map);
    map.setView([38, -77.9], 7, { animate: false });
    map.on('zoomstart', function () { pinWasInView = pinInView() === true; });
    map.on('zoomend', function () {
      var pin = pinLatLng();
      if (pin && pinWasInView && !map.getBounds().pad(-0.08).contains(pin)) {
        map.panInside(pin, { paddingTopLeft: [70 + view.cover.left, 90 + view.cover.top], paddingBottomRight: [70, 60 + view.cover.bottom], animate: false });
      }
    });
    map.on('moveend', build);
    return map;
  }

  function items() {
    var level = levelFor(map.getZoom());
    var towns = {};
    var add = function (job, hidden) {
      var key = SJ.townKey(job);
      if (!towns[key]) towns[key] = { town: SJ.TOWNS[key], kept: [], hidden: [] };
      towns[key][hidden ? 'hidden' : 'kept'].push(job);
    };
    view.kept.forEach(function (job) { add(job, false); });
    view.hidden.forEach(function (job) { add(job, true); });

    var selected = selectedJob();
    var selectedTown = selected ? SJ.townKey(selected) : null;
    var out = [];
    var places = {};
    var here = function (job) { return SJ.inWhere(job, view.where); };

    Object.keys(towns).forEach(function (key) {
      var t = towns[key];
      var all = t.kept.concat(t.hidden);
      var placeId = null;
      if (level === 'place') placeId = t.town.area === SJ.REGION_ID ? null : t.town.area;
      if (level === 'region') placeId = SJ.inRegion(t.town.state) ? SJ.REGION_ID : t.town.area;
      if (!placeId) {
        out.push({
          key: 'town:' + key, kind: 'town', id: key, lat: t.town.lat, lng: t.town.lng,
          name: t.town.name, full: t.town.name + ', ' + t.town.state, count: t.kept.length, hiddenCount: t.hidden.length,
          away: !all.some(here), pinned: key === selectedTown, focus: view.focusTowns.indexOf(key) !== -1,
        });
        return;
      }
      var p = places[placeId] || (places[placeId] = { count: 0, hiddenCount: 0, here: false });
      p.count += t.kept.length;
      p.hiddenCount += t.hidden.length;
      if (all.some(here)) p.here = true;
    });

    /* Where the selected role's town is counted inside an area, or left out by
       the filters, the role still gets its own pin. */
    if (selected && !out.some(function (item) { return item.pinned; })) {
      var own = towns[selectedTown];
      out.push({
        key: 'town:' + selectedTown, kind: 'town', id: selectedTown, lat: selected.lat, lng: selected.lng,
        name: selected.city, full: selected.city + ', ' + selected.state, count: own ? own.kept.length : 0,
        hiddenCount: own ? own.hidden.length : 0, away: false, pinned: true, focus: false,
      });
    }

    Object.keys(places).forEach(function (id) {
      var p = SJ.placeById[id];
      out.push({
        key: 'place:' + id, kind: 'place', id: id, lat: p.lat, lng: p.lng, name: p.name, full: p.name,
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
    var groups = [];
    var rank = function (item) {
      return (item.pinned ? 1e6 : 0) + (item.count + item.hiddenCount) * 10 + item.count;
    };
    list.slice().sort(function (a, b) { return rank(b) - rank(a) || (a.name < b.name ? -1 : 1); }).forEach(function (item) {
      var pt = map.latLngToContainerPoint([item.lat, item.lng]);
      var alone = item.pinned || item.kind !== 'town';
      var host = alone ? null : groups.filter(function (g) {
        return !g.alone && Math.sqrt(Math.pow(g.pt.x - pt.x, 2) + Math.pow(g.pt.y - pt.y, 2)) < MERGE_PX;
      })[0];
      if (host) host.members.push(item);
      else groups.push({ item: item, pt: pt, alone: alone, members: [item] });
    });
    return groups.map(function (g) {
      if (g.members.length === 1) return g.item;
      var sum = function (key) { return g.members.reduce(function (n, m) { return n + m[key]; }, 0); };
      var name = g.members.length === 2 ? g.item.name + ' and ' + g.members[1].name
        : g.item.name + ' and ' + (g.members.length - 1) + ' more';
      return {
        key: 'cluster:' + g.item.id, kind: 'cluster', id: g.item.id, lat: g.item.lat, lng: g.item.lng,
        name: name, full: name, count: sum('count'), hiddenCount: sum('hiddenCount'),
        away: g.members.every(function (m) { return m.away; }), pinned: false,
        focus: g.members.some(function (m) { return m.focus; }), members: g.members,
      };
    });
  }

  function markHTML(item) {
    var selected = selectedJob();
    var teardrop = item.pinned && item.kind === 'town';
    var total = item.count + item.hiddenCount;
    var say = item.full + ', ' + SJ.plural(total, 'role') + (item.hiddenCount && item.count ? ', ' + item.hiddenCount + ' outside your filters' : '')
      + (item.hiddenCount && !item.count ? ', outside your filters' : '');
    if (teardrop) {
      var others = Math.max(0, total - 1);
      return '<button type="button" class="js-mk__hit js-mk__hit--pin" aria-label="' + esc(selected.title + ', ' + selected.employer + ', ' + item.full) + '">'
        + TEARDROP + '</button>'
        + '<span class="js-mk__tag js-mk__tag--pin"><span class="js-mk__name">' + esc(item.full) + '</span>'
        + '<span class="js-mk__who">' + esc(selected.employer) + '</span>'
        + (others > 0 ? '<span class="js-mk__who">and ' + SJ.plural(others, 'more role') + ' here</span>' : '')
        + '</span>';
    }
    var shown = item.count || item.hiddenCount;
    return '<button type="button" class="js-mk__hit" aria-label="' + esc(say) + '"><span class="js-mk__disc">' + shown + '</span></button>'
      + '<span class="js-mk__tag"><span class="js-mk__name">' + esc(item.name) + '</span>'
      + (item.count && item.hiddenCount ? '<span class="js-mk__more">' + item.hiddenCount + ' more outside your filters</span>' : '')
      + '</span>';
  }

  function build() {
    if (!map) return;
    layer.clearLayers();
    marks = [];
    items().forEach(function (item) {
      var cls = 'js-mk js-mk--' + (item.kind === 'cluster' ? 'town js-mk--cluster' : item.kind)
        + (item.away && !item.pinned ? ' is-away' : '')
        + (!item.count && item.hiddenCount && !item.pinned ? ' is-hidden' : '')
        + (item.pinned ? ' is-pinned' : '')
        + (item.focus ? ' is-focus' : '');
      var marker = L.marker([item.lat, item.lng], {
        icon: L.divIcon({ className: cls, html: markHTML(item), iconSize: [0, 0] }),
        keyboard: false,
        zIndexOffset: item.pinned ? 2000 : item.focus ? 1500 : item.count * 10 + (item.away ? 0 : 400),
      }).addTo(layer);
      var el = marker.getElement();
      el.setAttribute('data-key', item.key);
      el.addEventListener('click', function (event) {
        if (!event.target.closest('.js-mk__hit, .js-mk__tag')) return;
        event.stopPropagation();
        if (item.pinned && item.kind === 'town') handlers.onPin(view.selectedId);
        else if (item.kind === 'cluster') handlers.onTowns(item.members.map(function (m) { return m.id; }));
        else if (item.kind === 'place') handlers.onPlace(item.id);
        else handlers.onTown(item.id);
      });
      el.addEventListener('mouseenter', function () { el.classList.add('is-hover'); });
      el.addEventListener('mouseleave', function () { el.classList.remove('is-hover'); });
      marks.push({ item: item, el: el, marker: marker });
    });
    place();
  }

  function overlap(a, b) {
    var w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
    var h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
    return w > 0 && h > 0 ? w * h : 0;
  }

  function boxOf(el, origin) {
    var r = el.getBoundingClientRect();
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
    var size = map.getSize();
    var origin = map.getContainer().getBoundingClientRect();
    var inside = { x: 6, y: 6 + view.reserve.top, w: size.x - 12, h: size.y - 12 - view.reserve.top - view.reserve.bottom };
    /* With a role open beside the map, names keep out from under it. The marks
       themselves do not move. */
    inside.x += view.cover.left;
    inside.w -= view.cover.left;
    var fixed = [];
    var zoom = map.getContainer().querySelector('.leaflet-control-zoom');
    if (zoom) fixed.push(boxOf(zoom, origin));
    (view.reserve.rects || []).forEach(function (r) { fixed.push(r); });

    var entries = marks.map(function (m) {
      m.el.classList.remove('is-bare');
      m.el.style.display = '';
      return { m: m, pt: map.latLngToContainerPoint([m.item.lat, m.item.lng]), tag: m.el.querySelector('.js-mk__tag') };
    });
    var bodies = entries.map(function (e) {
      var pin = e.m.item.pinned && e.m.item.kind === 'town';
      return pin ? { x: e.pt.x - 15, y: e.pt.y - 38, w: 30, h: 38, owner: e } : { x: e.pt.x - 14, y: e.pt.y - 14, w: 28, h: 28, owner: e };
    });
    var placed = [];

    var rank = function (item) {
      return (item.pinned ? 1e6 : 0) + (item.count ? 1e3 : 0) + item.count + item.hiddenCount;
    };
    entries.sort(function (a, b) { return rank(b.m.item) - rank(a.m.item) || b.m.item.lat - a.m.item.lat; });

    entries.forEach(function (e) {
      var item = e.m.item;
      var must = item.pinned || item.focus;
      if (e.pt.x < -10 || e.pt.x > size.x + 10 || e.pt.y < -10 || e.pt.y > size.y + 10) {
        e.m.el.style.display = 'none';
        return;
      }
      var w = e.tag.offsetWidth;
      var h = e.tag.offsetHeight;
      var pin = item.pinned && item.kind === 'town';
      if (view.cover.left && e.pt.x < view.cover.left + 14) {
        e.m.el.classList.add('is-bare');
        e.tag.style.left = '16px';
        e.tag.style.top = (-h / 2) + 'px';
        return;
      }
      var cy = pin ? e.pt.y - 22 : e.pt.y;
      var r = pin ? 17 : 15;
      var top = pin ? e.pt.y - 40 : e.pt.y - 15;
      var bottom = pin ? e.pt.y + 3 : e.pt.y + 15;
      var spots = [
        [e.pt.x + r + 3, cy - h / 2],
        [e.pt.x - r - 3 - w, cy - h / 2],
        [e.pt.x - w / 2, top - 4 - h],
        [e.pt.x - w / 2, bottom + 4],
        [e.pt.x + r - 2, top - h + 6],
        [e.pt.x - r + 2 - w, top - h + 6],
        [e.pt.x + r - 2, bottom - 6],
        [e.pt.x - r + 2 - w, bottom - 6],
      ];
      var best = null;
      spots.forEach(function (spot, order) {
        var rect = { x: spot[0] - 2, y: spot[1] - 2, w: w + 4, h: h + 4 };
        /* A name cut off by the edge is worse than one that touches a neighbour. */
        var clash = (rect.w * rect.h - overlap(rect, inside)) * 6;
        fixed.forEach(function (f) { clash += overlap(rect, f); });
        placed.forEach(function (p) { clash += overlap(rect, p); });
        bodies.forEach(function (b) { if (b.owner !== e) clash += overlap(rect, halo(b)) * 2; });
        var cost = clash * 10 + order;
        if (!best || cost < best.cost) best = { rect: rect, cost: cost, clash: clash };
      });

      if (best.clash > 0.05 * w * h && !must) {
        e.m.el.classList.add('is-bare');
        best = { rect: { x: e.pt.x + r + 1, y: cy - h / 2 - 2, w: w + 4, h: h + 4 } };
      } else {
        placed.push(best.rect);
      }
      e.tag.style.left = (best.rect.x + 2 - e.pt.x) + 'px';
      e.tag.style.top = (best.rect.y + 2 - e.pt.y) + 'px';
    });
  }

  function fit() {
    var pts = view.frame.map(function (job) { return [job.lat, job.lng]; });
    var selected = selectedJob();
    if (selected && view.fitSelected) pts.push([selected.lat, selected.lng]);
    var spread = pts.some(function (p) { return p[0] !== pts[0][0] || p[1] !== pts[0][1]; });
    if (!spread) {
      var centre = pts[0] || [view.where.lat, view.where.lng];
      map.setView(centre, view.where.kind === 'nation' ? 4 : Math.min(view.where.zoom || 9, 10), { animate: false });
      return;
    }
    var side = map.getSize().x < 480 ? 40 : 90;
    map.fitBounds(L.latLngBounds(pts), {
      paddingTopLeft: [side, 60 + view.cover.top],
      paddingBottomRight: [side + 20, 50 + view.cover.bottom],
      maxZoom: view.where.kind === 'place' ? view.where.zoom + 0.5 : 10,
      animate: false,
    });
  }

  /* The one move the map makes without being asked: when a role is opened and
     its pin would be off screen or under the role, just far enough to show it. */
  function showPin() {
    var pin = pinLatLng();
    if (!pin) return;
    var pt = map.latLngToContainerPoint(pin);
    var size = map.getSize();
    var left = view.cover.left + 44;
    var right = size.x - 44;
    var top = view.cover.top + 62;
    var bottom = size.y - view.cover.bottom - 24;
    var dx = pt.x < left ? pt.x - left : pt.x > right ? pt.x - right : 0;
    var dy = pt.y < top ? pt.y - top : pt.y > bottom ? pt.y - bottom : 0;
    if (dx || dy) map.panBy([dx, dy], { animate: false });
  }

  function render(next, refit, reveal) {
    view = next;
    if (!map) return;
    map.invalidateSize({ animate: false });
    if (refit) fit();
    build();
    if (reveal) showPin();
    var pin = pinLatLng();
    if (pin && refit && view.fitSelected && pinInView() !== true) {
      map.panInside(pin, {
        paddingTopLeft: [110, 110 + view.cover.top], paddingBottomRight: [110, 70 + view.cover.bottom], animate: false,
      });
      build();
    }
  }

  /* true when the mark that carries the selected role is drawn inside the map
     and clear of whatever covers its edges; null when no role is selected. */
  function pinInView() {
    if (!map || !selectedJob()) return null;
    var el = map.getContainer().querySelector('.js-mk.is-pinned .js-mk__hit');
    if (!el || el.offsetParent === null) return false;
    var box = map.getContainer().getBoundingClientRect();
    var rect = el.getBoundingClientRect();
    var cx = rect.left + rect.width / 2;
    var cy = rect.top + rect.height / 2;
    return cx >= box.left + 4 + view.cover.left && cx <= box.right - 4 && cy >= box.top + view.cover.top
      && cy <= box.bottom - view.cover.bottom;
  }

  function pinKind() {
    if (!map) return null;
    var el = map.getContainer().querySelector('.js-mk.is-pinned');
    return el ? (el.classList.contains('js-mk--town') ? 'town' : 'place') : null;
  }

  function count(selector) {
    return map ? [].filter.call(map.getContainer().querySelectorAll(selector), function (el) { return el.style.display !== 'none'; }).length : 0;
  }

  window.SJMap = {
    ensure: ensure,
    render: render,
    pinInView: pinInView,
    pinKind: pinKind,
    count: count,
    level: function () { return map ? levelFor(map.getZoom()) : null; },
    zoom: function () { return map ? map.getZoom() : null; },
    /* The point drawn at the middle of the map, not the centre last asked for:
       Leaflet rounds a fitted view to whole pixels and forgets the request. */
    centre: function () {
      if (!map) return null;
      var c = map.containerPointToLatLng(map.getSize().divideBy(2));
      return [Math.round(c.lat * 1e5) / 1e5, Math.round(c.lng * 1e5) / 1e5];
    },
    spots: function () {
      if (!map) return [];
      var box = map.getContainer().getBoundingClientRect();
      return [].filter.call(map.getContainer().querySelectorAll('.js-mk'), function (el) { return el.style.display !== 'none'; })
        .map(function (el) {
          var r = el.getBoundingClientRect();
          return el.getAttribute('data-key') + '@' + Math.round(r.left - box.left) + ',' + Math.round(r.top - box.top);
        }).sort();
    },
    keys: function (selector) {
      if (!map) return [];
      return [].filter.call(map.getContainer().querySelectorAll(selector || '.js-mk'), function (el) { return el.style.display !== 'none'; })
        .map(function (el) { return el.getAttribute('data-key'); }).sort();
    },
    zoomIn: function () { if (map) map.zoomIn(1, { animate: false }); },
  };
}());
