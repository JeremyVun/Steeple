import { bus, state } from '../core/bus.js';
import { el } from './dom.js';

export function createBrowse() {
  const element = el('div', { class: 'browse' });

  function render() {
    const open = state.roll === 1;
    element.classList.toggle('is-landed', open);
    document.documentElement.classList.toggle('roll-landed', open);
    element.toggleAttribute('inert', !open);
  }

  bus.on('roll:change', render);
  render();

  return {
    element,
    /** The surface holds the whole of the product; everything mounts into it. */
    mount(nodes) {
      element.append(...nodes);
    },
    /** A letter or a desk is laid over the surface: quiet the page beneath it. */
    setUnder(under) {
      element.classList.toggle('is-under', under);
    },
  };
}
