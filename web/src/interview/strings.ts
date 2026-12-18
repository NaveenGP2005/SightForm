/** Everything the app says itself. English only for now; hi-IN strings get added here. */
export const S = {
  intro: (title: string, questions: number, warnings: number) =>
    `${title}. I will ask you ${questions} questions. ` +
    (warnings ? `This form has ${warnings} warning${warnings > 1 ? 's' : ''}. ` : '') +
    'You can say skip, repeat, or stop at any time.',
  confirm: (label: string, spoken: string) => `${label}: ${spoken}. Is that right? Say yes or no.`,
  notHeard: 'I did not hear you.',
  again: 'Please say it again.',
  invalid: {
    digits: (n: string) => `I need ${n}. Please say the digits again, one by one.`,
    aadhaar: 'That Aadhaar number does not pass its check. One digit is wrong. Please say it again.',
    date: 'I need a day, month and year. For example, 5 March 1952.',
    name: 'I did not catch the name. Please say it again, or spell it letter by letter.',
    email: 'I need an email, like name at example dot com. Or say skip.',
    text: 'I did not catch that. Please say it again.',
    yesno: 'Please say yes, no, or skip.',
  },
  aadhaarGroup: (i: number) =>
    ['Say the first four digits.', 'Now the next four digits.', 'Now the last four digits.'][i]!,
  saved: 'Saved.',
  ticked: 'Ticked.',
  unticked: 'Left unticked.',
  skipped: 'Skipped.',
  skippedRequired: 'Skipped. This one is required, so please fill it by hand before you submit.',
  trapAgain: (cost: number | undefined) =>
    'Ticking it means you agree to buy it' +
    (cost ? ` and pay ${cost} rupees` : '') +
    '. Say yes to tick it, or skip to leave it.',
  refuse: {
    deny_low_confidence:
      'I cannot read this line clearly, so I will not fill it. Please ask the clerk about it.',
    deny_audit_failed: 'The safety check on this form did not finish, so I will not tick any box.',
    deny_trap_unwarned: 'I have not read you the warning for this box yet, so I will not tick it.',
    deny_signature: 'You sign here yourself. I never write in the signature box.',
    not_confirmed: 'You did not confirm it, so I left it empty.',
  },
  signature: 'After printing, sign in the signature box yourself. I never write there.',
  done: (filled: number, ticked: number, left: number) =>
    `Finished. I filled ${filled} answers, ticked ${ticked} boxes, and left ${left} empty. ` +
    'Save the P D F, then sign it.',
  stopped: 'Stopped. Nothing more will be filled.',
} as const;
