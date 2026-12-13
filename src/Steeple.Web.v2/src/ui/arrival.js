// Adopt the first-frame markup; the fallback and ARRIVAL must say the same thing.

import { setView } from '../core/bus.js';
import { reportArrival, setArrivalHandler } from '../core/intent.js';
import { ARRIVAL } from './copy.js';
import { el, steepleMark } from './dom.js';

function build() {
  return el('section', { id: 'arrival', class: 'arrival is-open', 'aria-labelledby': 'arrival-title' }, [
    el('div', { class: 'arrival__sheet' }, [
      el('header', { class: 'arrival__header' }, [
        el('div', { class: 'arrival__brand' }, [steepleMark(25), el('span', { text: ARRIVAL.wordmark })]),
        el('a', { class: 'pill arrival__host', href: 'desk', 'data-intent': 'desk' }, ARRIVAL.ctaHost),
      ]),
      el('div', { class: 'arrival__copy' }, [
        el('p', { class: 'eyebrow arrival__eyebrow', text: ARRIVAL.eyebrow }),
        el('h1', { id: 'arrival-title', class: 'arrival__title' }, [
          el('span', { text: ARRIVAL.title }), ' ', el('span', { text: ARRIVAL.titleEnd }),
        ]),
        el('p', { class: 'arrival__line', text: ARRIVAL.line }),
        el('div', { class: 'arrival__fields' }, [
          el('a', { class: 'pill pill--primary arrival__cta', href: 'browse', 'data-intent': 'village' }, ARRIVAL.cta),
        ]),
      ]),
    ]),
  ]);
}

export function createArrival(discovery) {
  const element = document.getElementById('arrival') ?? build();
  const fields = element.querySelector('.arrival__fields');

  setArrivalHandler((destination) => {
    reportArrival(destination, 'direct');
    setView(destination);
  });

  return {
    element,
    setOpen(open) {
      discovery.placeSearch(open ? fields : null);
      element.classList.toggle('is-open', open);
      element.toggleAttribute('inert', !open);
      element.setAttribute('aria-hidden', open ? 'false' : 'true');
    },
  };
}
