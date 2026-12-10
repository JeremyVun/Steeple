// Wire tokens to words, and the formatters every screen shares. A token this
// file does not know is shown as it arrived (docs/contracts/jobs.md).

export const ROLE_LABELS = [
  ['seniorPastor', 'Senior pastor'],
  ['interimPastor', 'Interim pastor'],
  ['associatePastor', 'Associate pastor'],
  ['worship', 'Worship and music'],
  ['youth', 'Youth and students'],
  ['children', 'Children'],
  ['chaplain', 'Chaplain'],
  ['missions', 'Missions'],
  ['teacher', 'K–12 teacher'],
  ['faculty', 'Seminary and college faculty'],
  ['schoolLeader', 'School leadership'],
  ['administration', 'Administration'],
  ['operations', 'Operations'],
  ['communications', 'Communications'],
  ['other', 'Other'],
];

export const EMPLOYER_LABELS = [
  ['church', 'Churches'],
  ['denomination', 'Denominational offices'],
  ['seminaryCollege', 'Seminaries and colleges'],
  ['school', 'Christian schools'],
  ['missionBoard', 'Mission boards'],
  ['nonprofit', 'Faith-based nonprofits'],
];

/* One employer, as the posting form names its kind. */
export const KIND_LABELS = [
  ['church', 'Church'],
  ['denomination', 'Denominational office'],
  ['seminaryCollege', 'Seminary or college'],
  ['schoolK6', 'Christian school, K–6'],
  ['school712', 'Christian school, 7–12'],
  ['schoolK12', 'Christian school, K–12'],
  ['missionBoard', 'Mission board'],
  ['nonprofit', 'Faith-based nonprofit'],
];

export const SCHOOL_TYPES = ['schoolK6', 'school712', 'schoolK12'];
export const GRADE_LABELS = [['k6', 'K–6'], ['712', '7–12']];
export const GRADE_TYPES = { k6: ['schoolK6', 'schoolK12'], 712: ['school712', 'schoolK12'] };

export const HOURS_LABELS = [
  ['fullTime', 'Full-time'],
  ['partTime', 'Part-time'],
  ['interim', 'Interim'],
  ['bivocational', 'Bivocational'],
  ['contract', 'Contract'],
];

/* The posting form's list of traditions. An employer may type one not here. */
export const TRADITIONS = [
  'Anglican (ACNA)', 'Assemblies of God', 'Baptist', 'Baptist (BGAV)', 'Brethren', 'Calvary Chapel', 'Catholic',
  'Christian and Missionary Alliance', 'Christian Reformed (CRCNA)', 'Church of Christ', 'Church of God',
  'Church of the Nazarene', 'Episcopal', 'Evangelical', 'Evangelical Covenant', 'Evangelical Free',
  'Evangelical Presbyterian (EPC)', 'Foursquare', 'Free Methodist', 'Global Methodist', 'Interdenominational',
  'Lutheran (ELCA)', 'Lutheran (LCMS)', 'Mennonite', 'Non-denominational', 'Orthodox', 'Pentecostal',
  'Presbyterian (PCA)', 'Presbyterian (PCUSA)', 'Reformed Church in America', 'Southern Baptist', 'United Methodist',
  'Vineyard', 'Wesleyan',
];

export const STATES = [
  ['AL', 'Alabama'], ['AK', 'Alaska'], ['AZ', 'Arizona'], ['AR', 'Arkansas'], ['CA', 'California'], ['CO', 'Colorado'],
  ['CT', 'Connecticut'], ['DE', 'Delaware'], ['DC', 'District of Columbia'], ['FL', 'Florida'], ['GA', 'Georgia'],
  ['HI', 'Hawaii'], ['ID', 'Idaho'], ['IL', 'Illinois'], ['IN', 'Indiana'], ['IA', 'Iowa'], ['KS', 'Kansas'],
  ['KY', 'Kentucky'], ['LA', 'Louisiana'], ['ME', 'Maine'], ['MD', 'Maryland'], ['MA', 'Massachusetts'],
  ['MI', 'Michigan'], ['MN', 'Minnesota'], ['MS', 'Mississippi'], ['MO', 'Missouri'], ['MT', 'Montana'],
  ['NE', 'Nebraska'], ['NV', 'Nevada'], ['NH', 'New Hampshire'], ['NJ', 'New Jersey'], ['NM', 'New Mexico'],
  ['NY', 'New York'], ['NC', 'North Carolina'], ['ND', 'North Dakota'], ['OH', 'Ohio'], ['OK', 'Oklahoma'],
  ['OR', 'Oregon'], ['PA', 'Pennsylvania'], ['RI', 'Rhode Island'], ['SC', 'South Carolina'], ['SD', 'South Dakota'],
  ['TN', 'Tennessee'], ['TX', 'Texas'], ['UT', 'Utah'], ['VT', 'Vermont'], ['VA', 'Virginia'], ['WA', 'Washington'],
  ['WV', 'West Virginia'], ['WI', 'Wisconsin'], ['WY', 'Wyoming'],
];

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August',
  'September', 'October', 'November', 'December'];

export function labelOf(pairs, key) {
  for (let i = 0; i < pairs.length; i += 1) if (pairs[i][0] === key) return pairs[i][1];
  return key;
}

export function hoursLabel(job) {
  return labelOf(HOURS_LABELS, job.employment);
}

export function weeklyHours(hours) {
  return hours === 1 ? '1 hour a week' : hours + ' hours a week';
}

/* "Part-time, 20 hours a week"; Full-time never carries hours (RoleText.EmploymentFact). */
export function employmentFact(job) {
  const hours = job.hoursPerWeek;
  return hours != null && job.employment !== 'fullTime'
    ? hoursLabel(job) + ', ' + weeklyHours(hours)
    : hoursLabel(job);
}

/* The employer's note about hours, or null when it only repeats the figure (RoleText.HoursNote). */
export function hoursNoteBeyond(job) {
  const note = job.hoursNote;
  if (!note || !note.trim()) return null;
  const hours = job.hoursPerWeek;
  if (hours == null) return note;
  const figure = new RegExp('(?<!\\d)' + hours + '\\s*(?:hours?|hrs?)\\.?\\s*(?:a|per|each|every|/)\\s*(?:week|wk)\\b', 'gi');
  return /[\p{L}\p{N}]/u.test(note.replace(figure, '')) ? note : null;
}

export function esc(text) {
  return String(text == null ? '' : text)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/* "Town, ST", held together across a line break. */
export function townState(town, state) {
  return town + ',\u00a0' + state;
}

/* A role's street address in full, its town, state and postcode held together (RoleText.Address); null for a role with none. */
export function addressFact(job) {
  if (job.noFixedPlace || !job.addressLine) return null;
  return job.addressLine + ', ' + townState(job.city, job.state) + (job.postcode ? '\u00a0' + job.postcode : '');
}

/* An email address stays whole on its line, and breaks anywhere only when no line can hold it (styles/app.css). */
export function addressHTML(address, after) {
  return '<span class="js-addr">' + esc(address) + (after || '') + '</span>';
}

export function slug(text) {
  return String(text).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

export function plural(n, one, many) {
  return n === 1 ? '1 ' + one : n + ' ' + (many || one + 's');
}

export function cap(text) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function money(n) {
  const fixed = Number.isInteger(n) ? String(n) : n.toFixed(2);
  return '$' + fixed.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

const PERIOD = { year: 'a year', hour: 'an hour', month: 'a month' };

function isFloor(pay) {
  return pay.max == null && /or higher|at least|minimum|from\b|\+/i.test(pay.text || '');
}

/* The list's short form: a yearly figure needs no unit, the others carry theirs. */
export function payShort(pay) {
  if (!pay) return null;
  let figure = pay.max == null ? money(pay.min) : money(pay.min) + '–' + money(pay.max);
  if (isFloor(pay)) figure = 'From ' + figure;
  return pay.period === 'year' ? figure : figure + ' ' + (PERIOD[pay.period] || pay.period);
}

export function payLong(pay) {
  if (!pay) return null;
  let figure = pay.max == null ? money(pay.min) : money(pay.min) + ' to ' + money(pay.max);
  if (isFloor(pay)) figure = 'From ' + figure;
  return figure + ' ' + (PERIOD[pay.period] || pay.period);
}

const PAY_LEAD = /^(?:(?:[$\d.,*:;()\-–—/]+k?|\b(?:salary|range|annual|annually|per|year|hour|hourly|to|the|for|this|position|is|a|an)\b)\s*)+/i;

/* What the employer's own sentence about pay adds to the figures: its words
   after the figures it opens with, or the whole sentence when figures run
   through it (RoleText.PayQualifier). */
export function payQualifier(pay) {
  if (!pay || !pay.text) return null;
  const words = pay.text.toLowerCase()
    .replace(/[$\d.,*:;()\-–—/]+k?/g, ' ')
    .split(/\s+/)
    .filter((w) => w && !/^(salary|range|annual|annually|per|year|hour|hourly|to|the|for|this|position|is|k)$/.test(w));
  if (words.length < 3) return null;
  const text = pay.text.trim();
  const lead = (PAY_LEAD.exec(text) || [''])[0];
  const rest = text.slice(lead.length);
  return /\d/.test(lead) && rest && !/\d/.test(rest) ? cap(rest) : text;
}

/* US order: "December 10, 2026". */
export function dateLong(iso) {
  if (!iso) return null;
  const p = iso.split('-');
  return MONTHS[Number(p[1]) - 1] + ' ' + Number(p[2]) + ', ' + p[0];
}

export function dateShort(iso) {
  if (!iso) return null;
  const p = iso.split('-');
  return MONTHS[Number(p[1]) - 1] + ' ' + Number(p[2]);
}

const pad = (n) => (n < 10 ? '0' : '') + n;

/* An instant as the day it fell on where the reader is. */
export function localDay(instant) {
  const at = new Date(instant);
  if (Number.isNaN(at.getTime())) return null;
  return at.getFullYear() + '-' + pad(at.getMonth() + 1) + '-' + pad(at.getDate());
}

export function today() {
  return localDay(Date.now());
}

const NUMBER_WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];

export function numberWord(n) {
  return NUMBER_WORDS[n] || String(n);
}

/* "a, b and c" */
export function listed(items) {
  return items.length > 1 ? items.slice(0, -1).join(', ') + ' and ' + items[items.length - 1] : items[0] || '';
}

export function km(a, b) {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) * Math.sin(dLat / 2)
    + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 12742 * Math.asin(Math.sqrt(h));
}
