// Addresses. The path names the screen; the query string carries the board's
// state (place, filters, list or map, the selected role), so every address
// loads directly and survives a reload (design §9).
//
// The route table here and in nginx.conf list the same addresses. A new screen
// is added in both.

const enc = (value) => encodeURIComponent(value).replace(/%3A/g, ':').replace(/%2C/g, ',');

/**
 * @param {string} pathname
 * @returns {{screen:string, slug?:string, jobId?:string, applicationId?:string}|null}
 *   null for an address this site does not have.
 */
export function match(pathname) {
  try {
    return matchPath(pathname);
  } catch {
    // A percent sign the browser cannot decode (/posted/%ff) is an address this site does not have.
    return null;
  }
}

function matchPath(pathname) {
  const path = pathname.replace(/\/+$/, '') || '/';
  if (path === '/' || path === '/index.html') return { screen: 'browse' };
  let m = /^\/role\/([^/]+)$/.exec(path);
  if (m) return { screen: 'browse', slug: decodeURIComponent(m[1]) };
  m = /^\/role\/([^/]+)\/apply$/.exec(path);
  if (m) return { screen: 'apply', slug: decodeURIComponent(m[1]) };
  if (path === '/post') return { screen: 'post' };
  if (path === '/applied') return { screen: 'applied' };
  if (path === '/posted') return { screen: 'posted' };
  m = /^\/posted\/([^/]+)(?:\/applications)?$/.exec(path);
  if (m) return { screen: 'posted', jobId: decodeURIComponent(m[1]) };
  m = /^\/posted\/([^/]+)\/applications\/([^/]+)$/.exec(path);
  if (m) return { screen: 'posted', jobId: decodeURIComponent(m[1]), applicationId: decodeURIComponent(m[2]) };
  return null;
}

/** The address as state: the screen, and the board's place, filters and view. */
export function read(location = window.location) {
  const route = match(location.pathname);
  const p = new URLSearchParams(location.search);
  const list = (key) => (p.get(key) ? p.get(key).split(',') : []);
  return {
    route,
    at: p.get('at'),
    around: p.get('around'),
    filters: {
      role: list('r'), employer: list('e'), grades: list('g'), hours: list('h'),
      pay: p.get('pay') === '1', housing: p.get('housing') === '1', tradition: p.get('t') || '',
      query: (p.get('q') || '').trim().slice(0, 100).toWellFormed(),
    },
    selected: p.get('role'),
    edit: p.get('edit'),
    view: p.get('view') === 'map' ? 'map' : 'list',
  };
}

/**
 * @param {{screen:string, openId?:string|null, selectedId?:string|null, applyId?:string|null,
 *          jobId?:string|null, applicationId?:string|null, whereId?:string|null, regionId:string,
 *          around?:string|null, filters:object, view:string}} s
 */
export function write(s) {
  let path = '/';
  if (s.screen === 'apply' && s.applyId) path = '/role/' + encodeURIComponent(s.applyId) + '/apply';
  else if (s.screen === 'post') path = '/post';
  else if (s.screen === 'applied') path = '/applied';
  else if (s.screen === 'posted') {
    path = '/posted' + (s.jobId ? '/' + encodeURIComponent(s.jobId) : '')
      + (s.jobId && s.applicationId ? '/applications/' + encodeURIComponent(s.applicationId) : '');
  } else if (s.openId) path = '/role/' + encodeURIComponent(s.openId);

  const p = [];
  const add = (key, value) => { p.push(key + '=' + enc(value)); };
  const f = s.filters;
  if (s.screen === 'post' && s.editId) add('edit', s.editId);
  if (s.whereId && s.whereId !== s.regionId) add('at', s.whereId);
  if (s.around) add('around', s.around);
  if (f.role.length) add('r', f.role.join(','));
  if (f.employer.length) add('e', f.employer.join(','));
  if (f.grades.length) add('g', f.grades.join(','));
  if (f.hours.length) add('h', f.hours.join(','));
  if (f.pay) add('pay', '1');
  if (f.housing) add('housing', '1');
  if (f.tradition) add('t', f.tradition);
  if (f.query) add('q', f.query);
  if (s.selectedId && s.selectedId !== s.openId && s.selectedId !== s.applyId) add('role', s.selectedId);
  if (s.view === 'map') add('view', 'map');
  return path + (p.length ? '?' + p.join('&') : '');
}

/** The clean public address of a role, for sharing. */
export function roleAddress(slug) {
  return window.location.origin + '/role/' + encodeURIComponent(slug);
}

// Emails link to /?goto=<path> (design §9). Only this site's own addresses are
// followed; anything else is dropped from the address and ignored.
const GOTO = [/^\/posted(\/[^/?#]+(\/applications(\/[^/?#]+)?)?)?$/, /^\/role\/[^/?#]+$/, /^\/applied(\?role=[^&#]+)?$/];

export function resolveGoto() {
  const p = new URLSearchParams(window.location.search);
  const goto = p.get('goto');
  if (goto == null) return;
  const known = GOTO.some((pattern) => pattern.test(goto));
  p.delete('goto');
  const rest = p.toString();
  window.history.replaceState(window.history.state, '', known ? goto : window.location.pathname + (rest ? '?' + rest : ''));
}
