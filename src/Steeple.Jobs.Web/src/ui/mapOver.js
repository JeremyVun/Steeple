// What sits over the map: the way out of a focused place, the one-line note,
// and on a phone the card for the selected role or the pressed town.

import { board, inPhrase, inWhere, parentOf, theName, townKey } from '../data/board.js';
import { filterCount, matches } from '../data/listing.js';
import { esc, plural } from '../data/vocab.js';
import { S, isFocused, isHome, isPhone, isStacked, isTowns, job } from '../state.js';
import { rowHTML } from './browse.js';
import { ICON } from './icons.js';

/* Where a place has roles but the filters leave every one out, the map
   draws them in outline rather than going blank. */
export function leftOut(m) {
  if (m.hidden.length) return m.hidden;
  if (m.here.length || !filterCount(S.filters) || S.where.kind === 'nation') return [];
  const frameWhere = isTowns() ? parentOf(S.where) : S.where;
  return board.jobs.filter((j) => !j.noFixedPlace && !matches(j, S.filters) && inWhere(j, frameWhere));
}

export function mapOverHTML(m) {
  const parent = parentOf(S.where);
  let html = '';
  /* The account screens and posting are not browsing a place. With a role open beside the list the map
     is too narrow to hold the way out, and the list's count line offers it. */
  const roleBeside = S.open && !isPhone() && !isStacked();
  if (parent && !isHome() && S.screen === 'browse' && !roleBeside) {
    html += '<button type="button" class="js-mapout" id="js-mapout" data-act="where-out">' + ICON.back
      + '<span>All of ' + esc(theName(parent)) + '</span></button>';
  }
  const selected = job(S.selectedId);
  let card = '';
  if (isPhone()) {
    /* A pressed mark's roles, in a sheet at the map's foot; the map stays where it is. */
    const close = '<button type="button" class="js-iconbtn" id="js-mapcard-close" data-act="sheet-close" aria-label="Close">' + ICON.x + '</button>';
    if (S.mapSheet && (isTowns() || (S.where.kind === 'place' && !isHome()))) {
      const here = m.here;
      card = here.length === 1
        ? '<div class="js-mapcard js-mapcard--one" id="js-mapcard"><div class="js-mapcard__rows">' + rowHTML(here[0]) + '</div>' + close + '</div>'
        : '<div class="js-mapcard" id="js-mapcard"><div class="js-mapcard__head"><h2 class="js-mapcard__name">'
          + (here.length ? esc(plural(here.length, 'role') + ' ' + inPhrase(S.where)) : esc(S.where.label)) + '</h2>' + close
          + '</div><div class="js-mapcard__rows">'
          + (here.length ? here.map((j) => rowHTML(j)).join('') : '<p class="js-mapcard__none">No roles here match your filters.</p>')
          + '</div></div>';
    } else if (selected && !selected.noFixedPlace) {
      const others = board.jobs.filter((o) => !o.noFixedPlace && o.id !== selected.id && townKey(o) === townKey(selected) && matches(o, S.filters)).length;
      card = '<div class="js-mapcard js-mapcard--one" id="js-mapcard"><div class="js-mapcard__rows">' + rowHTML(selected) + '</div>'
        + '<button type="button" class="js-iconbtn" data-act="deselect" aria-label="Clear the selected role">' + ICON.x + '</button>'
        + (others ? '<button type="button" class="js-mapcard__more" data-act="where-id" data-id="town:' + townKey(selected) + '">'
          + plural(others, 'more role') + ' in ' + esc(selected.city) + '</button>' : '')
        + '</div>';
    }
  }
  let note = '';
  const keyed = m.hidden.length || (!m.here.length && leftOut(m).length);
  if (board.status !== 'ready' || !board.jobs.length) {
    note = '';
  } else if (m.hidden.length) {
    note = '<p class="js-mapnote js-mapnote--keyed" id="js-mapnote"><span class="js-mapnote__key"></span><span>Outlined places have roles outside your filters.</span></p>';
  } else if (!m.here.length && leftOut(m).length) {
    note = '<p class="js-mapnote js-mapnote--keyed" id="js-mapnote"><span class="js-mapnote__key"></span><span>No roles here match your filters. '
      + 'Outlined places have roles outside your filters.</span></p>';
  } else if (!m.here.length && m.total) {
    note = '<p class="js-mapnote" id="js-mapnote">No roles ' + esc(inPhrase(S.where)) + (filterCount(S.filters) ? ' match your filters.' : ' yet.') + '</p>';
  } else if (m.remote.length && !isFocused() && S.screen === 'browse') {
    note = '<p class="js-mapnote" id="js-mapnote">' + plural(m.remote.length, 'remote role') + (m.remote.length === 1 ? ' is' : ' are')
      + ' not on the map. <a href="' + esc(window.location.pathname + window.location.search) + '#js-remote" data-act="show-remote">See '
      + (m.remote.length === 1 ? 'it' : 'them') + ' in the list</a></p>';
  }
  return html + '<div class="js-mapfoot">' + (card && !keyed ? '' : note) + card + '</div>';
}
