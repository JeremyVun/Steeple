// FILTERING — everything that is a preference rather than a question, folded
// behind the funnel at the end of the search pill.
//
// Three groups, in the order a visitor thinks of them: what the group does,
// what the room has, and who can get into it. Only the first is ever likely to
// be touched, which is exactly why the other two are behind a disclosure.
//
// The vocabularies are steeple's ActivityType / Amenity / AccessibilityFeature
// enums as labels — the same decoding the seed carries. The API publishes no
// vocabulary endpoint, so this list is a compile-time mirror of the server's
// (CONTRACT4 §5).

import { ACCESS_LABELS, ACTIVITY_LABELS, AMENITY_LABELS } from '../../data/vocabulary.js';
import { el } from '../dom.js';

export const ACTIVITIES = Object.values(ACTIVITY_LABELS);
const AMENITIES = Object.values(AMENITY_LABELS);
const ACCESSIBILITY = Object.values(ACCESS_LABELS);

const GROUPS = [
  { key: 'activities', label: 'Activities', options: ACTIVITIES },
  { key: 'amenities', label: 'Amenities', options: AMENITIES },
  { key: 'accessibility', label: 'Accessibility', options: ACCESSIBILITY },
];

/**
 * The funnel's contents. Owns its three sets, tells the pill whenever one of
 * them changes, and can be told what to hold when the choice was made
 * elsewhere (the bus still lets anything set the activity filters).
 */
export function createFilterPanel({ onChange = () => {} } = {}) {
  const chosen = {
    activities: new Set(),
    amenities: new Set(),
    accessibility: new Set(),
  };
  const chipFor = new Map();

  function toggle(key, option) {
    const set = chosen[key];
    if (set.has(option)) set.delete(option);
    else set.add(option);
    paint();
    onChange();
  }

  const groups = GROUPS.map(({ key, label, options }) =>
    el('details', { class: 'dm-group', name: 'space-filters', open: key === 'activities', dataset: { group: key } }, [
      el('summary', { class: 'dm-group__label' }, [
        label, el('span', { class: 'dm-group__count' }),
      ]),
      el(
        'div',
        { class: 'dm-group__chips', role: 'group', 'aria-label': label },
        options.map((option) => {
          const chip = el(
            'button',
            {
              type: 'button',
              class: 'pill pill--filter',
              'aria-pressed': 'false',
              dataset: { filter: option },
              onclick: () => toggle(key, option),
            },
            option
          );
          chipFor.set(`${key}:${option}`, chip);
          return chip;
        })
      ),
    ])
  );

  const clear = el(
    'button',
    {
      type: 'button',
      class: 'linkish dm-group__clear',
      onclick: () => {
        clearAll();
        onChange();
      },
    },
    'Clear all'
  );

  const element = el('div', { class: 'dm-filters' }, groups);

  function paint() {
    for (const [id, chip] of chipFor) {
      const [key, option] = id.split(/:(.*)/s);
      const on = chosen[key].has(option);
      chip.classList.toggle('is-on', on);
      chip.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
    for (const group of groups) {
      const total = chosen[group.dataset.group].size;
      group.querySelector('.dm-group__count').textContent = total ? ` (${total})` : '';
    }
    clear.disabled = count() === 0;
  }

  function count() {
    return chosen.activities.size + chosen.amenities.size + chosen.accessibility.size;
  }

  function clearAll() {
    for (const set of Object.values(chosen)) set.clear();
    paint();
  }

  paint();

  return {
    element,
    clear,
    count,
    values: () => ({
      activities: [...chosen.activities],
      amenities: [...chosen.amenities],
      accessibility: [...chosen.accessibility],
    }),
    activities: () => chosen.activities,
    /** Adopt an activity set chosen somewhere else, without re-announcing it. */
    setActivities(activities) {
      chosen.activities = new Set(activities);
      paint();
    },
    clearAll,
    focus: () => element.querySelector('summary').focus(),
  };
}
