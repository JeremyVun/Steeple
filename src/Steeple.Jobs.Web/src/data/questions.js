// The two question lists. A form is drawn from its list: adding, removing or
// rewording a question is one entry here and no API or schema change (design
// §4, "Extending the forms"). Answers to questions beyond pay, closing date and
// statement of faith travel in `extra`, keyed by question id.

/* What an entry can carry:

      kind      what is drawn: longText, email, file, notice, payRange, date, choice
      ask       the wording; {employer} is filled in
      askFound  employer side: the wording when an imported listing left it out
      why       one line on why it is asked
      hint      placeholder or help under the field
      from      'accountEmail': filled in from the signed-in account, and editable
      mayLeave  true if the person may go on without answering
      leave     the label of the way past it
      leftSays  what the other side sees when it is left
      when      { role: <field>, is: <value> }: asked only for such roles
      options   choice and date: fixed answers, each { value, label, says }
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

export const POST_QUESTIONS = [
  {
    id: 'pay', fact: 'Pay', kind: 'payRange',
    ask: 'What does the role pay?', askFound: 'Your listing does not state pay.',
    why: 'Seekers look at pay first.',
    mayLeave: true, leave: 'I don’t know yet', leftSays: 'Pay not stated',
  },
  {
    id: 'closes', fact: 'Closes', kind: 'date',
    ask: 'When do applications close?', askFound: 'When do applications close?',
    why: 'A date tells seekers how soon to apply.',
    options: [{ value: 'none', label: 'No closing date', says: 'Open until filled' }],
    mayLeave: true, leave: 'I don’t know yet', leftSays: 'Closing date not stated',
  },
  {
    id: 'sof', fact: 'Statement of faith', kind: 'choice',
    ask: 'Must the person you hire agree with a statement of faith?',
    askFound: 'Must the person you hire agree with a statement of faith?',
    why: 'Many churches and schools ask this of staff, and seekers want to know before they apply. If you are not sure, leave it and ask your pastor or elders.',
    options: [
      { value: 'yes', label: 'Yes', says: 'Applicants must agree' },
      { value: 'no', label: 'No', says: 'Not required' },
    ],
    mayLeave: true, leave: 'I don’t know', leftSays: 'Not mentioned in the listing',
    leftSaysLong: 'Statement of faith: not mentioned in the listing',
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
