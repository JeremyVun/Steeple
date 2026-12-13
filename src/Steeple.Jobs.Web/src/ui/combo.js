// A searchable list (design §16.6): an input with role="combobox" and its
// listbox drawn in the page flow beneath it, so a phone keyboard cannot cover
// it. A closed list takes only its own entries; an open one takes any text and,
// when nothing in it matches, offers what was typed as its one row.
//
// The list is redrawn in place while the person types; the page is written out
// again only when a choice is made.
//
// A box with `search` has no entries of its own: its rows are what `search`
// finds for the text, asked for once the typing pauses.

import { esc } from '../data/vocab.js';

const fold = (text) => String(text ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/* Edits to turn one text into the other, a swap of neighbours counting as one. */
function distance(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i].concat(Array(b.length).fill(0)));
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[a.length][b.length];
}

const starts = (name) => [...name].map((_, at) => at).filter((at) => at === 0 || !/[a-z0-9]/.test(name[at - 1]));

/* Whether a word of the entry begins with a near spelling of what was typed: "calvery", "Bapist", "Chruch". */
function near(name, want) {
  if (want.length < 4) return false;
  const allowed = want.length < 8 ? 1 : 2;
  return starts(name).some((at) => [-1, 0, 1].some((more) => {
    const part = name.slice(at, at + want.length + more);
    return part.length >= want.length - 1 && distance(part, want) <= allowed;
  }));
}

/* Entries with a word that starts with what was typed, ignoring case and accents;
   those whose first word does come first, and near spellings after them. */
export function matching(options, typed) {
  const want = fold(typed).trim();
  if (!want) return options;
  const found = options.filter(([, label]) => {
    const name = fold(label);
    return starts(name).some((at) => name.startsWith(want, at));
  });
  const leads = ([, label]) => fold(label).startsWith(want);
  const close = options.filter((entry) => found.indexOf(entry) === -1 && near(fold(entry[1]), want));
  return found.filter(leads).concat(found.filter((entry) => !leads(entry)), close);
}

/** The entry whose words are exactly what was typed, or null. */
export function exact(options, typed) {
  const want = fold(typed).trim();
  return want ? options.find(([, label]) => fold(label) === want) ?? null : null;
}

/**
 * @typedef {object} Combo
 * @property {string} field     the draft field it fills
 * @property {string} label
 * @property {Array<[string,string]>} options  [value, label]
 * @property {boolean} [open]   any text is accepted (tradition)
 * @property {string} [placeholder]
 * @property {number} [max]     the longest text the box takes
 * @property {(text:string, signal:AbortSignal)=>Promise<Array<{label:string}>>} [search]  finds the rows for a text, in place of `options`
 * @property {()=>boolean} [chosen]   whether a searched box's text is a row that was chosen
 * @property {(text:string)=>string} [nothing]  the one line a searched box shows when nothing is found
 * @property {string} [searching]  the one line it shows while an answer is slow to come
 * @property {(error:unknown)=>string} [failed]  the one line it shows when the search could not be made
 */

export const SEARCH_FROM = 3;
const SEARCH_WAIT = 140;
const SLOW_AFTER = 160;
export const LANDING_MS = 400;

function rows(spec, typed) {
  const found = matching(spec.options, typed);
  const own = spec.open && String(typed ?? '').trim() && !found.length;
  const all = found.map(([value, label]) => ({ value, label, say: label }));
  if (own) {
    const text = String(typed).trim();
    all.push({ value: text, label: text, say: 'Use “' + text + '”' });
  }
  return all;
}

const optionHTML = (spec, i, active, value, label, say) => '<li class="js-combo__opt' + (i === active ? ' is-active' : '') + '" role="option" id="js-f-'
  + spec.field + '-opt-' + i + '" aria-selected="' + (i === active) + '" data-act="combo-pick" data-combo="' + spec.field + '" data-value="' + esc(value)
  + '" data-label="' + esc(label) + '">' + esc(say) + '</li>';

/* A searched box's rows: what was found, or the one line saying nothing was. A row's value is its place among them. */
function foundHTML(spec, found, active) {
  if (!found.rows.length) return '<li class="js-combo__none" role="presentation">' + esc(found.say ?? spec.nothing(found.text)) + '</li>';
  return found.rows.map((row, i) => optionHTML(spec, i, active, i, row.label, row.label)).join('');
}

export function rowsHTML(spec, typed, active) {
  let list = rows(spec, typed);
  // A closed list with nothing like the text shows all it holds rather than an empty box.
  const none = !list.length;
  if (none) list = spec.options.map(([value, label]) => ({ value, label, say: label }));
  return (none ? '<li class="js-combo__none" role="presentation">Nothing matches “' + esc(String(typed).trim()) + '”. Choose one of these.</li>' : '')
    + list.map((row, i) => optionHTML(spec, i, active, row.value, row.label, row.say)).join('');
}

/**
 * @param {Combo} spec
 * @param {string} shown  the text in the box
 * @param {string} [error]
 */
export function comboHTML(spec, shown, error) {
  const id = 'js-f-' + spec.field;
  return '<label class="js-label" for="' + id + '">' + esc(spec.label) + '</label>'
    + '<div class="js-combo">'
    + '<input class="js-input js-combo__input' + (spec.search ? ' js-combo__input--search' : '') + '" id="' + id + '" data-combo="' + spec.field + '" type="text" role="combobox" '
    + 'aria-autocomplete="list" aria-expanded="false" aria-controls="' + id + '-list" autocomplete="off" spellcheck="false" '
    + (spec.placeholder ? 'placeholder="' + esc(spec.placeholder) + '" ' : '') + (spec.max ? 'maxlength="' + spec.max + '" ' : '')
    + 'value="' + esc(shown) + '"' + (error ? ' aria-invalid="true" aria-describedby="js-err-' + spec.field + '"' : '') + '>'
    + '<ul class="js-combo__list" id="' + id + '-list" role="listbox" aria-label="' + esc(spec.label) + '" tabindex="-1" hidden></ul></div>'
    + '<p class="js-q__error" role="alert" id="js-err-' + spec.field + '"' + (error ? '' : ' hidden') + '>' + esc(error || '') + '</p>';
}

/**
 * Wire every combobox under `root`. `specOf(field)` gives a box's spec;
 * `picked(field, value, label)` is told of a choice (for a searched box the value is
 * the row found), and `typed(field, text)` of each change to the text. `answer.hold(field)` takes the box's answer before
 * typing changes it, and `answer.putBack(field, held)` restores it on Escape and
 * returns the text the box shows for it.
 */
export function install(root, specOf, picked, typed, answer) {
  // `whole`: the box was opened, not typed in, so a choice already made shows among all the others.
  // `pressing`: the box was given the focus by a press still under way, so its list waits for the press to end.
  // `held`: the answer the open box had, while it is typed in.
  // `found`: what a searched box's last answer was, and for which text; `say` is its one line when that is not "nothing found",
  // and `passing` marks the line that only waits for the answer. `asked` counts the questions, so an older answer is dropped.
  // `down`: a press is under way, so the page is not scrolled under it; `raise` is the box whose question waits for the press to end.
  const state = {
    field: null, active: -1, quiet: null, whole: false, pressing: null, held: null, found: null, asked: 0, timer: 0, slow: 0, down: false, raise: null,
    landedAt: 0, request: null,
  };

  const phone = () => window.matchMedia('(max-width: 860px)').matches;

  /* On a phone an open list makes the page taller and its question is scrolled to the top. Closed, the list would leave
     the page shorter than where it stands and the browser would pull the page up, so the page keeps the height it
     needs and gives it up as the person scrolls back up. */
  function holdFloor() {
    if (!phone()) return;
    root.style.minHeight = root.offsetHeight + 'px';
    window.addEventListener('scroll', lowerFloor, { passive: true });
  }

  function lowerFloor() {
    if (!root.style.minHeight) return;
    const needed = root.getBoundingClientRect().height + window.scrollY + window.innerHeight - document.documentElement.scrollHeight;
    if (window.scrollY > 0 && phone()) {
      root.style.minHeight = needed + 'px';
      if (root.offsetHeight <= needed + 0.5) return;
    }
    root.style.minHeight = '';
    window.removeEventListener('scroll', lowerFloor);
  }

  const inputOf = (field) => root.querySelector('#js-f-' + field);
  const listOf = (field) => root.querySelector('#js-f-' + field + '-list');

  /* On a phone the keyboard takes the lower half of the screen and the way on is pinned above it: the question goes to the
     top, its label still in view, so its rows are in the room that is left. A page too short to scroll that far is given the height. */
  function raise(field) {
    if (!phone()) return;
    if (state.down) { state.raise = field; return; }
    const label = root.querySelector('label[for="js-f-' + field + '"]') || inputOf(field);
    if (!label) return;
    const by = label.getBoundingClientRect().top - 12;
    const short = () => by - (document.documentElement.scrollHeight - window.innerHeight - window.scrollY);
    // Twice: a screen taller than its step takes up the first of the height before the page grows.
    for (let turn = 0; turn < 2 && short() > 0; turn += 1) {
      root.style.minHeight = root.offsetHeight + short() + 'px';
      window.addEventListener('scroll', lowerFloor, { passive: true });
    }
    window.scrollBy(0, by);
  }

  function draw(field) {
    const input = inputOf(field);
    const list = listOf(field);
    const spec = specOf(field);
    if (!input || !list || !spec) return;
    if (spec.search && !state.found) { shut(field); return; }
    const closed = list.hidden;
    list.innerHTML = spec.search ? foundHTML(spec, state.found, state.active)
      : rowsHTML(spec, state.whole && exact(spec.options, input.value) ? '' : input.value, state.active);
    // The one line saying nothing was found is drawn in the page's flow, so it never lies over the step's way on.
    list.classList.toggle('is-none', !!spec.search && !state.found.rows.length && !state.found.passing);
    list.hidden = false;
    if (spec.search && !phone()) {
      const room = input.getBoundingClientRect().top - root.getBoundingClientRect().top;
      list.classList.toggle('is-above', room >= list.offsetHeight + 8);
    }
    input.setAttribute('aria-expanded', 'true');
    holdFloor();
    // A searched box's rows come after the box was opened, and may be the first thing under it.
    if (closed && spec.search) raise(field);
    const active = list.querySelector('.is-active');
    if (active) {
      input.setAttribute('aria-activedescendant', active.id);
      const row = active.getBoundingClientRect();
      const box = list.getBoundingClientRect();
      if (row.top < box.top) list.scrollTop -= box.top - row.top;
      else if (row.bottom > box.bottom) list.scrollTop += row.bottom - box.bottom;
    } else {
      input.removeAttribute('aria-activedescendant');
    }
  }

  function shut(field) {
    const input = inputOf(field);
    const list = listOf(field);
    if (list) { list.hidden = true; list.innerHTML = ''; list.classList.remove('is-none'); }
    lowerFloor();
    if (input) { input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); }
  }

  function cancelSearch() {
    window.clearTimeout(state.timer);
    window.clearTimeout(state.slow);
    state.request?.abort();
    state.request = null;
    state.asked += 1;
  }

  /* `leaving`: the box lost the focus. A line saying nothing was found stays under it then: taken away, whatever is
     below would move up from under the press that took the focus, and the press would land on nothing. */
  function close(field, leaving = false) {
    const stays = leaving && state.field === field && state.found?.rows.length === 0 && !state.found.passing && !!specOf(field)?.search;
    if (stays) inputOf(field)?.setAttribute('aria-expanded', 'false');
    else shut(field);
    cancelSearch();
    state.found = null;
    if (state.field === field) state.field = null;
    state.active = -1;
    state.held = null;
  }

  /* Ask for a searched box's rows once the typing has paused for `wait`. The rows shown stay until the answer is in;
     with none to show, an answer slow to come is waited for in words. A search that could not be made says so: it found nothing out. */
  function ask(field, wait) {
    const spec = specOf(field);
    const text = (inputOf(field)?.value ?? '').trim();
    cancelSearch();
    if (!state.found?.rows.length) state.found = null;
    const turn = state.asked;
    if (text.length < SEARCH_FROM) { state.found = null; return; }
    const mine = () => turn === state.asked && state.field === field;
    const show = (found) => {
      if (!mine()) return;
      window.clearTimeout(state.slow);
      state.request = null;
      const moved = found.rows.some((row, i) => row.label !== state.found?.rows[i]?.label);
      state.found = found;
      state.active = found.rows.length && !state.whole ? 0 : -1;
      if (moved) state.landedAt = performance.now();
      draw(field);
    };
    state.timer = window.setTimeout(() => {
      if (spec.searching) {
        state.slow = window.setTimeout(() => {
          if (!mine() || state.found?.rows.length) return;
          state.found = { text, rows: [], say: spec.searching, passing: true };
          draw(field);
        }, SLOW_AFTER);
      }
      state.request = new AbortController();
      spec.search(text, state.request.signal).then((rows) => show({ text, rows }), (error) => show({ text, rows: [], say: spec.failed?.(error) }));
    }, wait);
  }

  const settled = (spec, input) => (spec.search ? !!spec.chosen?.() : !!exact(spec.options, input.value));

  function open(field) {
    if (state.field && state.field !== field) close(state.field);
    state.field = field;
    state.active = -1;
    state.whole = true;
    const input = inputOf(field);
    const spec = specOf(field);
    if (spec?.search) ask(field, 0);
    draw(field);
    raise(field);
    // A choice already made is replaced by what is typed next. The caret is set otherwise: after a tap Chrome can leave its selection in the last box typed in, and drop what is typed here.
    if (!input || !spec) return;
    if (settled(spec, input)) input.select();
    else input.setSelectionRange(input.value.length, input.value.length);
  }

  function choose(field, value, label) {
    close(field);
    // The box gets the focus back once the page is written out again; that is not a reason to open the list.
    state.quiet = field;
    picked(field, value, label);
    state.quiet = null;
  }

  /* The choice a row stands for: an entry's value, or the place a searched box found. */
  function chooseRow(row) {
    const field = row.getAttribute('data-combo');
    const found = specOf(field)?.search ? state.found?.rows[Number(row.getAttribute('data-value'))] : null;
    if (specOf(field)?.search && !found) return;
    choose(field, found ?? row.getAttribute('data-value'), row.getAttribute('data-label'));
  }

  // Nothing on the page may move between the press's down and up, or the up lands elsewhere and the box takes no typing.
  root.addEventListener('pointerdown', (event) => {
    const field = event.target.getAttribute?.('data-combo');
    state.pressing = field && event.target.tagName === 'INPUT' && document.activeElement !== event.target ? field : null;
  });

  document.addEventListener('pointerdown', () => { state.down = true; }, true);
  for (const kind of ['pointerup', 'pointercancel']) {
    document.addEventListener(kind, () => {
      state.down = false;
      const waiting = state.raise;
      state.raise = null;
      if (waiting && state.field === waiting) raise(waiting);
    }, true);
  }

  // A press on a box whose list is closed opens it, whether the press gave the box the focus or found it there.
  root.addEventListener('click', (event) => {
    const field = event.target.getAttribute?.('data-combo');
    const input = event.target;
    if (!field || input.tagName !== 'INPUT') return;
    state.pressing = null;
    if (state.field === field || document.activeElement !== input) return;
    open(field);
    // A mouse press ends by putting the caret where it landed, after the click and over the selection `open` made: the
    // choice is selected again, so what is typed next replaces it as it does after a tap or Tab.
    window.setTimeout(() => {
      const spec = specOf(field);
      if (spec && state.field === field && document.activeElement === input && input.selectionStart === input.selectionEnd && settled(spec, input)) input.select();
    }, 0);
  });

  root.addEventListener('focusin', (event) => {
    const field = event.target.getAttribute?.('data-combo');
    if (!field || event.target.tagName !== 'INPUT') return;
    if (state.quiet === field) { state.quiet = null; return; }
    if (state.pressing === field) return;
    open(field);
  });

  root.addEventListener('focusout', (event) => {
    const field = event.target.getAttribute?.('data-combo');
    if (field && event.target.tagName === 'INPUT') {
      close(field, true);
      // Text that is an entry in another letter case is that entry.
      const spec = specOf(field);
      const hit = spec && !spec.search ? exact(spec.options, event.target.value) : null;
      if (hit && event.target.value.trim() !== hit[1]) {
        event.target.value = hit[1];
        typed(field, hit[1]);
      }
    }
    if (state.pressing === field) state.pressing = null;
  });

  // A press on a row must not take the focus from the box, or the row is gone before the click lands.
  root.addEventListener('mousedown', (event) => {
    if (event.target.closest('.js-combo__list')) event.preventDefault();
  });

  root.addEventListener('input', (event) => {
    const field = event.target.getAttribute?.('data-combo');
    if (!field || event.target.tagName !== 'INPUT') return;
    if (state.field !== field || !state.held) state.held = { field, answer: answer.hold(field) };
    typed(field, event.target.value);
    state.field = field;
    state.whole = false;
    const spec = specOf(field);
    if (spec.search) {
      state.active = -1;
      ask(field, SEARCH_WAIT);
    } else state.active = event.target.value.trim() && rows(spec, event.target.value).length ? 0 : -1;
    draw(field);
  });

  return {
    /** Keys for an open box; true when the key was its own. */
    keydown(event) {
      const field = event.target.getAttribute?.('data-combo');
      if (!field || event.target.tagName !== 'INPUT') return false;
      const list = listOf(field);
      const count = list ? list.querySelectorAll('[role="option"]').length : 0;
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        if (state.field !== field) open(field);
        if (!count) return true;
        const step = event.key === 'ArrowDown' ? 1 : -1;
        state.active = state.active === -1 ? (step === 1 ? 0 : count - 1) : (state.active + step + count) % count;
        draw(field);
        event.preventDefault();
        return true;
      }
      if (event.key === 'Enter' && state.field === field && state.active !== -1) {
        const row = list.querySelector('.is-active');
        if (row) chooseRow(row);
        event.preventDefault();
        return true;
      }
      if (event.key === 'Escape' && state.field === field) {
        if (state.held?.field === field) event.target.value = answer.putBack(field, state.held.answer);
        close(field);
        event.preventDefault();
        return true;
      }
      return false;
    },
    pick(el) {
      // Rows a search has just drawn or replaced take no press for 400 ms (E1): it was aimed at what they landed over.
      if (specOf(el.getAttribute('data-combo'))?.search && performance.now() - state.landedAt < LANDING_MS) return;
      chooseRow(el);
    },
    /** The focus the form gives `field` next does not open its list; a press or typing still does. */
    calm(field) {
      state.quiet = field;
      window.setTimeout(() => { if (state.quiet === field) state.quiet = null; }, 0);
    },
  };
}
