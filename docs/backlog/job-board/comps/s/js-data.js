/* Round 3 synthesis: labels, derived views of data.js, the two question lists
   and the declared fixtures. Nothing here adds a listing or changes a
   listing's value. */
(function () {
  'use strict';

  var JOBS = window.JOBS;
  var PLACES = window.PLACES;
  var INSTITUTIONS = window.INSTITUTIONS;

  /* The day the listings were read; the prototype's "today". */
  var TODAY = '2026-11-20';

  var PASTOR_TYPES = ['seniorPastor', 'associatePastor'];

  /* "Interim pastor" is a role a seeker names, so it is a Role chip: a pastor's
     post held for a term. The Hours group keeps "Interim" for any interim role. */
  var ROLE_LABELS = [
    ['seniorPastor', 'Senior pastor'],
    ['interimPastor', 'Interim pastor'],
    ['associatePastor', 'Associate pastor'],
    ['worship', 'Worship and music'],
    ['youth', 'Youth and students'],
    ['children', 'Children'],
    ['chaplain', 'Chaplain'],
    ['missions', 'Missions'],
    ['teacher', 'Teacher'],
    ['faculty', 'Faculty'],
    ['schoolLeader', 'School leadership'],
    ['administration', 'Administration'],
    ['operations', 'Operations'],
    ['communications', 'Communications'],
    ['other', 'Other'],
  ];

  var EMPLOYER_LABELS = [
    ['church', 'Churches'],
    ['denomination', 'Denominations'],
    ['seminaryCollege', 'Seminaries and colleges'],
    ['school', 'Christian schools'],
    ['missionBoard', 'Mission boards'],
    ['nonprofit', 'Faith-based non-profits'],
  ];

  var SCHOOL_TYPES = ['schoolK6', 'school712', 'schoolK12'];
  var GRADE_LABELS = [['k6', 'K–6'], ['712', '7–12']];
  var GRADE_TYPES = { k6: ['schoolK6', 'schoolK12'], 712: ['school712', 'schoolK12'] };

  var HOURS_LABELS = [
    ['fullTime', 'Full-time'],
    ['partTime', 'Part-time'],
    ['interim', 'Interim'],
    ['bivocational', 'Bivocational'],
  ];

  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August',
    'September', 'October', 'November', 'December'];

  function labelOf(pairs, key) {
    for (var i = 0; i < pairs.length; i += 1) if (pairs[i][0] === key) return pairs[i][1];
    return key;
  }

  function esc(text) {
    return String(text == null ? '' : text)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function slug(text) {
    return String(text).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  }

  function plural(n, one, many) { return n === 1 ? '1 ' + one : n + ' ' + (many || one + 's'); }

  function money(n) {
    var fixed = Number.isInteger(n) ? String(n) : n.toFixed(2);
    return '$' + fixed.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }

  var PERIOD = { year: 'a year', hour: 'an hour', month: 'a month' };

  function isFloor(pay) {
    return pay.max == null && /or higher|at least|minimum|from\b|\+/i.test(pay.text || '');
  }

  /* The list's short form: a yearly figure needs no unit, the others carry theirs. */
  function payShort(pay) {
    if (!pay) return null;
    var figure = pay.max == null ? money(pay.min) : money(pay.min) + '–' + money(pay.max);
    if (isFloor(pay)) figure = 'From ' + figure;
    return pay.period === 'year' ? figure : figure + ' ' + PERIOD[pay.period];
  }

  function payLong(pay) {
    if (!pay) return null;
    var figure = pay.max == null ? money(pay.min) : money(pay.min) + ' to ' + money(pay.max);
    if (isFloor(pay)) figure = 'From ' + figure;
    return figure + ' ' + PERIOD[pay.period];
  }

  /* The listing's own sentence about pay is shown only when it says more than
     the figures do. */
  function payQualifier(pay) {
    if (!pay || !pay.text) return null;
    var words = pay.text.toLowerCase()
      .replace(/[$\d.,*:;()\-–—/]+k?/g, ' ')
      .split(/\s+/)
      .filter(function (w) {
        return w && !/^(salary|range|annual|annually|per|year|hour|hourly|to|the|for|this|position|is|k)$/.test(w);
      });
    return words.length >= 3 ? pay.text : null;
  }

  /* US order: "December 10, 2026". */
  function dateLong(iso) {
    if (!iso) return null;
    var p = iso.split('-');
    return MONTHS[Number(p[1]) - 1] + ' ' + Number(p[2]) + ', ' + p[0];
  }

  function dateShort(iso) {
    if (!iso) return null;
    var p = iso.split('-');
    return MONTHS[Number(p[1]) - 1] + ' ' + Number(p[2]);
  }

  function km(a, b) {
    var rad = Math.PI / 180;
    var dLat = (b.lat - a.lat) * rad;
    var dLng = (b.lng - a.lng) * rad;
    var h = Math.sin(dLat / 2) * Math.sin(dLat / 2)
      + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return 12742 * Math.asin(Math.sqrt(h));
  }

  var jobIndex = {};
  JOBS.forEach(function (job, i) { jobIndex[job.id] = i; });
  function jobById(id) { return JOBS[jobIndex[id]]; }

  var placeById = {};
  PLACES.forEach(function (p) { placeById[p.id] = p; });

  var REGION_ID = 'va-dc-md';
  var REGION = placeById[REGION_ID];
  function inRegion(state) { return REGION.states.indexOf(state) !== -1; }

  function townKey(job) { return slug(job.city + ' ' + job.state); }

  var TOWNS = {};
  JOBS.forEach(function (job) {
    if (job.noFixedPlace) return;
    var key = townKey(job);
    if (!TOWNS[key]) {
      TOWNS[key] = { key: key, name: job.city, state: job.state, lat: job.lat, lng: job.lng, area: job.area };
    }
  });

  /* ── Where: the whole country, a named place, one town, or "near" a town or a
        seminary or college. The same object is the page heading, a mark on the
        map and an address in the URL. ── */

  var NATION = { kind: 'nation', id: 'us', label: 'United States', lat: 39.5, lng: -96.5, zoom: 4 };
  var NEAR_KM = 50;

  function wherePlace(id) {
    var p = placeById[id];
    return { kind: 'place', id: id, label: p.name, lat: p.lat, lng: p.lng, zoom: p.zoom };
  }

  function whereTown(key) {
    var t = TOWNS[key];
    return { kind: 'town', id: 'town:' + key, townKey: key, label: t.name + ', ' + t.state, lat: t.lat, lng: t.lng, zoom: 10 };
  }

  /* Towns drawn as one mark on the map, pressed together. */
  function whereTowns(keys) {
    var towns = keys.map(function (key) { return TOWNS[key]; });
    var names = towns.map(function (t) { return t.name; });
    var label = names.length === 2 ? names.join(' and ')
      : names.length === 3 ? names[0] + ', ' + names[1] + ' and ' + names[2]
        : names[0] + ' and ' + (names.length - 1) + ' more towns';
    return { kind: 'towns', id: 'towns:' + keys.join(','), townKeys: keys, label: label, lat: towns[0].lat, lng: towns[0].lng, zoom: 10 };
  }

  /* around: the role this 'near' was asked from. With it set, the map and the
     list also show nearby roles the filters hide, told apart. */
  function whereNearTown(key, around) {
    var t = TOWNS[key];
    return {
      kind: 'near', id: 'near:town:' + key, townKey: key, label: 'Near ' + t.name + ', ' + t.state,
      lat: t.lat, lng: t.lng, zoom: 10, around: around || null,
    };
  }

  function whereInstitution(name) {
    var inst = INSTITUTIONS.filter(function (i) { return slug(i.name) === slug(name); })[0];
    return {
      kind: 'near', id: 'near:inst:' + slug(inst.name), label: 'Near ' + inst.name, lat: inst.lat, lng: inst.lng,
      zoom: 10, state: inst.state, around: null,
    };
  }

  function whereById(id, around) {
    if (!id || id === REGION_ID) return wherePlace(REGION_ID);
    if (id === 'us') return NATION;
    if (placeById[id]) return wherePlace(id);
    var m = /^town:(.+)$/.exec(id);
    if (m && TOWNS[m[1]]) return whereTown(m[1]);
    m = /^towns:(.+)$/.exec(id);
    if (m) {
      var keys = m[1].split(',').filter(function (key) { return TOWNS[key]; });
      if (keys.length > 1) return whereTowns(keys);
      if (keys.length) return whereTown(keys[0]);
    }
    m = /^near:town:(.+)$/.exec(id);
    if (m && TOWNS[m[1]]) return whereNearTown(m[1], around);
    m = /^near:inst:(.+)$/.exec(id);
    if (m) {
      var inst = INSTITUTIONS.filter(function (i) { return slug(i.name) === m[1]; })[0];
      if (inst) return whereInstitution(inst.name);
    }
    return wherePlace(REGION_ID);
  }

  function inWhere(job, where) {
    if (job.noFixedPlace) return false;
    if (where.kind === 'nation') return true;
    if (where.kind === 'near') return km(where, job) <= NEAR_KM;
    if (where.kind === 'town') return townKey(job) === where.townKey;
    if (where.kind === 'towns') return where.townKeys.indexOf(townKey(job)) !== -1;
    if (where.id === REGION_ID) return inRegion(job.state);
    return job.area === where.id;
  }

  /* One step out: a town's area, an area's region, the region's country. */
  function parentOf(where) {
    if (where.kind === 'nation') return null;
    if (where.kind === 'town' || where.kind === 'towns') {
      var towns = (where.townKeys || [where.townKey]).map(function (key) { return TOWNS[key]; });
      var area = towns[0].area;
      var together = towns.every(function (t) { return t.area === area; });
      if (together && area && area !== REGION_ID) return wherePlace(area);
      return towns.every(function (t) { return inRegion(t.state); }) ? wherePlace(REGION_ID) : NATION;
    }
    if (where.kind === 'near') {
      var st = where.townKey ? TOWNS[where.townKey].state : where.state;
      return inRegion(st) ? wherePlace(REGION_ID) : NATION;
    }
    if (where.id === REGION_ID) return NATION;
    var p = placeById[where.id];
    return p.states.every(inRegion) ? wherePlace(REGION_ID) : NATION;
  }

  /* "in the Lynchburg area", "in Hampton Roads", "near Liberty University". */
  function inPhrase(where) {
    if (where.kind === 'near') return 'near ' + where.label.replace(/^Near /, '');
    if (where.kind === 'nation') return 'in the United States';
    return (/ area$/.test(where.label) ? 'in the ' : 'in ') + where.label;
  }

  function theName(where) {
    if (where.kind === 'nation') return 'the United States';
    return (/ area$/.test(where.label) ? 'the ' : '') + where.label;
  }

  /* ── filters ── */

  function emptyFilters() {
    return { role: [], employer: [], grades: [], hours: [], pay: false, housing: false, tradition: '' };
  }

  function matchesRole(job, key) {
    if (key === 'interimPastor') return job.employment === 'interim' && PASTOR_TYPES.indexOf(job.roleType) !== -1;
    return job.roleType === key;
  }

  function matchesEmployer(job, key, grades) {
    if (key !== 'school') return job.employerType === key;
    if (SCHOOL_TYPES.indexOf(job.employerType) === -1) return false;
    if (!grades.length) return true;
    return grades.some(function (g) { return GRADE_TYPES[g].indexOf(job.employerType) !== -1; });
  }

  function matches(job, f) {
    if (f.role.length && !f.role.some(function (k) { return matchesRole(job, k); })) return false;
    if (f.employer.length && !f.employer.some(function (k) { return matchesEmployer(job, k, f.grades); })) return false;
    if (f.hours.length && f.hours.indexOf(job.employment) === -1) return false;
    if (f.pay && !job.pay) return false;
    if (f.housing && !job.housing) return false;
    if (f.tradition && job.tradition !== f.tradition) return false;
    return true;
  }

  function filterCount(f) {
    return f.role.length + f.employer.length + f.hours.length + (f.pay ? 1 : 0) + (f.housing ? 1 : 0)
      + (f.tradition ? 1 : 0);
  }

  /* [group, key, label] for each filter that is on. */
  function activeFilters(f) {
    var out = [];
    f.role.forEach(function (k) { out.push(['role', k, labelOf(ROLE_LABELS, k)]); });
    f.hours.forEach(function (k) { out.push(['hours', k, labelOf(HOURS_LABELS, k)]); });
    f.employer.forEach(function (k) {
      var label = labelOf(EMPLOYER_LABELS, k);
      if (k === 'school' && f.grades.length === 1) label += ', ' + labelOf(GRADE_LABELS, f.grades[0]);
      out.push(['employer', k, label]);
    });
    if (f.pay) out.push(['pay', '', 'Pay stated']);
    if (f.housing) out.push(['housing', '', 'Housing offered']);
    if (f.tradition) out.push(['tradition', '', f.tradition]);
    return out;
  }

  /* ── order and grouping ── */

  /* Newest first; on the same day a role that states pay goes ahead of one that
     does not; undated listings last. */
  function byNewest(a, b) {
    var da = a.postedDate || '';
    var db = b.postedDate || '';
    if (da !== db) return da < db ? 1 : -1;
    if (!!a.pay !== !!b.pay) return a.pay ? -1 : 1;
    return jobIndex[a.id] - jobIndex[b.id];
  }

  function byNearest(point) {
    return function (a, b) {
      var d = km(point, a) - km(point, b);
      return d !== 0 ? d : byNewest(a, b);
    };
  }

  function placed(filters) {
    return JOBS.filter(function (job) { return !job.noFixedPlace && matches(job, filters); });
  }

  function countIn(where, filters) {
    return placed(filters).filter(function (job) { return inWhere(job, where); }).length;
  }

  /* The nearest named places, or towns, that do have matching roles. */
  function nearestPlaces(where, filters, limit) {
    var counts = {};
    var siblings = where.kind === 'town' || where.kind === 'towns';
    var parent = siblings ? parentOf(where) : null;
    placed(filters).forEach(function (job) {
      if (inWhere(job, where)) return;
      if (siblings) {
        if (!inWhere(job, parent)) return;
        var key = 'town:' + townKey(job);
        counts[key] = (counts[key] || 0) + 1;
        return;
      }
      var id = job.area === REGION_ID ? 'town:' + townKey(job) : job.area;
      counts[id] = (counts[id] || 0) + 1;
    });
    return Object.keys(counts)
      .map(function (id) { return { where: whereById(id), count: counts[id] }; })
      .sort(function (a, b) { return km(where, a.where) - km(where, b.where); })
      .slice(0, limit);
  }

  /* The list as sections. A region is grouped by area under slim bands; inside
     one area, one town or a "near", the list is flat. */
  function listModel(where, filters) {
    var hit = placed(filters);
    var here = hit.filter(function (job) { return inWhere(job, where); });
    var remote = JOBS.filter(function (job) { return job.noFixedPlace && matches(job, filters); }).sort(byNewest);
    var sections = [];
    var hidden = [];

    if (where.kind === 'nation') {
      var home = here.filter(function (job) { return inRegion(job.state); }).sort(byNewest);
      var rest = here.filter(function (job) { return !inRegion(job.state); }).sort(byNearest(REGION));
      if (home.length) sections.push({ kind: 'band', where: wherePlace(REGION_ID), label: REGION.name, jobs: home });
      if (rest.length) sections.push({ kind: 'band', where: null, label: 'Elsewhere in the United States', jobs: rest });
    } else if (where.kind === 'place' && where.id === REGION_ID) {
      var byArea = {};
      here.forEach(function (job) { (byArea[job.area] = byArea[job.area] || []).push(job); });
      Object.keys(byArea)
        .sort(function (a, b) {
          if ((a === REGION_ID) !== (b === REGION_ID)) return a === REGION_ID ? 1 : -1;
          return byArea[b].length - byArea[a].length || PLACES.indexOf(placeById[a]) - PLACES.indexOf(placeById[b]);
        })
        .forEach(function (id) {
          sections.push({
            kind: 'band', where: id === REGION_ID ? null : wherePlace(id),
            label: id === REGION_ID ? 'Elsewhere in Virginia and Maryland' : placeById[id].name,
            jobs: byArea[id].sort(byNewest),
          });
        });
      var away = hit.filter(function (job) { return !inWhere(job, where); }).sort(byNearest(REGION));
      if (away.length) sections.push({ kind: 'band', where: NATION, label: 'Elsewhere in the United States', jobs: away, away: true });
    } else {
      here.sort(where.kind === 'near' ? byNearest(where) : byNewest);
      if (here.length) sections.push({ kind: 'flat', jobs: here });
      if (where.around) {
        hidden = JOBS.filter(function (job) {
          return !job.noFixedPlace && !matches(job, filters) && inWhere(job, where);
        }).sort(byNearest(where));
      }
    }

    return { here: here, sections: sections, hidden: hidden, remote: remote, total: hit.length + remote.length };
  }

  function traditions() {
    var counts = {};
    JOBS.forEach(function (job) { if (job.tradition) counts[job.tradition] = (counts[job.tradition] || 0) + 1; });
    return Object.keys(counts).sort(function (a, b) { return counts[b] - counts[a] || (a < b ? -1 : 1); });
  }

  function suggestions(query) {
    var q = query.trim().toLowerCase();
    var out = [];
    var none = emptyFilters();
    var roles = function (n) { return plural(n, 'role'); };
    var hit = function (text) {
      var t = text.toLowerCase();
      return t.indexOf(q) === 0 || t.indexOf(' ' + q) !== -1;
    };
    var nation = { where: NATION, name: 'Anywhere in the United States', note: roles(countIn(NATION, none)) };

    if (!q) {
      out.push(nation);
      PLACES.map(function (p) { return { p: p, n: countIn(wherePlace(p.id), none) }; })
        .filter(function (r) { return r.n > 1; })
        .sort(function (a, b) { return b.n - a.n; })
        .forEach(function (r) { out.push({ where: wherePlace(r.p.id), name: r.p.name, note: roles(r.n) }); });
      return out;
    }

    if (hit('anywhere') || hit('united states') || hit('usa')) out.push(nation);
    if (/^(rem|work from|from home|home$|no fixed)/.test(q)) {
      var n = JOBS.filter(function (job) { return job.noFixedPlace; }).length;
      out.push({ remote: true, name: 'Remote roles', note: roles(n) + ', at the end of the list' });
    }
    PLACES.forEach(function (p) {
      if (hit(p.name) || p.states.some(function (s) { return s.toLowerCase() === q; })) {
        out.push({ where: wherePlace(p.id), name: p.name, note: roles(countIn(wherePlace(p.id), none)) });
      }
    });
    Object.keys(TOWNS).forEach(function (key) {
      var t = TOWNS[key];
      if (hit(t.name)) {
        out.push({ where: whereNearTown(key), name: t.name + ', ' + t.state, note: roles(countIn(whereNearTown(key), none)) + ' nearby' });
      }
    });
    INSTITUTIONS.forEach(function (inst) {
      if (hit(inst.name)) {
        out.push({ where: whereInstitution(inst.name), name: inst.name, note: inst.city + ', ' + inst.state });
      }
    });
    return out.slice(0, 8);
  }

  /* ── The two question lists. A form is drawn from its list: adding, removing
        or rewording a question is one entry. Conditions are data, not code, so
        the same list could come from the server.

        kind      what is drawn: longText, email, file, notice, payRange, date, choice
        ask       the wording; {employer} is filled in
        askFound  employer side: the wording when an imported listing left it out
        why       one line on why it is asked
        hint      placeholder or help under the field
        from      'accountEmail': filled in from the signed-in account, and editable
        mayLeave  true if the person may go on without answering
        leave     the label of the way past it
        leftSays  what the other side sees when it is left
        when      { role: <field>, is: <value> }: asked only for such roles
        options   choice and date: fixed answers, each { value, label, says }
   ── */

  var APPLY_QUESTIONS = [
    {
      id: 'faith', kind: 'notice', when: { role: 'statementOfFaith', is: true },
      ask: '{employer} asks applicants to agree with its statement of faith.',
      why: 'Steeple does not hold that statement and will not ask you to sign it here. Say where you stand in your note, or ask them for it when they write back.',
    },
    {
      id: 'note', kind: 'longText', ask: 'Your note to {employer}',
      hint: 'A few lines on why this role and what you would bring. The résumé carries the detail.',
      mayLeave: false, missing: 'a note',
    },
    {
      id: 'replyEmail', kind: 'email', ask: 'Email address {employer} should reply to', from: 'accountEmail',
      mayLeave: false, missing: 'an email address',
    },
    {
      id: 'resume', kind: 'file', ask: 'Résumé', hint: 'One file, PDF or Word.', accept: '.pdf,.doc,.docx',
      mayLeave: false, missing: 'a résumé',
    },
  ];

  var POST_QUESTIONS = [
    {
      id: 'pay', fact: 'Pay', kind: 'payRange',
      ask: 'What does the role pay?', askFound: 'Your listing does not state pay.',
      why: 'Seekers look at pay first.',
      mayLeave: true, leave: 'I don’t know yet', leftSays: 'Pay not stated',
    },
    {
      id: 'closes', fact: 'Closes', kind: 'date',
      ask: 'When do applications close?', askFound: 'When do applications close?',
      why: 'A date tells seekers how soon to apply.',
      options: [{ value: 'none', label: 'No closing date', says: 'Open until filled' }],
      mayLeave: true, leave: 'I don’t know yet', leftSays: 'Closing date not stated',
    },
    {
      id: 'sof', fact: 'Statement of faith', kind: 'choice',
      ask: 'Must the person you hire agree with a statement of faith?',
      askFound: 'Must the person you hire agree with a statement of faith?',
      why: 'Many churches and schools ask this of staff, and seekers want to know before they apply. If you are not sure, leave it and ask your pastor or elders.',
      options: [
        { value: 'yes', label: 'Yes', says: 'Applicants must agree' },
        { value: 'no', label: 'No', says: 'Not required' },
      ],
      mayLeave: true, leave: 'I don’t know', leftSays: 'Not mentioned in the listing',
      leftSaysLong: 'Statement of faith: not mentioned in the listing',
    },
  ];

  function asked(question, role) {
    if (!question.when) return true;
    return role[question.when.role] === question.when.is;
  }

  function fill(text, vars) {
    return String(text || '').replace(/\{(\w+)\}/g, function (all, key) { return vars[key] == null ? '' : vars[key]; });
  }

  /* ── Fixtures: simulated people and their words. Declared in NOTES.md §8. ── */

  var SEEKER = { kind: 'seeker', name: 'Sam Carter', email: 'sam.carter@example.com' };
  var EMPLOYER = { kind: 'employer', name: 'Ruth Calloway', email: 'ruth.calloway@example.org' };

  var SEEKER_NOTE = 'I have led children’s ministry at a church of about 300 for five years, '
    + 'with a team of forty volunteers. We are moving to Northern Virginia in January and I '
    + 'would be glad to talk.';
  var SEEKER_FILE = 'Sam-Carter-resume.pdf';

  /* The role the scenarios select: deep in the list, in a town with two others. */
  var DEEP_ID = 'christ-the-king-childrens-ministry-director';

  /* A second, earlier application, so the seeker's list is a list. */
  var EARLIER_APPLIED = {
    roleId: 'st-joseph-herndon-director-of-youth-ministry', date: '2026-11-14', file: SEEKER_FILE,
    note: 'I ran the middle-school programme at my home parish through seminary and would like to talk.',
  };

  /* The listing every pasted link resolves to in this prototype. */
  var IMPORT_ID = 'christian-fellowship-ashburn-executive-pastor';

  var APPLICATIONS = [
    {
      id: 'a1', name: 'Daniel Okafor', email: 'daniel.okafor@example.com', date: '2026-11-19',
      file: 'Daniel-Okafor-resume.pdf',
      note: 'I have been executive pastor of a church of about 900 for six years, leading a staff '
        + 'of fourteen through a move to two campuses. Turning a lead pastor’s direction into a '
        + 'plan the staff can carry is the work I do now. My résumé has the detail, and I would '
        + 'be glad to talk.',
      resume: ['Executive Pastor, 2020 to now. A church of 900 on two campuses; staff of fourteen.',
        'Associate Pastor for Operations, 2014 to 2020.', 'M.Div., 2014. B.S. in Business Administration, 2009.'],
    },
    {
      id: 'a2', name: 'Rachel Lindqvist', email: 'rachel.lindqvist@example.com', date: '2026-11-18',
      file: 'Rachel-Lindqvist-resume.pdf',
      note: 'Twelve years in church operations, the last four as director of ministries reporting '
        + 'to the lead pastor. I built our volunteer leadership pipeline from nothing, which looks '
        + 'close to the last fifth of this role. My family moves to Loudoun County in the spring.',
      resume: ['Director of Ministries, 2022 to now. Reports to the lead pastor; eleven direct reports.',
        'Operations Manager, 2014 to 2022.', 'M.A. in Christian Leadership, 2016.'],
    },
    {
      id: 'a3', name: 'Marcus Hale', email: 'marcus.hale@example.com', date: '2026-11-16',
      file: 'Marcus-Hale-resume.docx',
      note: 'I am an associate pastor of eleven years looking for an executive role near family in '
        + 'Northern Virginia. I have led staff teams of six to ten and two capital campaigns.',
      resume: ['Associate Pastor, 2015 to now. Staff teams of six to ten; two capital campaigns.',
        'Youth Pastor, 2011 to 2015.', 'M.Div., 2011.'],
    },
  ];

  /* What an employer confirms before its first role is published: the
     statement, the label of its tick-box and the line beneath. This is the one
     place the wording lives. */
  var STATEMENT = {
    text: 'We worship one God in three persons: Father, Son and Holy Spirit. '
      + 'We confess Jesus Christ as God and Savior, as the Scriptures teach.',
    confirm: 'I confirm, on behalf of our organization, that this is what we believe.',
    note: 'Employers confirm this themselves. Steeple does not review or certify any employer’s beliefs.',
  };

  /* A role published in this session joins the listings at once. */
  function addJob(job) {
    jobIndex[job.id] = JOBS.push(job) - 1;
  }

  window.SJ = {
    TODAY: TODAY, JOBS: JOBS, PLACES: PLACES,
    ROLE_LABELS: ROLE_LABELS, EMPLOYER_LABELS: EMPLOYER_LABELS, GRADE_LABELS: GRADE_LABELS, HOURS_LABELS: HOURS_LABELS,
    labelOf: labelOf, esc: esc, slug: slug, plural: plural, money: money,
    payShort: payShort, payLong: payLong, payQualifier: payQualifier, dateLong: dateLong, dateShort: dateShort, km: km,
    jobById: jobById, addJob: addJob, placeById: placeById, townKey: townKey, TOWNS: TOWNS,
    REGION: REGION, REGION_ID: REGION_ID, inRegion: inRegion, NATION: NATION, NEAR_KM: NEAR_KM,
    wherePlace: wherePlace, whereTown: whereTown, whereTowns: whereTowns, whereNearTown: whereNearTown, whereInstitution: whereInstitution,
    whereById: whereById, inWhere: inWhere, parentOf: parentOf, inPhrase: inPhrase, theName: theName,
    emptyFilters: emptyFilters, matches: matches, filterCount: filterCount, activeFilters: activeFilters,
    byNewest: byNewest, byNearest: byNearest, placed: placed, countIn: countIn,
    nearestPlaces: nearestPlaces, listModel: listModel, traditions: traditions, suggestions: suggestions,
    APPLY_QUESTIONS: APPLY_QUESTIONS, POST_QUESTIONS: POST_QUESTIONS, asked: asked, fill: fill,
    SEEKER: SEEKER, EMPLOYER: EMPLOYER, SEEKER_NOTE: SEEKER_NOTE, SEEKER_FILE: SEEKER_FILE,
    DEEP_ID: DEEP_ID, EARLIER_APPLIED: EARLIER_APPLIED, IMPORT_ID: IMPORT_ID, APPLICATIONS: APPLICATIONS, STATEMENT: STATEMENT,
  };
}());
