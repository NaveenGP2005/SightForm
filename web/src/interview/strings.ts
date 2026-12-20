const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Everything the app says itself. English only for now; hi-IN strings get added here. */
export const S = {
  intro: (title: string, questions: number, warnings: number) =>
    `${title}. I will ask you ${count(questions, 'question')}. ` +
    (warnings ? `This form has ${count(warnings, 'warning')}. ` : '') +
    'You can say skip, repeat, or stop at any time. Say help to hear what else you can say.',
  help:
    'You can say: skip, repeat, go back, explain, how many left, read my answers, slower, faster, or stop.',
  explain: (label: string, required: boolean) =>
    `This is the line printed as ${label}. ${required ? 'The form requires it.' : 'You may skip it.'}`,
  explainBox: (printed: string) => `The form says: ${printed}`,
  progress: (at: number, total: number, label: string, filled: number) =>
    `Question ${at} of ${total}: ${label}. ${count(filled, 'answer')} saved so far.`,
  review: (lines: string[]) => (lines.length ? `Your answers so far. ${lines.join('. ')}.` : 'You have no saved answers yet.'),
  reviewTick: (label: string) => `${label}: ticked`,
  firstQuestion: 'This is the first question.',
  goingBack: 'Going back.',
  slower: 'I will speak slower.',
  faster: 'I will speak faster.',
  confirm: (label: string, spoken: string) => `${label}: ${spoken}. Is that right? Say yes or no.`,
  notHeard: 'I did not hear you.',
  again: 'Please say it again.',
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
    pan: 'I need the ten characters of your PAN. Say the five letters, the four digits, then the last letter.',
    email: 'I need an email, like name at example dot com. Or say skip.',
    text: 'I did not catch that. Please say it again.',
    yesno: 'Please say yes, no, or skip.',
  },
  aadhaarGroup: (i: number) =>
    ['Say the first four digits.', 'Now the next four digits.', 'Now the last four digits.'][i]!,
  saved: 'Saved.',
  kept: 'I kept your earlier answer.',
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
    `Finished. I filled ${count(filled, 'answer')}, ticked ${count(ticked, 'box', 'boxes')}, and left ${left} empty. ` +
    'Print the P D F. Then press Help me sign, and I will guide you to the signature box.',
  stopped: 'Stopped. Nothing more will be filled.',
  welcome:
    'Sight form. From the top there are four large buttons: scan my paper form, try the sample form with voice, try it by typing, and help me sign.',
  assistant: {
    help: 'You can say: read my answers, change a field, such as change my mobile number, save the form, help me sign, or go back.',
    unknown: 'I did not get that. Say help to hear what you can say.',
    changed: 'Done. Anything else?',
    closed: 'All right.',
    eraseConfirm: 'This erases every answer. Tap the same button again to erase.',
    restartConfirm: 'This erases every answer and starts again. Tap the same button again to do it.',
    erased: 'Your answers are erased.',
    eraseAsk: 'Erase every answer? Say yes or no.',
    restartAsk: 'Erase every answer and start again? Say yes or no.',
  },
  micDenied: 'I cannot use the microphone. Allow microphone access, or choose Try it by typing.',
  speechFailed: 'Speech recognition failed. Type your answer instead.',
  noSound:
    'Your microphone is sending no sound. Check that it is not muted and that the right one is chosen, then tap Listen.',
  pdfSaved: 'Saved. Print it, then press Help me sign, and I will guide you to the signature box.',
  share: {
    warning: 'This file has your private details. Send it only to someone you trust.',
  },
  sign: {
    intro: 'Put your printed form on a dark cloth. Hold the phone above it, and keep your other hand away until I find the page.',
    found: 'I can see the page. Now reach in from below, and touch the paper with one finger, or with the tip of your pen.',
    lost: 'I lost the page. Move your hand away, and show me the whole page again.',
    hold: 'Almost there. Hold still.',
    arrived: 'This is where your signature starts. Sign from here towards the right. If you are using a finger, keep it there and put your pen beside it.',
    /** Centimetres to move, `right` and `down` the page. */
    move: (right: number, down: number) => {
      const part = (cm: number, plus: string, minus: string) => {
        if (Math.abs(cm) < 0.5) return '';
        const n = Math.round(Math.abs(cm));
        return `${n < 1 ? 'a little' : `${n} centimetre${n === 1 ? '' : 's'}`} ${cm > 0 ? plus : minus}`;
      };
      const across = part(right, 'right', 'left');
      const along = part(down, 'towards you', 'away from you');
      return [across, along].filter(Boolean).join(', and ') || 'Hold still.';
    },
  },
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
    sending: 'Sending the empty page. Reading it can take several minutes.',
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
