// What the page is showing. One object, changed by the actions in app.js and
// read by the screens.

import { REGION_ID, board, jobById, wherePlace } from './data/board.js';
import { emptyFilters, listModel } from './data/listing.js';

export const S = {
  /** 'browse' | 'apply' | 'post' | 'posted' | 'applied' */
  screen: 'browse',
  view: 'list',
  where: wherePlace(REGION_ID),
  filters: emptyFilters(),
  finding: null,
  filtersOpen: false,
  whereOpen: false,
  whereQuery: '',
  whereActive: 0,
  /** The text being looked up with the API, and the text it could not find. */
  whereBusy: null,
  whereMiss: null,
  selectedId: null,
  /** Whether a mark was pressed for the place shown: on a phone its roles are in a sheet over the map. */
  mapSheet: false,
  /** The place held before the sheet's first mark was pressed: `{id, around}`. */
  sheetFrom: null,
  open: false,
  /** A role address whose role is not listed. */
  missingId: null,
  applyId: null,
  /** The application being written (ui/apply.js). */
  apply: null,
  /** The role being written or edited (ui/post.js), and the id of one being edited. */
  post: null,
  postEditId: null,
  postedJobId: null,
  postedApplicationId: null,
  /** What is open on a posted role: replies, the résumé viewer, the reopen question (ui/posted.js). */
  posted: null,
  /** Whether the list of roles applied for has opened its first role yet. */
  appliedShown: false,
  /** The delete-account dialog: { status: 'ask' | 'busy' | 'failed' | 'done' }. */
  dialog: null,
  /** The header's account menu, and the sign-in panel opened from the header. */
  accountOpen: false,
  /** What the menu's "Sign out" would discard, while it asks first: 'new' or 'edit' (ui/post.js `unsaved`), 'apply' or 'change' (ui/apply.js, ui/sent.js). */
  accountAsk: null,
  signInOpen: false,
};

const phoneQuery = window.matchMedia('(max-width: 860px)');
// Too narrow for list, role and map side by side: the role opens across the
// lower part of the map instead (styles/app.css, the same breakpoints).
const stackedQuery = window.matchMedia('(min-width: 861px) and (max-width: 1179px)');

export const isPhone = () => phoneQuery.matches;
export const isStacked = () => stackedQuery.matches;

export const job = (id) => (id ? jobById(id) : null);
export const model = () => listModel(S.where, S.filters);
export const isHome = () => S.where.kind === 'place' && S.where.id === REGION_ID;
export const isFocused = () => !isHome() && S.where.kind !== 'nation';
export const isTowns = () => S.where.kind === 'town' || S.where.kind === 'towns';
export const boardEmpty = () => board.status === 'ready' && !board.jobs.length;
