// THE SEARCH PILL — one segmented control asking the four questions steeple's
// own funnel asks: where, when, how many, and anything else.
//
// Every segment is a quiet uppercase label over the live value, so the control
// reads as a sentence about the search you are already running rather than as
// a form waiting to be filled in. Touch any of it and the whole surface answers
// at once: the list, the pins, and the count are one query's three faces.
//
// The query goes through data/catalog.js and nowhere else. Its schedule terms
// are inert against the bundled seed and answered by the live API — the pill
// sends them either way, because a control that quietly drops what you asked
// for is worse than one that cannot yet honour it.
//
// The bus's `filters:change` carries the activity chips and the venue ids that
// still match. bus.setFilters derives that set from the chips alone, which was
// true when chips were the only filter; the pill derives it from the results of
// the whole query instead, and emits the same shape (CONTRACT4 §2).

import { bus, state } from '../../core/bus.js';
import { afterBoot } from '../../core/idle.js';
import { getSuburbs, readFailure, searchListings } from '../../data/catalog.js';
import { resultLine } from '../copy.js';
import { el } from '../dom.js';
import { createFilterPanel } from './filters.js';
import { createCalendar } from './calendar.js';

// .NET's DayOfWeek, which is what the API speaks: Sunday is 0.
const DAYS = [
  { n: 0, short: 'Sun', long: 'Sunday' },
  { n: 1, short: 'Mon', long: 'Monday' },
  { n: 2, short: 'Tue', long: 'Tuesday' },
  { n: 3, short: 'Wed', long: 'Wednesday' },
  { n: 4, short: 'Thu', long: 'Thursday' },
  { n: 5, short: 'Fri', long: 'Friday' },
  { n: 6, short: 'Sat', long: 'Saturday' },
];

const BANDS = [
  { id: 'Morning', hint: '6am – noon', startTime: '06:00', endTime: '12:00' },
  { id: 'Afternoon', hint: 'noon – 5pm', startTime: '12:00', endTime: '17:00' },
  { id: 'Evening', hint: '5pm – 10pm', startTime: '17:00', endTime: '22:00' },
];

const PIN_ICON =
  '<svg viewBox="0 0 16 20" width="11" height="14" aria-hidden="true" focusable="false">' +
  '<path d="M8 19s6.4-7.9 6.4-11A6.4 6.4 0 0 0 1.6 8c0 3.1 6.4 11 6.4 11Z" fill="none" stroke="currentColor" stroke-width="1.6"/>' +
  '<circle cx="8" cy="7.7" r="2.2" fill="currentColor"/></svg>';

const FUNNEL_ICON =
  '<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true" focusable="false">' +
  '<path d="M1.5 2.5h13l-5 5.6v5l-3 1.4v-6.4Z" fill="none" stroke="currentColor" ' +
  'stroke-width="1.5" stroke-linejoin="round"/></svg>';

function icon(markup, className) {
  const span = el('span', { class: className, 'aria-hidden': 'true' });
  span.innerHTML = markup; // hand-written markup, never data
  return span;
}

const prettyDate = (iso) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
};

export function createSearch({ announce = () => {}, onResults = () => {}, onTrouble = () => {} } = {}) {
  const defaults = () => ({
    suburb: null,
    mode: 'once', // 'once' | 'weekly'
    date: null,
    days: new Set(),
    band: null,
    minCapacity: 0,
  });
  const query = defaults();

  let suburbs = [];
  let openSegment = null;
  let run = 0;
  let publishing = false;

  // ── the query, as the catalog speaks it ────────────────────────────────────

  function catalogQuery() {
    const { activities, amenities, accessibility } = filterPanel.values();
    const band = BANDS.find((b) => b.id === query.band);
    const weekly = query.mode === 'weekly' && query.days.size > 0;
    return {
      suburb: query.suburb,
      minCapacity: query.minCapacity,
      activities,
      amenities,
      accessibility,
      date: query.mode === 'once' ? query.date : null,
      daysOfWeek: weekly ? [...query.days].sort((a, b) => a - b) : null,
      timeOfDay: query.band,
      startTime: band?.startTime ?? null,
      endTime: band?.endTime ?? null,
    };
  }

  // The whole query's answer, said in the shape the world already listens for.
  function publish(items) {
    publishing = true;
    state.filters = new Set(filterPanel.activities());
    state.matching = new Set(items.map((item) => item.venueSlug));
    bus.emit('filters:change', { filters: state.filters, matching: state.matching });
    publishing = false;
  }

  let announceTimer = 0;

  // Every touch of this control is a new question, and a person setting a date
  // or a group size makes several of them a second. `ask` waits for the hand to
  // settle before going to steeple, and `search` withdraws whatever is still in
  // flight: the sequence number below already stopped a stale answer being
  // painted, but the request itself went on holding a connection and a
  // rate-limit slot for a question nobody was waiting on any more.
  //
  // Short enough that nobody waits for it, long enough that a five-keystroke
  // capacity is one search rather than five.
  const SETTLE_MS = 150;
  let settleTimer = 0;
  let inFlight = null;

  function discoveryLine(items, total, complete) {
    return complete ? resultLine(items) : `Showing ${items.length} of ${total} spaces`;
  }

  function ask() {
    paint();
    run += 1;
    inFlight?.abort();
    clearTimeout(announceTimer);
    clearTimeout(settleTimer);
    settleTimer = setTimeout(search, SETTLE_MS);
  }

  async function search({ retry = false } = {}) {
    clearTimeout(settleTimer);
    settleTimer = 0;
    const token = (run += 1);
    inFlight?.abort();
    const withdraw = new AbortController();
    inFlight = withdraw;
    let answer;
    try {
      answer = await searchListings(catalogQuery(), { signal: withdraw.signal, retry });
    } catch (error) {
      // A question this control withdrew is not a failure to report: the
      // answer it was superseded by is on its way.
      if (error?.aborted || token !== run) return;
      // steeple answered and refused. The seed cannot stand in for a search —
      // it knows nothing of open hours or bookings — so the surface says it has
      // no answer rather than showing rooms nobody vouched for.
      const failure = readFailure(error);
      paint();
      publish([]);
      onTrouble(failure);
      clearTimeout(announceTimer);
      announceTimer = setTimeout(() => announce(failure.message), 350);
      return;
    } finally {
      if (inFlight === withdraw) inFlight = null;
    }
    const { items, total = items.length, complete = true } = answer;
    if (token !== run) return; // a later question has already been asked
    paint();
    publish(items);
    onResults(items, { suburb: query.suburb, total, complete });
    clearTimeout(announceTimer);
    announceTimer = setTimeout(() => announce(`${discoveryLine(items, total, complete)}.`), 350);
  }

  // A filter set elsewhere — the debug API, a flow — is still a filter: adopt
  // it and ask the question again rather than letting the pill lie.
  bus.on('filters:change', ({ filters }) => {
    if (publishing) return;
    const mine = filterPanel.activities();
    if (filters.size === mine.size && [...filters].every((f) => mine.has(f))) return;
    filterPanel.setActivities(filters);
    search();
  });

  // ── segments ───────────────────────────────────────────────────────────────

  const bar = el('div', { class: 'dm-bar' });
  const popover = el('div', { class: 'dm-pop', hidden: true });
  const element = el('div', { class: 'dm-search', role: 'search' }, [bar, popover]);

  const panels = new Map();
  const segments = new Map();

  /** A segment: the uppercase question, and under it the standing answer. */
  function segment(id, label, { widest = false } = {}) {
    const value = el('span', { class: 'dm-seg__value' });
    const node = el(
      'div',
      { class: `dm-seg dm-seg--${id}${widest ? ' dm-seg--wide' : ''}`, dataset: { segment: id } },
      [el('span', { class: 'dm-seg__label', text: label }), value]
    );
    segments.set(id, { node, value });
    return { node, value };
  }

  // The button covers the whole segment; the label and the value stay outside
  // it, where they can be read. Its own name is kept true in paint().
  function openButton(id) {
    return el('button', {
      type: 'button',
      class: 'dm-seg__open',
      'aria-expanded': 'false',
      'aria-haspopup': 'true',
      onclick: event => setOpen(openSegment === id ? null : id, { moveFocus: event.detail === 0 }),
    });
  }

  // ── where ──────────────────────────────────────────────────────────────────

  const whereInput = el('input', {
    type: 'text',
    class: 'dm-seg__input',
    id: 'dm-where',
    placeholder: 'City or town',
    maxlength: 100,
    enterkeyhint: 'done',
    autocomplete: 'off',
    role: 'combobox',
    'aria-expanded': 'false',
    'aria-autocomplete': 'list',
    'aria-label': 'Where, city or town',
  });

  const where = segment('where', 'Where', { widest: true });
  const clearWhere = el('button', {
    type: 'button', class: 'dm-clear-place', text: '×', 'aria-label': 'Clear location',
    onpointerdown: event => event.preventDefault(),
    onclick: event => {
      event.stopPropagation();
      chooseSuburb('');
      whereInput.focus();
    },
  });
  where.value.append(icon(PIN_ICON, 'dm-seg__icon'), whereInput, clearWhere);
  const suburbList = el('ul', { class: 'dm-typeahead', id: 'dm-suburbs', role: 'listbox', 'aria-label': 'Matching towns' });
  panels.set('where', suburbList);

  let active = -1;
  let options = [];
  let townsPending = null;

  function suggest() {
    const typed = whereInput.value.trim().toLowerCase();
    options = typed ? suburbs.filter(name => name.toLowerCase().includes(typed)) : [];
    active = -1;
    whereInput.removeAttribute('aria-activedescendant');
    if (!options.length || (options.length === 1 && options[0] === query.suburb && whereInput.value === query.suburb)) {
      if (openSegment === 'where') setOpen(null);
      return;
    }
    suburbList.replaceChildren(...options.map((name, i) =>
      el('li', {
        class: 'dm-typeahead__item', id: `dm-suburb-${i}`, role: 'option',
        'aria-selected': String(name === query.suburb),
        onpointerdown: event => event.preventDefault(),
        onclick: () => {
          chooseSuburb(name);
          whereInput.blur();
        },
      }, [icon(PIN_ICON, 'dm-typeahead__icon'), name])
    ));
    setOpen('where');
  }

  function highlight(next) {
    if (!options.length) return;
    active = (next + options.length) % options.length;
    const items = [...suburbList.children];
    items.forEach((item, i) => {
      item.classList.toggle('is-active', i === active);
      item.setAttribute('aria-selected', String(i === active));
    });
    whereInput.setAttribute('aria-activedescendant', items[active].id);
    items[active].scrollIntoView({ block: 'nearest' });
  }

  function chooseSuburb(name) {
    whereInput.value = name;
    if (openSegment === 'where') setOpen(null);
    if (query.suburb !== (name || null)) {
      query.suburb = name || null;
      ask();
    }
    clearWhere.hidden = !name;
  }

  function commitPlace() {
    const typed = whereInput.value.trim();
    const exact = suburbs.find(name => name.toLowerCase() === typed.toLowerCase());
    chooseSuburb(exact ?? typed);
  }

  function loadTowns() {
    townsPending ??= getSuburbs().then(list => {
      suburbs = list;
      if (document.activeElement === whereInput) suggest();
    }).catch(() => { townsPending = null; });
  }

  where.node.addEventListener('click', () => whereInput.focus());
  whereInput.addEventListener('focus', () => {
    setOpen(null);
    loadTowns();
    if (whereInput.value) whereInput.select();
  });
  whereInput.addEventListener('input', () => {
    clearWhere.hidden = !whereInput.value;
    suggest();
  });
  whereInput.addEventListener('blur', commitPlace);
  whereInput.addEventListener('keydown', event => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (openSegment !== 'where') suggest();
      if (openSegment !== 'where') return;
      event.preventDefault();
      highlight(event.key === 'ArrowDown' ? active + 1 : active < 0 ? options.length - 1 : active - 1);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (openSegment === 'where' && options.length) chooseSuburb(options[Math.max(0, active)]);
      else commitPlace();
      whereInput.blur();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      chooseSuburb(query.suburb ?? '');
      whereInput.blur();
    }
  });

  // ── when ───────────────────────────────────────────────────────────────────

  const when = segment('when', 'When');
  when.node.append(openButton('when'));

  const modeSwitch = el('div', { class: 'dm-switch', role: 'group', 'aria-label': 'How often' });
  const modeButtons = [
    { mode: 'once', label: 'Just once' },
    { mode: 'weekly', label: 'Weekly' },
  ].map(({ mode, label }) => {
    const button = el(
      'button',
      {
        type: 'button',
        class: 'dm-switch__option',
        'aria-pressed': 'false',
        dataset: { mode },
        onclick: () => {
          if (query.mode === mode) return;
          query.mode = mode;
          query.band = null;
          if (mode === 'once') calendar.show(query.date);
          ask();
        },
      },
      label
    );
    modeSwitch.append(button);
    return button;
  });

  const calendar = createCalendar(date => {
    query.date = date;
    if (!date) query.band = null;
    ask();
  });
  const onceRow = el('div', { class: 'dm-when__once' }, calendar.element);

  const dayChips = DAYS.map((day) =>
    el(
      'button',
      {
        type: 'button',
        class: 'pill pill--day',
        'aria-pressed': 'false',
        'aria-label': day.long,
        dataset: { day: String(day.n) },
        onclick: () => {
          if (query.days.has(day.n)) query.days.delete(day.n);
          else query.days.add(day.n);
          if (!query.days.size) query.band = null;
          ask();
        },
      },
      day.short
    )
  );
  const weeklyRow = el(
    'div',
    { class: 'dm-when__weekly', role: 'group', 'aria-label': 'The days you meet' },
    dayChips
  );

  const bandChips = BANDS.map((band) =>
    el(
      'button',
      {
        type: 'button',
        class: 'pill pill--band',
        'aria-pressed': 'false',
        dataset: { band: band.id },
        onclick: () => {
          query.band = query.band === band.id ? null : band.id;
          ask();
        },
      },
      [el('span', { class: 'dm-band__name', text: band.id }), el('span', { class: 'dm-band__hint', text: band.hint })]
    )
  );

  const clearWhen = el('button', {
    type: 'button', class: 'linkish dm-group__clear', text: 'Clear',
    onclick: () => {
      query.date = null;
      query.days.clear();
      query.band = null;
      calendar.show(null);
      ask();
    },
  });
  panels.set('when', el('div', { class: 'dm-when' }, [
    el('div', { class: 'dm-when__head' }, [modeSwitch, clearWhen]),
    onceRow,
    weeklyRow,
    el('div', { class: 'dm-group' }, [
      el('div', { class: 'dm-group__chips', role: 'group', 'aria-label': 'Time of day' }, bandChips),
    ]),
  ]));

  // ── how many ───────────────────────────────────────────────────────────────

  const many = segment('many', 'How many');
  many.node.append(openButton('many'));

  const capacityInput = el('input', {
    type: 'number', inputmode: 'numeric', class: 'dm-capacity__input',
    min: '0', max: '99999', step: '1', placeholder: 'Any',
    'aria-label': 'Number of people',
    onfocus: () => capacityInput.select(),
    oninput: () => setCapacity(capacityInput.valueAsNumber),
    onkeydown: event => {
      if (['e', 'E', '.', '-', '+'].includes(event.key)) event.preventDefault();
      if (event.key === 'Enter') {
        event.preventDefault();
        setOpen(null);
        triggerFor('many').focus();
      }
    },
  });
  function setCapacity(value) {
    const size = Math.min(Number(capacityInput.max), Math.max(0, Math.floor(value) || 0));
    capacityInput.value = size ? String(size) : '';
    if (size === query.minCapacity) return;
    query.minCapacity = size;
    ask();
  }

  function stepButton(delta, text, label) {
    return el('button', {
      type: 'button', class: 'dm-step', text, 'aria-label': label,
      onclick: () => setCapacity(query.minCapacity + delta),
    });
  }
  const less = stepButton(-1, '−', 'Remove one person');
  const more = stepButton(1, '+', 'Add one person');
  panels.set('many', el('div', { class: 'dm-capacity', role: 'group', 'aria-label': 'Group size' }, [
    less, capacityInput, more,
  ]));

  // ── filters ────────────────────────────────────────────────────────────────

  const filterPanel = createFilterPanel({ onChange: () => ask() });
  const filterCount = el('span', { class: 'dm-seg__badge', hidden: true });
  const filterButton = el(
    'button',
    {
      type: 'button',
      class: 'dm-seg dm-seg--filters',
      'aria-expanded': 'false',
      'aria-haspopup': 'true',
      dataset: { segment: 'filters' },
      onclick: () => setOpen(openSegment === 'filters' ? null : 'filters'),
    },
    [
      icon(FUNNEL_ICON, 'dm-seg__funnel'),
      el('span', { class: 'dm-seg__filters-label', text: 'Filters' }),
      filterCount,
    ]
  );
  panels.set('filters', filterPanel.element);

  bar.append(where.node, when.node, many.node, filterButton);

  // ── opening and closing ────────────────────────────────────────────────────

  function triggerFor(id) {
    if (id === 'where') return whereInput;
    if (id === 'filters') return filterButton;
    return segments.get(id)?.node.querySelector('.dm-seg__open');
  }

  function setOpen(id, { moveFocus = false } = {}) {
    if (openSegment === id) return;
    openSegment = id;

    for (const [key, { node }] of segments) node.classList.toggle('is-open', key === id);
    filterButton.classList.toggle('is-open', id === 'filters');
    for (const key of panels.keys()) {
      triggerFor(key)?.setAttribute('aria-expanded', key === id ? 'true' : 'false');
    }

    whereInput.removeAttribute('aria-controls');
    whereInput.removeAttribute('aria-activedescendant');
    popover.hidden = !id;
    popover.textContent = '';
    if (!id) return;

    if (id === 'when') calendar.show(query.date);
    if (id === 'where') whereInput.setAttribute('aria-controls', suburbList.id);
    popover.className = `dm-pop dm-pop--${id}`;
    popover.append(panels.get(id));
    if (id !== 'where') {
      popover.append(el('div', { class: 'dm-pop__foot' }, [
        id === 'filters' && filterPanel.clear,
        el('button', {
          type: 'button', class: 'pill pill--primary', text: 'Done',
          onclick: () => {
            setOpen(null);
            triggerFor(id)?.focus();
          },
        }),
      ]));
    }
    popover.scrollTop = 0;
    place(id);
    if (moveFocus) {
      const target = id === 'many' ? capacityInput : popover.querySelector('summary, button:not(:disabled), input');
      target?.focus({ preventScroll: true });
    }
  }

  /** The panel hangs under the segment that asked for it, never off the bar. */
  function place(id) {
    const anchor = id === 'filters' ? filterButton : segments.get(id)?.node;
    if (!anchor) return;
    const bounds = bar.getBoundingClientRect();
    const seg = anchor.getBoundingClientRect();
    popover.style.left = '0px';
    const width = popover.getBoundingClientRect().width;
    const left = Math.min(Math.max(seg.left - bounds.left, 0), Math.max(bounds.width - width, 0));
    popover.style.left = `${Math.round(left + bar.offsetLeft)}px`;
    popover.style.setProperty('--popover-room', `${Math.max(160, window.innerHeight - bounds.bottom - 18)}px`);
    const viewport = window.visualViewport;
    if (viewport) {
      const inset = Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop);
      popover.style.setProperty('--keyboard-inset', `${inset}px`);
    }
  }

  // A click anywhere else is an answer too: the panel closes and the search
  // stands as it is. In capture, because the printed layer stops its own
  // pointer events from reaching the world — and so from reaching this.
  document.addEventListener(
    'pointerdown',
    (event) => {
      if (!openSegment || element.contains(event.target)) return;
      setOpen(null);
    },
    { capture: true }
  );

  element.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !openSegment) return;
    event.preventDefault();
    event.stopPropagation();
    const trigger = triggerFor(openSegment);
    setOpen(null);
    trigger?.focus();
  });

  function reposition() {
    if (openSegment) place(openSegment);
  }
  window.addEventListener('resize', reposition);
  window.visualViewport?.addEventListener('resize', reposition);

  // ── what the pill says it is holding ───────────────────────────────────────

  function whenSummary() {
    const band = query.band;
    if (query.mode === 'once' && query.date) {
      return band ? `${prettyDate(query.date)} · ${band.toLowerCase()}` : prettyDate(query.date);
    }
    if (query.mode === 'weekly' && query.days.size > 0) {
      const chosen = DAYS.filter((d) => query.days.has(d.n));
      const days =
        chosen.length > 3
          ? `${chosen.length} days a week`
          : `Every ${chosen.map((d) => d.short).join(', ')}`;
      return band ? `${days} · ${band.toLowerCase()}` : days;
    }
    return band ? `${band}s` : 'Any time';
  }

  function paint() {
    where.node.classList.toggle('is-set', Boolean(query.suburb));
    // Never over the top of someone mid-word.
    if (document.activeElement !== whereInput) {
      whereInput.value = query.suburb ?? '';
      clearWhere.hidden = !query.suburb;
    }

    const summary = whenSummary();
    when.value.textContent = summary;
    when.node.classList.toggle('is-set', summary !== 'Any time');
    when.node
      .querySelector('.dm-seg__open')
      ?.setAttribute('aria-label', `When — ${summary}. A date, or the days you meet.`);
    for (const button of modeButtons) {
      const on = button.dataset.mode === query.mode;
      button.classList.toggle('is-on', on);
      button.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
    clearWhen.disabled = summary === 'Any time';

    onceRow.hidden = query.mode !== 'once';
    weeklyRow.hidden = query.mode !== 'weekly';
    for (const chip of dayChips) {
      const on = query.days.has(Number(chip.dataset.day));
      chip.classList.toggle('is-on', on);
      chip.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
    for (const chip of bandChips) {
      chip.disabled = query.mode === 'once' ? !query.date : !query.days.size;
      const on = chip.dataset.band === query.band;
      chip.classList.toggle('is-on', on);
      chip.setAttribute('aria-pressed', on ? 'true' : 'false');
    }

    many.value.textContent = query.minCapacity === 1 ? '1 person' : query.minCapacity ? `${query.minCapacity} people` : 'Any size';
    many.node.classList.toggle('is-set', query.minCapacity > 0);
    triggerFor('many').setAttribute('aria-label', `How many, ${many.value.textContent}`);
    less.disabled = !query.minCapacity;
    more.disabled = query.minCapacity >= Number(capacityInput.max);

    const filters = filterPanel.count();
    filterCount.textContent = filters ? String(filters) : '';
    filterCount.hidden = filters === 0;
    filterButton.classList.toggle('is-set', filters > 0);
    filterButton.setAttribute(
      'aria-label',
      filters === 0 ? 'Filters' : `Filters — ${filters} chosen`
    );
  }

  paint();
  afterBoot(() => search());

  return {
    element,
    search,
    preferences: catalogQuery,
    flush() {
      if (!settleTimer) return;
      search();
    },
    dismiss: () => setOpen(null),
    reset() {
      setOpen(null);
      Object.assign(query, defaults());
      filterPanel.clearAll();
      whereInput.value = capacityInput.value = '';
      clearWhere.hidden = true;
      paint();
      search();
    },
    isOpen: () => openSegment !== null,
    close: () => {
      const trigger = triggerFor(openSegment);
      setOpen(null);
      trigger?.focus();
    },
  };
}
