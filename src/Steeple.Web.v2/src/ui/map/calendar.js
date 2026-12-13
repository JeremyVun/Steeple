import { addDays, todayIso, weekdayOf } from '../../data/store/schedule.js';
import { el } from '../dom.js';

const monthLabel = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const dayLabel = new Intl.DateTimeFormat('en-US', { dateStyle: 'full', timeZone: 'UTC' });
const firstOfMonth = date => date.slice(0, 8) + '01';

function shiftMonth(date, offset) {
  const next = new Date(firstOfMonth(date));
  next.setUTCMonth(next.getUTCMonth() + offset);
  const first = firstOfMonth(next.toISOString());
  const day = addDays(first, Number(date.slice(-2)) - 1);
  return firstOfMonth(day) === first ? day : addDays(firstOfMonth(day), -1);
}

export function createCalendar(onPick) {
  let today = todayIso();
  let cursor = today;
  let selected = null;
  const title = el('span', { class: 'dm-calendar__title', 'aria-live': 'polite' });
  const previous = monthButton(-1, 'Previous month', '‹');
  const next = monthButton(1, 'Next month', '›');
  const days = el('div', { class: 'dm-calendar__days' });
  const element = el('div', { class: 'dm-calendar', role: 'group', 'aria-label': 'Choose a date' }, [
    el('div', { class: 'dm-calendar__header' }, [previous, title, next]),
    el('div', { class: 'dm-calendar__week', 'aria-hidden': 'true' },
      ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map(text => el('span', { text }))),
    days,
  ]);

  function monthButton(offset, label, text) {
    return el('button', {
      type: 'button', 'aria-label': label, text,
      onclick: () => move(shiftMonth(cursor, offset), false),
    });
  }

  function move(date, focus) {
    cursor = date < today ? today : date;
    render();
    if (focus) days.querySelector('[tabindex="0"]').focus({ preventScroll: true });
  }

  function render() {
    const first = firstOfMonth(cursor);
    title.textContent = monthLabel.format(new Date(first));
    previous.disabled = first === firstOfMonth(today);
    const start = addDays(first, -weekdayOf(first));
    const buttons = Array.from({ length: 42 }, (_, i) => {
      const date = addDays(start, i);
      return el('button', {
        type: 'button', class: 'dm-calendar__day',
        dataset: { date, outside: String(firstOfMonth(date) !== first) },
        text: String(Number(date.slice(-2))),
        disabled: date < today, tabindex: date === cursor ? '0' : '-1',
        'aria-label': dayLabel.format(new Date(date)),
        'aria-current': date === today ? 'date' : null,
        'aria-pressed': String(date === selected),
        onclick: () => {
          selected = date === selected ? null : date;
          move(date, true);
          onPick(selected);
        },
      });
    });
    days.replaceChildren(...buttons);
  }

  days.addEventListener('keydown', event => {
    const date = event.target.dataset.date;
    if (!date) return;
    const steps = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7,
      Home: -weekdayOf(date), End: 6 - weekdayOf(date) };
    if (Object.hasOwn(steps, event.key)) move(addDays(date, steps[event.key]), true);
    else if (event.key === 'PageUp' || event.key === 'PageDown') move(shiftMonth(date, event.key === 'PageUp' ? -1 : 1), true);
    else return;
    event.preventDefault();
  });

  return {
    element,
    show(date) {
      today = todayIso();
      selected = date;
      move(selected ?? today, false);
    },
  };
}
