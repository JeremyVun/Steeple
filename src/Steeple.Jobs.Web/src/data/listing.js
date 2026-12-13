// Filters, the order of the list and its sections, and what the Where box
// offers. All of it works on what GET /jobs returned; nothing here asks the API.

import {
  NATION, REGION, REGION_ID, board, inRegion, inWhere, indexOf, parentOf, townKey, whereById,
  whereInstitution, whereNearTown, wherePlace,
} from './board.js';
import { INSTITUTIONS } from './institutions.js';
import {
  EMPLOYER_LABELS, GRADE_LABELS, GRADE_TYPES, HOURS_LABELS, ROLE_LABELS, SCHOOL_TYPES, km, labelOf, plural,
} from './vocab.js';

const PASTOR_TYPES = ['seniorPastor', 'associatePastor'];

export function emptyFilters() {
  return { role: [], employer: [], grades: [], hours: [], pay: false, housing: false, tradition: '', query: '' };
}

/* "Interim pastor" is a role a seeker names: a pastor's post held for a term.
   The employment group keeps "Interim" for any interim role. */
function matchesRole(job, key) {
  if (key === 'interimPastor') {
    return job.roleType === 'interimPastor' || (job.employment === 'interim' && PASTOR_TYPES.indexOf(job.roleType) !== -1);
  }
  return job.roleType === key;
}

function matchesEmployer(job, key, grades) {
  if (key !== 'school') return job.employerType === key;
  if (SCHOOL_TYPES.indexOf(job.employerType) === -1) return false;
  if (!grades.length) return true;
  return grades.some((g) => GRADE_TYPES[g].indexOf(job.employerType) !== -1);
}

const searchWords = (value) => value.normalize('NFD').toLowerCase()
  .replace(/[\p{M}’']/gu, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

export function matches(job, f) {
  if (f.query) {
    const words = searchWords(job.title + ' ' + job.employer);
    if (!searchWords(f.query).split(' ').every((term) => words.includes(term))) return false;
  }
  if (f.role.length && !f.role.some((k) => matchesRole(job, k))) return false;
  if (f.employer.length && !f.employer.some((k) => matchesEmployer(job, k, f.grades))) return false;
  if (f.hours.length && f.hours.indexOf(job.employment) === -1) return false;
  if (f.pay && !job.pay) return false;
  if (f.housing && !job.housing) return false;
  if (f.tradition && job.tradition !== f.tradition) return false;
  return true;
}

export function filterCount(f) {
  return f.role.length + f.employer.length + f.hours.length + (f.pay ? 1 : 0) + (f.housing ? 1 : 0)
    + (f.tradition ? 1 : 0);
}

/* [group, key, label] for each filter that is on. */
export function activeFilters(f) {
  const out = [];
  f.role.forEach((k) => { out.push(['role', k, labelOf(ROLE_LABELS, k)]); });
  f.hours.forEach((k) => { out.push(['hours', k, labelOf(HOURS_LABELS, k)]); });
  f.employer.forEach((k) => {
    let label = labelOf(EMPLOYER_LABELS, k);
    if (k === 'school' && f.grades.length === 1) label += ', ' + labelOf(GRADE_LABELS, f.grades[0]);
    out.push(['employer', k, label]);
  });
  if (f.pay) out.push(['pay', '', 'Pay stated']);
  if (f.housing) out.push(['housing', '', 'Housing provided']);
  if (f.tradition) out.push(['tradition', '', f.tradition]);
  return out;
}

/* Newest first; on the same day a role that states pay goes ahead of one that
   does not. */
export function byNewest(a, b) {
  const da = a.postedDate || '';
  const db = b.postedDate || '';
  if (da !== db) return da < db ? 1 : -1;
  if (!!a.pay !== !!b.pay) return a.pay ? -1 : 1;
  return indexOf(a) - indexOf(b);
}

export function byNearest(point) {
  return (a, b) => {
    const d = km(point, a) - km(point, b);
    return d !== 0 ? d : byNewest(a, b);
  };
}

export function placed(filters) {
  return board.jobs.filter((job) => !job.noFixedPlace && matches(job, filters));
}

export function countIn(where, filters) {
  return placed(filters).filter((job) => inWhere(job, where)).length;
}

/* The nearest named places, or towns, that do have matching roles. */
export function nearestPlaces(where, filters, limit) {
  const counts = {};
  const siblings = where.kind === 'town' || where.kind === 'towns';
  const parent = siblings ? parentOf(where) : null;
  placed(filters).forEach((job) => {
    if (inWhere(job, where)) return;
    if (siblings) {
      if (!inWhere(job, parent)) return;
      const key = 'town:' + townKey(job);
      counts[key] = (counts[key] || 0) + 1;
      return;
    }
    const id = !job.area || job.area === REGION_ID ? 'town:' + townKey(job) : job.area;
    counts[id] = (counts[id] || 0) + 1;
  });
  return Object.keys(counts)
    .map((id) => ({ where: whereById(id), count: counts[id] }))
    .sort((a, b) => km(where, a.where) - km(where, b.where))
    .slice(0, limit);
}

/* The list as sections. A region is grouped by area under slim bands; inside
   one area, one town or a "near", the list is flat. */
export function listModel(where, filters) {
  const hit = placed(filters);
  const here = hit.filter((job) => inWhere(job, where));
  const remote = board.jobs.filter((job) => job.noFixedPlace && matches(job, filters)).sort(byNewest);
  const sections = [];
  let hidden = [];

  if (where.kind === 'nation') {
    const home = here.filter((job) => inRegion(job.state)).sort(byNewest);
    const rest = here.filter((job) => !inRegion(job.state)).sort(byNearest(REGION));
    if (home.length) sections.push({ kind: 'band', where: wherePlace(REGION_ID), label: REGION.name, jobs: home });
    if (rest.length) sections.push({ kind: 'band', where: null, label: 'Elsewhere in the United States', jobs: rest });
  } else if (where.kind === 'place' && where.id === REGION_ID) {
    const byArea = {};
    here.forEach((job) => {
      const id = job.area || REGION_ID;
      (byArea[id] = byArea[id] || []).push(job);
    });
    const order = (id) => board.places.indexOf(board.placeById[id]);
    Object.keys(byArea)
      .sort((a, b) => {
        if ((a === REGION_ID) !== (b === REGION_ID)) return a === REGION_ID ? 1 : -1;
        return byArea[b].length - byArea[a].length || order(a) - order(b);
      })
      .forEach((id) => {
        const known = id !== REGION_ID && board.placeById[id];
        sections.push({
          kind: 'band', where: known ? wherePlace(id) : null,
          label: known ? board.placeById[id].name : 'Elsewhere in Virginia and Maryland',
          jobs: byArea[id].sort(byNewest),
        });
      });
    const away = hit.filter((job) => !inWhere(job, where)).sort(byNearest(REGION));
    if (away.length) sections.push({ kind: 'band', where: NATION, label: 'Elsewhere in the United States', jobs: away, away: true });
  } else {
    here.sort(where.kind === 'near' ? byNearest(where) : byNewest);
    if (here.length) sections.push({ kind: 'flat', jobs: here });
    if (where.around) {
      hidden = board.jobs.filter((job) => !job.noFixedPlace && !matches(job, filters) && inWhere(job, where))
        .sort(byNearest(where));
    }
  }

  return { here, sections, hidden, remote, total: hit.length + remote.length };
}

export function traditions() {
  const counts = {};
  board.jobs.forEach((job) => { if (job.tradition) counts[job.tradition] = (counts[job.tradition] || 0) + 1; });
  return Object.keys(counts).sort((a, b) => counts[b] - counts[a] || (a < b ? -1 : 1));
}

/* "Richmond area" says all that "Richmond, VA" would: an area named from the
   town's name that holds every role near the town stands for it. */
function areaCovering(town, key) {
  const name = town.name.toLowerCase();
  const near = board.jobs.filter((job) => inWhere(job, whereNearTown(key)));
  return board.places.find((p) => p.id !== REGION_ID && p.name.toLowerCase().indexOf(name) === 0
    && near.every((job) => inWhere(job, wherePlace(p.id)))) ?? null;
}

const plain = (text) => text.toLowerCase().replace(/,/g, ' ').replace(/\s+/g, ' ').trim();

/* What the Where box offers for the text typed: every place that has roles,
   whatever the filters, with its count under them. Text that matches no place
   on the page gets one offer to look the town up (GET /jobs/where). */
export function suggestions(query, filters) {
  const q = query.trim().toLowerCase();
  const out = [];
  const all = emptyFilters();
  const roles = (n) => (n ? plural(n, 'role') : 'No roles');
  const hit = (text) => {
    const t = text.toLowerCase();
    return t.indexOf(q) === 0 || t.indexOf(' ' + q) !== -1;
  };
  let named = false;
  const offer = (where, name, note = roles) => {
    named = true;
    if (countIn(where, all)) out.push({ where, name, note: note(countIn(where, filters)) });
  };
  const placed = new Set();
  const place = (p) => {
    if (placed.has(p.id)) return;
    placed.add(p.id);
    offer(wherePlace(p.id), p.name);
  };
  const nation = () => offer(NATION, 'Anywhere in the United States');

  if (!q) {
    nation();
    board.places.map((p) => ({ p, n: countIn(wherePlace(p.id), filters) }))
      .filter((r) => r.n > 1)
      .sort((a, b) => b.n - a.n)
      .forEach((r) => { place(r.p); });
    return out;
  }

  if (hit('anywhere') || hit('united states') || hit('usa')) nation();
  if (/^(rem|work from|from home|home$|no fixed)/.test(q)) {
    named = true;
    const remote = board.jobs.filter((job) => job.noFixedPlace);
    if (remote.length) out.push({ remote: true, name: 'Remote roles', note: roles(remote.filter((job) => matches(job, filters)).length) });
  }
  board.places.forEach((p) => {
    if (hit(p.name) || p.states.some((s) => s.toLowerCase() === q)) place(p);
  });
  // A town is found as the site writes it too: "Arlington, VA", "arlington va".
  const typed = plain(query);
  Object.keys(board.towns).forEach((key) => {
    const t = board.towns[key];
    const byName = hit(t.name);
    if (!byName && plain(t.name + ' ' + t.state).indexOf(typed) !== 0) return;
    const area = areaCovering(t, key);
    if (!area) offer(whereNearTown(key), t.name + ', ' + t.state, (n) => roles(n) + ' nearby');
    else if (!byName) place(area);
  });
  INSTITUTIONS.forEach((inst) => {
    if (hit(inst.name)) {
      const where = whereInstitution(inst.name);
      offer(where, inst.name, () => inst.city + ', ' + inst.state);
    }
  });
  if (!named && q.length >= 2) out.push({ lookup: query.trim(), name: query.trim(), note: 'Find this town' });
  return out.slice(0, 8);
}
