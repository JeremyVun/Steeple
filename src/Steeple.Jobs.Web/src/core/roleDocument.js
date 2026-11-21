// A role page the API rendered (docs/contracts/web-jobs.md, Serving). It is the
// same frame as index.html with three things added: the role as inert JSON, the
// role printed in the sheet, and a description, canonical address and
// structured data in the head that describe that one role.

import { keepDetail } from '../data/board.js';

const PRINTED = 'printed-role';
const arrivedAt = window.location.pathname;
const printedTitle = document.getElementById('steeple-role-bootstrap') ? document.title : null;

/** Keep the role the document carries, so the app does not ask for it again. */
export function adopt() {
  const data = document.getElementById('steeple-role-bootstrap');
  if (!data) return;
  try {
    keepDetail(JSON.parse(data.textContent));
  } catch { /* a block that cannot be read is ignored; the role is asked for as usual */ }
}

/**
 * The printed role as the open sheet, for as long as the board is still being
 * read and the address is still that role's. Its key is the one the document
 * put on the sheet, so render() leaves the print where it is.
 */
export function printedSheet(slug, boardStatus) {
  const sheet = document.getElementById('js-sheet');
  if (boardStatus !== 'loading' || !slug || !sheet) return null;
  if (sheet.getAttribute('data-key') !== PRINTED) return null;
  if (sheet.querySelector('.js-role')?.getAttribute('data-role') !== slug) return null;
  return { key: PRINTED, html: '', kind: 'role' };
}

/**
 * The head's account of the role goes when the address leaves the role. While
 * the address is the role's, the tab keeps the title the document came with: a
 * crawler that runs the app reads the title after it, and that one names the town.
 */
export function syncHead() {
  if (window.location.pathname === arrivedAt) {
    if (printedTitle) document.title = printedTitle;
    return;
  }
  document.head.querySelectorAll('[data-steeple-role-meta]').forEach((node) => node.remove());
}
