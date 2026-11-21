// The apply form is drawn from APPLY_QUESTIONS: adding, removing or rewording a
// question is one entry here and no API or schema change (design §4). The
// posting form's fields are fixed in its steps (design §16).

/* What an entry can carry:

      kind      what is drawn: longText, email, file, notice
      ask       the wording; {employer} is filled in
      why       one line on why it is asked
      hint      placeholder or help under the field
      from      'accountEmail': filled in from the signed-in account, and editable
      mayLeave  true if the person may go on without answering
      when      { role: <field>, is: <value> }: asked only for such roles
 */

export const APPLY_QUESTIONS = [
  {
    id: 'faith', kind: 'notice', when: { role: 'statementOfFaith', is: true },
    ask: '{employer} asks applicants to agree with its statement of faith.',
    why: 'Steeple does not hold that statement and will not ask you to sign it here. Say where you stand in your note, or ask them for it when they write back.',
  },
  {
    id: 'note', kind: 'longText', ask: 'Your note to {employer}',
    hint: 'A few lines on why this role and what you would bring. The résumé carries the detail.',
    mayLeave: false, missing: 'a note',
  },
  {
    id: 'replyEmail', kind: 'email', ask: 'Email address {employer} should reply to', from: 'accountEmail',
    mayLeave: false, missing: 'an email address',
  },
  {
    id: 'resume', kind: 'file', ask: 'Résumé', hint: 'One file, PDF or Word.', accept: '.pdf,.doc,.docx',
    mayLeave: false, missing: 'a résumé',
  },
];

export function asked(question, role) {
  if (!question.when) return true;
  return role[question.when.role] === question.when.is;
}

export function fill(text, vars) {
  return String(text || '').replace(/\{(\w+)\}/g, (all, key) => (vars[key] == null ? '' : vars[key]));
}

/* What an employer confirms before its first role is published: the
   statement, the label of its tick-box and the line beneath. This is the one
   place the wording lives. `version` is the API's JobStatement.CurrentVersion
   for this wording and is what publishing sends; change the two together. */
export const STATEMENT = {
  version: '2026-11-21',
  text: 'We worship one God in three persons: Father, Son and Holy Spirit. '
    + 'We confess Jesus Christ as God and Savior, as the Scriptures teach.',
  confirm: 'I confirm, on behalf of our organization, that this is what we believe.',
  note: 'Employers confirm this themselves. Steeple does not review or certify any employer’s beliefs.',
};
