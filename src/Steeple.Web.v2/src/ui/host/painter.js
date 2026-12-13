import { DAY_LABELS, openHoursFor, setOpenHours } from '../../data/store.js';
import { el, replaceChildren } from '../dom.js';
import { fmtTime, fmtTimeRange, minutesOf } from './model.js';

const DAY_START = 6 * 60;
const DAY_END = 23 * 60;
const STEP = 30;
const SLOTS = (DAY_END - DAY_START) / STEP;

const slotTime = (index) => {
  const total = DAY_START + index * STEP;
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
};
const slotOf = (time) => Math.round((minutesOf(time) - DAY_START) / STEP);

/** Maximal runs of painted half hours, in the shape setOpenHours wants. */
function windowsFrom(painted) {
  const windows = [];
  for (let day = 0; day < 7; day += 1) {
    let run = null;
    for (let i = 0; i <= SLOTS; i += 1) {
      const on = i < SLOTS && painted[day].has(i);
      if (on && run === null) run = i;
      if (!on && run !== null) {
        windows.push({ day, start: slotTime(run), end: slotTime(i) });
        run = null;
      }
    }
  }
  return windows;
}

export function createHoursPainter({ announce } = {}) {
  const painted = Array.from({ length: 7 }, () => new Set());
  let target = { venueId: null, roomId: null };
  let onChange = null;

  const schedule = el('div', { class: 'paint__schedule' });
  const status = el('p', { class: 'paint__status', role: 'status' });

  const quick = el(
    'div',
    { class: 'paint__quick', role: 'group', 'aria-label': 'Quick hour actions' },
    [
      el(
        'button',
        { type: 'button', class: 'pill pill--sm', onclick: () => preset(8, 22) },
        'Open every day, 8 am – 10 pm'
      ),
      el(
        'button',
        { type: 'button', class: 'pill pill--sm', onclick: () => preset(9, 17, true) },
        'Weekdays, 9 am – 5 pm'
      ),
    ]
  );
  const actions = el(
    'div',
    { class: 'paint__quick', role: 'group', 'aria-label': 'Change the whole week' },
    [
      el(
        'button',
        { type: 'button', class: 'pill pill--sm', onclick: () => copyFirst() },
        'Copy first open day to all days'
      ),
      el('button', { type: 'button', class: 'pill pill--sm', onclick: () => clearAll() }, 'Clear the week'),
    ]
  );

  const element = el('div', { class: 'paint' }, [
    quick,
    schedule,
    actions,
    status,
  ]);

  function renderDays() {
    const windows = windowsFrom(painted);
    actions.hidden = !windows.length;
    replaceChildren(schedule, DAY_LABELS.map((name, day) => {
      const ranges = windows.filter(w => w.day === day).map(w => [slotOf(w.start), slotOf(w.end)]);
      const row = el('section', { class: 'paint__day-editor', dataset: { day }, 'aria-label': name });

      function update(index, replacement, field = 0) {
        ranges.splice(index, 1, ...(replacement ? [replacement] : []));
        painted[day].clear();
        for (const [start, end] of ranges) {
          for (let slot = start; slot < end; slot++) painted[day].add(slot);
        }
        renderDays();
        commit();
        const updated = schedule.children[day];
        const target = updated.querySelectorAll('.paint__interval')[index]?.children[field] ?? updated.querySelector('button');
        target?.focus({ preventScroll: true });
        target?.scrollIntoView({ block: 'nearest' });
      }

      const gaps = [];
      for (let i = 0; i <= ranges.length; i++) {
        const start = i ? ranges[i - 1][1] + 1 : 0;
        const end = i === ranges.length ? SLOTS : ranges[i][0] - 1;
        if (end > start) gaps.push({ start, end, index: i });
      }
      const gap = gaps.at(-1);
      const add = el('button', {
        class: 'linkish', type: 'button', text: '+ Add hours', disabled: !gap,
        'aria-label': `Add hours for ${name}`,
        onclick: () => {
          const start = ranges.length ? gap.start : slotOf('09:00');
          const end = ranges.length ? Math.min(gap.end, start + 2) : slotOf('17:00');
          update(gap.index, [start, end]);
        },
      });
      row.append(el('div', { class: 'paint__day-title' }, [el('strong', { text: name }), add]));
      ranges.forEach(([start, end], index) => {
        const limit = ranges[index + 1] ? ranges[index + 1][0] - 1 : SLOTS;
        function timeField(field, low, high) {
          const select = el('select', {
            class: 'input', 'aria-label': `${name} ${field ? 'closing' : 'opening'} time ${index + 1}`,
            onchange: event => {
              const slot = Number(event.target.value);
              const finish = slot < end ? end : Math.min(limit, slot + 2);
              update(index, field ? [start, slot] : [slot, finish], field);
            },
          });
          for (let slot = low; slot <= high; slot++) {
            select.append(el('option', { value: String(slot), text: fmtTime(slotTime(slot)) }));
          }
          select.value = String(field ? end : start);
          return select;
        }
        row.append(el('div', { class: 'paint__interval' }, [
          timeField(0, index ? ranges[index - 1][1] + 1 : 0, limit - 1),
          timeField(1, start + 1, limit),
          el('button', {
            class: 'linkish', type: 'button', text: '×', onclick: () => update(index, null),
            'aria-label': `Remove ${name} hours, ${fmtTimeRange(slotTime(start), slotTime(end))}`,
          }),
        ]));
      });
      return row;
    }));
  }

  function commit() {
    if (!target.venueId) return { ok: false };
    const windows = windowsFrom(painted);
    const result = setOpenHours(target.venueId, target.roomId, windows);
    const count = new Set(windows.map(w => w.day)).size;
    const said = count ? `Open ${count} ${count === 1 ? 'day' : 'days'} a week.` : 'No hours selected.';
    status.textContent = result.ok ? '' : result.errors.hours;
    announce?.(result.ok ? said : result.errors.hours);
    onChange?.(windows, result);
    return result;
  }

  function preset(fromHour, toHour, weekdaysOnly = false) {
    const from = slotOf(`${String(fromHour).padStart(2, '0')}:00`);
    const to = slotOf(`${String(toHour).padStart(2, '0')}:00`) - 1;
    for (let day = 0; day < 7; day += 1) {
      painted[day].clear();
      if (weekdaysOnly && (day === 0 || day === 6)) continue;
      for (let slot = from; slot <= to; slot += 1) painted[day].add(slot);
    }
    renderDays();
    commit();
  }

  function copyFirst() {
    const source = painted.findIndex((set) => set.size > 0);
    if (source < 0) return;
    for (let day = 0; day < 7; day += 1) painted[day] = new Set(painted[source]);
    renderDays();
    commit();
  }

  function clearAll() {
    for (const set of painted) set.clear();
    renderDays();
    commit();
    quick.querySelector('button').focus();
  }

  function load(venueId, roomId) {
    target = { venueId, roomId };
    for (const set of painted) set.clear();
    for (const window of openHoursFor(venueId, roomId)) {
      for (let slot = slotOf(window.start); slot < slotOf(window.end); slot += 1) {
        if (slot >= 0 && slot < SLOTS) painted[window.day].add(slot);
      }
    }
    status.textContent = '';
    renderDays();
  }

  return {
    element,
    load,
    windows: () => windowsFrom(painted),
    onChange: (fn) => {
      onChange = fn;
    },
  };
}
