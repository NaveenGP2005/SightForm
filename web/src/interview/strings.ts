/** Everything the app says itself. English only for now; hi-IN strings get added here. */
export const S = {
  intro: (title: string, questions: number, warnings: number) =>
    `${title}. I will ask you ${questions} questions. ` +
    (warnings ? `This form has ${warnings} warning${warnings > 1 ? 's' : ''}. ` : '') +
    'You can say skip, repeat, or stop at any time.',
  confirm: (label: string, spoken: string) => `${label}: ${spoken}. Is that right? Say yes or no.`,
  notHeard: 'I did not hear you.',
  again: 'Please say it again.',
  confirmName: (label: string, name: string, letters: string) =>
    `${label}: ${name}. Spelled ${letters}. Is that right? Say yes or no.`,
  spell: {
    first: 'Let us spell it. Say each letter with a word, like N for Nagpur, A for apple. Spell your first name.',
    last: 'Now spell your surname the same way, or say skip.',
    invalid: 'I did not get the letters. Say each letter with a word, like N for Nagpur.',
  },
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
  scan: {
    intro:
      'Put the form on a dark cloth. Hold the phone flat above it, with the top of the phone pointing away from you. ' +
      'Tap the screen if you want to take the picture yourself.',
    again: 'Put a blank copy down. Scanning again.',
    cue: {
      dark: 'It is too dark. Add some light.',
      search: 'I cannot see the page. Lift the phone a little.',
      left: 'Move left.',
      right: 'Move right.',
      forward: 'Move forward.',
      back: 'Move back.',
      raise: 'Move higher.',
      lower: 'Move closer.',
      level: 'Hold the phone flat.',
      twist_left: 'Turn the phone left a little.',
      twist_right: 'Turn the phone right a little.',
      still: 'Hold still.',
      ready: 'Hold still.',
    },
    tapHint: 'You can tap the screen to take the picture now.',
    checking: 'Got it. Checking the page.',
    blank: 'The page is straight and blank.',
    written: 'This form already has writing on it. I will not upload it.',
    noPage: 'I could not see the whole page. Let us try again.',
    blurry: 'The picture was blurry. Let us try again. Hold still.',
    unknown: 'I do not recognise this form yet.',
    consent:
      'This form is new to me. To read it, I will send a picture of the empty page to Amazon. ' +
      'If anyone has written on it, say no. Shall I send it?',
    sending: 'Sending the empty page. Reading it can take a minute.',
    notSent: 'Nothing was sent.',
    marks: 'I see marks in a box or on a line, so this copy may have writing on it. I will not upload it.',
    cannotRead: 'I cannot reach the service that reads new forms.',
    usingKnown: 'I will use the copy of this form that I already have.',
    serverWritten: 'Handwriting was found on the page, so the picture was deleted. Please use a blank copy.',
    noFields: 'I could not find anything to fill in on this page.',
    compileFailed: 'Reading the form did not work. Please try again.',
    rescan: 'Put a blank copy down, then tap the middle of the screen to scan again.',
    noCamera: 'I cannot use the camera. Allow camera access, then tap the middle of the screen.',
  },
} as const;
