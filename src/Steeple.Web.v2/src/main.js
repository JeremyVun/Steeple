import {
  claimArrival,
  releaseArrival,
  reportArrival,
  settledArrivals,
  watchArrivals,
} from './core/intent.js';
import {
  bus,
  state,
  setView,
  setFilters,
  setHover,
  setMode,
  setMap,
  setRoll,
  leaveSpace,
  drainRollRequest,
  applyRoute,
} from './core/bus.js';
import { releaseBoot } from './core/idle.js';
import { store } from './data/store.js';
import * as session from './data/session.js';

const DEBUG_API = import.meta.env.DEV || import.meta.env.VITE_DEBUG === 'on';

function publish(extra) {
  if (!DEBUG_API) return;
  window.__steeple = {
    bus,
    state,
    setView,
    setFilters,
    setHover,
    setMode,
    setMap,
    store,
    // Who the page is: harnesses that need a signed-in guest sign one in for
    // real against the local API, exactly as the identity panel does.
    session,
    // Every arrival intent that settled, in order — the exactly-once proof
    // tools/boot-priority-test.mjs reads.
    arrival: settledArrivals,
    ...extra,
  };
}

import('./data/analytics.js').then(({ track }) => {
  watchArrivals(({ destination, entry }) => track('arrival_settled', { destination, entry }));
});

// Older deep links and the browser harness use 0 for home and 1 for results.
function showPage(target, { history = 'push' } = {}) {
  if (!target) setView('arrival', {}, { history });
  else if (state.view === 'arrival') setView('village', {}, { history });
  setRoll(target);
}

async function boot() {
  document.documentElement.dataset.world = 'off';
  const { createUI } = await import('./ui/index.js');
  bus.on('view:change', ({ view }) => setRoll(view === 'arrival' ? 0 : 1));
  createUI();
  releaseBoot();
  bus.on('roll:request', ({ target, land }) => {
    showPage(target);
    land?.();
  });
  drainRollRequest();
  publish({ engine: null, world: null, roll: { set: showPage } });
  applyRoute({ initial: true });
  const asked = claimArrival();
  if (asked) {
    reportArrival(asked.destination, 'direct');
    setView(asked.destination, {}, { history: 'replace' });
  }
  if (state.view !== 'arrival' || state.skipHome) showPage(1, { history: 'replace' });
  releaseArrival();
  window.addEventListener('keydown', onKeydown);
  window.__steepleReady = true;
}

function onKeydown(event) {
  if (event.key !== 'Escape' || event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
  const dialogs = document.querySelectorAll('#ui [role="dialog"], #ui dialog[open], #ui [data-modal="open"]');
  if ([...dialogs].some((node) => node.checkVisibility ? node.checkVisibility() : node.offsetParent !== null)) return;
  if (state.view === 'letter' || state.view === 'journal') {
    event.preventDefault();
    bus.emit('inbox:back');
    return;
  }
  if (state.view === 'room' || state.view === 'venue') {
    event.preventDefault();
    leaveSpace();
  } else if (state.view === 'desk') {
    event.preventDefault();
    setView('village');
  }
}

boot().catch((failure) => console.error('[steeple] Boot failed outright.', failure));
