import { esc } from './vocab.js';

// The apply form is drawn from APPLY_QUESTIONS: adding, removing or rewording a
// question is one entry here and no API or schema change (design §4). The
// posting form's fields are fixed in its steps (design §16).

/* What an entry can carry:

      kind      what is drawn: text, longText, email, file, or agree (the statement, above the button whose press agrees to it)
      ask       the label; {employer} is filled in
      hint      placeholder, or the words beside a file button
      send      the button's words when the question is asked
      from      'accountEmail': filled in from the signed-in account, and changed on request
      missing   what Send says beside the field when it is empty; for agree, what the API's refusal for want of agreeing says
      invalid   what Send says beside an email address that is not one
      when      { role: <field>, is: <value> }: asked only for such roles.
                { account: 'nameless' }: asked only when the account has no real name
 */

export const APPLY_QUESTIONS = [
  { id: 'name', kind: 'text', ask: 'Your name', when: { account: 'nameless' }, missing: 'Enter your name.' },
  {
    id: 'note', kind: 'longText', ask: 'Your note', hint: 'A few lines on why this role and what you would bring.',
    missing: 'Write a note.',
  },
  { id: 'resume', kind: 'file', ask: 'Résumé', hint: 'PDF or Word', accept: '.pdf,.doc,.docx', missing: 'Add your résumé.' },
  {
    id: 'statement', kind: 'agree', ask: 'Statement of faith', send: 'Agree and send application',
    when: { role: 'statementOfFaith', is: true }, missing: 'To apply, you need to agree with this statement.',
  },
  {
    id: 'replyEmail', kind: 'email', ask: 'Reply email', from: 'accountEmail',
    missing: 'Enter an email address for replies.', invalid: 'Enter a valid email address.',
  },
];

/** `who.nameless`: the account's name is empty, or is the part of its email address before the @. */
export function asked(question, role, who) {
  if (!question.when) return true;
  if (question.when.account === 'nameless') return !!who?.nameless;
  return role[question.when.role] === question.when.is;
}

export function fill(text, vars) {
  return String(text || '').replace(/\{(\w+)\}/g, (all, key) => (vars[key] == null ? '' : vars[key]));
}

/* Steeple's statement of faith, which an organization confirms and an
   applicant agrees with when a role asks. This is the one place the wording
   lives. `version` is the API's JobStatement.CurrentVersion for this wording
   and is what publishing and applying send; change the two together. */
export const STATEMENT = {
  version: '2026-11-21',
  text: 'We worship one God in three persons: Father, Son and Holy Spirit. '
    + 'We confess Jesus Christ as God and Savior, as the Scriptures teach.',
};

/** The line under a role's quoted statement. RoleDocumentRenderer prints the same. */
export function statementWho(organization) {
  const name = String(organization || '').trim();
  return 'Steeple’s statement of faith. Every organization on Steeple agrees with it'
    + (name ? ', and ' + name + ' asks applicants to agree too.' : '.');
}

export function statementWhoHTML(organization) {
  return '<p class="js-statement__who">' + esc(statementWho(organization)) + '</p>';
}

/** The control that opens the statement in place. RoleDocumentRenderer prints the same markup. */
export function statementHTML(organization, open = false) {
  return '<details class="js-statement"' + (open ? ' open' : '') + '><summary><span class="js-statement__show">Read the statement</span>'
    + '<span class="js-statement__hide">Hide the statement</span></summary><blockquote class="js-quote">'
    + esc(STATEMENT.text) + '</blockquote>' + statementWhoHTML(organization) + '</details>';
}
