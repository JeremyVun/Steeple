import { el } from '../dom.js';

export function bookingModeField({ name, mode, onChange }) {
  return el('fieldset', { class: 'settings' }, [
    el('legend', { class: 'eyebrow', text: 'Bookings for all spaces at this venue' }),
    el('div', { class: 'listing__radios' }, [
      ['instant', 'Guests book instantly'],
      ['manual', 'I approve each request'],
    ].map(([value, label]) => el('label', {}, [
      el('input', {
        type: 'radio', name, value, checked: mode === value,
        onchange: () => onChange(value),
      }),
      label,
    ]))),
  ]);
}
