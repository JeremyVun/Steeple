// The board's data: the listed roles as the screens read them, the towns they
// are in, and the places a person can look at. This is the one module that
// knows the wire's field names; everything after it reads the shape made by
// `fromWire`.

import * as jobsApi from './jobsApi.js';
import { INSTITUTIONS } from './institutions.js';
import { km, slug } from './vocab.js';

export const REGION_ID = 'va-dc-md';

// The region is not in the API's `areas` (docs/contracts/jobs.md, Areas).
export const REGION = {
  id: REGION_ID, name: 'Virginia, DC and Maryland', lat: 38, lng: -77.9, zoom: 7, states: ['VA', 'DC', 'MD'],
  // What the map shows while the board has no role to fit to: Roanoke to the Eastern Shore.
  bounds: [[36.6, -80.2], [39.7, -75.3]],
};

export const NATION = { kind: 'nation', id: 'us', label: 'United States', lat: 39.5, lng: -96.5, zoom: 4 };
export const NEAR_KM = 50;

/** @type {{jobs:object[], places:object[], placeById:Record<string,object>, towns:Record<string,object>, totalCount:number, status:'loading'|'ready'|'failed'}} */
export const board = { jobs: [], places: [REGION], placeById: { [REGION_ID]: REGION }, towns: {}, totalCount: 0, status: 'loading' };

let jobIndex = {};

const NEW_YORK_DAY = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
});

function postedDay(instant) {
  const at = Date.parse(instant);
  return Number.isFinite(at) ? NEW_YORK_DAY.format(new Date(at)) : null;
}

/**
 * A wire `JobSummary` or `JobDetail` as the screens read it. `id` is the slug:
 * the public reads carry no other identifier.
 */
export function fromWire(row) {
  const place = row.place;
  const employer = row.employer ?? {};
  const job = {
    id: row.slug,
    title: row.title,
    employer: employer.name ?? '',
    employerType: employer.kind ?? null,
    tradition: employer.tradition ?? null,
    roleType: row.roleType,
    employment: row.employment,
    hoursNote: row.hoursNote ?? null,
    hoursPerWeek: row.hoursPerWeek ?? null,
    city: place?.town ?? null,
    state: place?.state ?? null,
    // The town's centre, which the town's mark, its counts and "near" go by, wherever in the town the role is.
    lat: place?.townLat ?? place?.lat ?? null,
    lng: place?.townLng ?? place?.lng ?? null,
    addressLine: place?.addressLine ?? null,
    postcode: place?.postcode ?? null,
    // The role's own point, when it has a street address.
    at: place?.addressLine && place.lat != null && place.lng != null ? { lat: place.lat, lng: place.lng } : null,
    area: place?.areaKey ?? null,
    // A remote role is never on the map, even when it names a head-office town.
    noFixedPlace: row.isRemote === true || !place,
    pay: row.pay ?? null,
    housing: row.housing ?? null,
    closingDate: row.closingDate ?? null,
    openUntilFilled: row.noClosingDate === true,
    postedDate: postedDay(row.publishedAtUtc),
  };
  if (row.summary !== undefined) {
    Object.assign(job, {
      full: true,
      summary: row.summary,
      aboutEmployer: employer.about ?? null,
      website: employer.website ?? null,
      extra: row.extra ?? {},
    });
  }
  return job;
}

// The API states a radius where the prototype stated a zoom; the zoom only caps
// how far the map goes in when a place is chosen in the Where box.
function zoomFor(radiusKm) {
  if (radiusKm >= 70) return 8;
  return radiusKm >= 60 ? 9 : 10;
}

export function townKey(job) {
  return slug(job.city + ' ' + job.state);
}

function index() {
  jobIndex = {};
  board.towns = {};
  board.jobs.forEach((job, i) => {
    jobIndex[job.id] = i;
    if (job.noFixedPlace) return;
    const key = townKey(job);
    if (!board.towns[key]) {
      board.towns[key] = { key, name: job.city, state: job.state, lat: job.lat, lng: job.lng, area: job.area };
    }
  });
}

function take(answer) {
  const areas = (answer.areas ?? []).map((a) => ({
    id: a.key, name: a.name, lat: a.lat, lng: a.lng, zoom: zoomFor(a.radiusKm), states: a.states ?? [],
  }));
  board.places = areas.concat([REGION]);
  board.placeById = {};
  board.places.forEach((p) => { board.placeById[p.id] = p; });
  board.jobs = (answer.items ?? []).map(fromWire);
  board.totalCount = answer.totalCount ?? board.jobs.length;
  gone.clear();
  index();
}

/** Read the board. Resolves either way; `board.status` says which. */
export async function load() {
  board.status = 'loading';
  try {
    take(await jobsApi.getJobs());
    board.status = 'ready';
  } catch {
    board.status = 'failed';
  }
  return board.status;
}

/** Read the board again after a role was published, changed or closed. What is shown stays until the answer arrives. */
export async function refresh() {
  try {
    take(await jobsApi.getJobs());
    board.status = 'ready';
  } catch { /* the board as it was is still a board */ }
}

export function jobById(id) {
  return id == null ? undefined : board.jobs[jobIndex[id]];
}

export function indexOf(job) {
  return jobIndex[job.id];
}

const details = new Map();
const detailFailures = new Set();
const detailRequests = new Map();
/* Roles the board holds that the API has since said are not listed. */
const gone = new Set();

/** A role on the board that the API has just refused as not listed: it says so while it is open, and leaves the board after. */
export function markGone(id) {
  details.set(id, null);
  detailFailures.delete(id);
  if (jobIndex[id] !== undefined) gone.add(id);
}

/** Take the roles marked gone off the board, all but the one on screen. True when any left. */
export function dropGone(onScreen) {
  const out = [...gone].filter((id) => id !== onScreen);
  if (!out.length) return false;
  out.forEach((id) => gone.delete(id));
  const before = board.jobs.length;
  board.jobs = board.jobs.filter((job) => !out.includes(job.id));
  board.totalCount -= before - board.jobs.length;
  index();
  return true;
}

/**
 * One role in full. A role already read is answered from memory; a role that is
 * not listed resolves null; a request that fails resolves undefined and may be
 * asked again.
 */
export function loadDetail(id) {
  if (details.has(id)) return Promise.resolve(details.get(id));
  if (detailRequests.has(id)) return detailRequests.get(id);
  detailFailures.delete(id);
  const request = jobsApi.getJob(id)
    .then((row) => {
      const job = row ? fromWire(row) : null;
      if (job) details.set(id, job); else markGone(id);
      return job;
    })
    .catch(() => {
      detailFailures.add(id);
      return undefined;
    })
    .finally(() => { detailRequests.delete(id); });
  detailRequests.set(id, request);
  return request;
}

/** The role in full when it has been read, null when it is not listed. */
export function detailOf(id) {
  return details.get(id);
}

/** @returns {'ready'|'missing'|'failed'|'loading'} */
export function detailState(id) {
  if (details.has(id)) return details.get(id) ? 'ready' : 'missing';
  return detailFailures.has(id) ? 'failed' : 'loading';
}

/** A role that changed: its text is read again the next time it is opened. */
export function forgetDetail(id) {
  details.delete(id);
  detailFailures.delete(id);
}

/** A role the page was handed with its document (the API-rendered role page). */
export function keepDetail(row) {
  const job = fromWire(row);
  details.set(job.id, job);
  return job;
}

/** A listed role the board's own answer did not carry (past the 500-row cap). */
export function addJob(job) {
  if (jobById(job.id)) return;
  board.jobs.push(job);
  index();
}

export function inRegion(state) {
  return REGION.states.indexOf(state) !== -1;
}

/* ── Where: the whole country, a named place, one town, or "near" a town, a
      seminary or a college. The same object is the page heading, a mark on the
      map and an address in the URL. ── */

export function wherePlace(id) {
  const p = board.placeById[id] || REGION;
  return { kind: 'place', id: p.id, label: p.name, lat: p.lat, lng: p.lng, zoom: p.zoom, bounds: p.bounds };
}

export function whereTown(key) {
  const t = board.towns[key];
  return { kind: 'town', id: 'town:' + key, townKey: key, label: t.name + ', ' + t.state, lat: t.lat, lng: t.lng, zoom: 10 };
}

/* Towns drawn as one mark on the map, pressed together. */
export function whereTowns(keys) {
  const towns = keys.map((key) => board.towns[key]);
  const names = towns.map((t) => t.name);
  const label = names.length === 2 ? names.join(' and ')
    : names.length === 3 ? names[0] + ', ' + names[1] + ' and ' + names[2]
      : names[0] + ' and ' + (names.length - 1) + ' more towns';
  return { kind: 'towns', id: 'towns:' + keys.join(','), townKeys: keys, label, lat: towns[0].lat, lng: towns[0].lng, zoom: 10 };
}

/* around: the role this 'near' was asked from. With it set, the map and the
   list also show nearby roles the filters hide, told apart. */
export function whereNearTown(key, around) {
  const t = board.towns[key];
  return {
    kind: 'near', id: 'near:town:' + key, townKey: key, label: 'Near ' + t.name + ', ' + t.state,
    lat: t.lat, lng: t.lng, zoom: 10, around: around || null,
  };
}

export function whereInstitution(name) {
  const inst = INSTITUTIONS.filter((i) => slug(i.name) === slug(name))[0];
  return {
    kind: 'near', id: 'near:inst:' + slug(inst.name), label: 'Near ' + inst.name, lat: inst.lat, lng: inst.lng,
    zoom: 10, state: inst.state, around: null,
  };
}

/* A town the API found for text the page could not match. Its point and name
   are in the id, so the address loads again without asking. */
export function whereNearPoint(place) {
  const lat = Math.round(place.lat * 1e4) / 1e4;
  const lng = Math.round(place.lng * 1e4) / 1e4;
  return {
    kind: 'near', id: 'near:at:' + lat + ',' + lng + ':' + place.town + ', ' + place.state,
    label: 'Near ' + place.town + ', ' + place.state, lat, lng, zoom: 10, state: place.state, around: null,
  };
}

export function whereById(id, around) {
  if (!id || id === REGION_ID) return wherePlace(REGION_ID);
  if (id === 'us') return NATION;
  if (board.placeById[id]) return wherePlace(id);
  let m = /^town:(.+)$/.exec(id);
  if (m && board.towns[m[1]]) return whereTown(m[1]);
  m = /^towns:(.+)$/.exec(id);
  if (m) {
    const keys = m[1].split(',').filter((key) => board.towns[key]);
    if (keys.length > 1) return whereTowns(keys);
    if (keys.length) return whereTown(keys[0]);
  }
  m = /^near:town:(.+)$/.exec(id);
  if (m && board.towns[m[1]]) return whereNearTown(m[1], around);
  m = /^near:inst:(.+)$/.exec(id);
  if (m) {
    const inst = INSTITUTIONS.filter((i) => slug(i.name) === m[1])[0];
    if (inst) return whereInstitution(inst.name);
  }
  m = /^near:at:(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?):(.{1,120}), ([A-Z]{2})$/.exec(id);
  if (m) return whereNearPoint({ lat: Number(m[1]), lng: Number(m[2]), town: m[3], state: m[4] });
  return wherePlace(REGION_ID);
}

export function inWhere(job, where) {
  if (job.noFixedPlace) return false;
  if (where.kind === 'nation') return true;
  if (where.kind === 'near') return km(where, job) <= NEAR_KM;
  if (where.kind === 'town') return townKey(job) === where.townKey;
  if (where.kind === 'towns') return where.townKeys.indexOf(townKey(job)) !== -1;
  if (where.id === REGION_ID) return inRegion(job.state);
  return job.area === where.id;
}

/* One step out: a town's area, an area's region, the region's country. */
export function parentOf(where) {
  if (where.kind === 'nation') return null;
  if (where.kind === 'town' || where.kind === 'towns') {
    const towns = (where.townKeys || [where.townKey]).map((key) => board.towns[key]);
    const area = towns[0].area;
    const together = towns.every((t) => t.area === area);
    if (together && area && area !== REGION_ID) return wherePlace(area);
    return towns.every((t) => inRegion(t.state)) ? wherePlace(REGION_ID) : NATION;
  }
  if (where.kind === 'near') {
    const st = where.townKey ? board.towns[where.townKey].state : where.state;
    return inRegion(st) ? wherePlace(REGION_ID) : NATION;
  }
  if (where.id === REGION_ID) return NATION;
  const p = board.placeById[where.id];
  return p.states.every(inRegion) ? wherePlace(REGION_ID) : NATION;
}

/* "in the Lynchburg area", "in Hampton Roads", "near Liberty University". */
export function inPhrase(where) {
  if (where.kind === 'near') return 'near ' + where.label.replace(/^Near /, '');
  if (where.kind === 'nation') return 'in the United States';
  return (/ area$/.test(where.label) ? 'in the ' : 'in ') + where.label;
}

export function theName(where) {
  if (where.kind === 'nation') return 'the United States';
  return (/ area$/.test(where.label) ? 'the ' : '') + where.label;
}
