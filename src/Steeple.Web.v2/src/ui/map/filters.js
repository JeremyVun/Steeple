import { ACCESS_LABELS, ACTIVITY_LABELS, AMENITY_LABELS } from '../../data/vocabulary.js';
import { checklist, el } from '../dom.js';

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

  const groups = GROUPS.map(({ key, label, options }) =>
    el('details', { class: 'dm-group', name: 'space-filters', open: key === 'activities', dataset: { group: key } }, [
      el('summary', { class: 'dm-group__label' }, [
        label, el('span', { class: 'dm-group__count' }),
      ]),
      checklist(label, options, chosen[key], () => {
        updateCounts();
        onChange();
      }),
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
    for (const group of groups) {
      const selected = chosen[group.dataset.group];
      for (const field of group.querySelectorAll('input')) field.checked = selected.has(field.value);
    }
    updateCounts();
  }

  function updateCounts() {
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
      const next = [...activities];
      chosen.activities.clear();
      for (const activity of next) chosen.activities.add(activity);
      paint();
    },
    clearAll,
    focus: () => element.querySelector('summary').focus(),
  };
}
