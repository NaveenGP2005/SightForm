/**
 * Turns what was heard (or typed) into form values.
 * Rule: never guess. Anything unrecognised returns null so the app asks again.
 */

const UNITS: Record<string, number> = {
  zero: 0, oh: 0, o: 0, shunya: 0, 'शून्य': 0,
  one: 1, won: 1, ek: 1, 'एक': 1,
  two: 2, to: 2, too: 2, do: 2, 'दो': 2,
  three: 3, teen: 3, 'तीन': 3,
  four: 4, for: 4, char: 4, chaar: 4, 'चार': 4,
  five: 5, paanch: 5, panch: 5, 'पाँच': 5, 'पांच': 5,
  six: 6, chhe: 6, che: 6, chhah: 6, 'छह': 6, 'छः': 6, 'छे': 6,
  seven: 7, saat: 7, 'सात': 7,
  eight: 8, ate: 8, aath: 8, 'आठ': 8,
  nine: 9, nau: 9, 'नौ': 9,
};

const TEENS: Record<string, number> = {
  ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15,
  sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
};

const TENS: Record<string, number> = {
  twenty: 20, thirty: 30, forty: 40, fourty: 40, fifty: 50,
  sixty: 60, seventy: 70, eighty: 80, ninety: 90,
};

const FILLERS = new Set([
  'and', 'the', 'my', 'is', 'its', 'number', 'no.', 'dash', 'hyphen', 'space', 'then', 'um', 'uh',
]);

/** Lowercase, Devanagari digits to ASCII, punctuation to spaces. */
export function tokens(text: string): string[] {
  return text
    .replace(/\[[^\]]*\]|\([^)]*\)/g, ' ') // Whisper noise markers like [BLANK_AUDIO]
    .replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x0966))
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);
}

export function parseDigits(text: string): string | null {
  const words = tokens(text);
  let out = '';
  let repeat = 1;
  for (let i = 0; i < words.length; i++) {
    const w = words[i]!;
    let piece: string | null = null;
    if (/^\d+$/.test(w)) piece = w;
    else if (w === 'double') { repeat = 2; continue; }
    else if (w === 'triple') { repeat = 3; continue; }
    else if (w in TEENS) piece = String(TEENS[w]);
    else if (w in TENS) {
      const next = UNITS[words[i + 1] ?? ''];
      if (next !== undefined && next > 0 && !['to', 'too', 'for', 'do', 'o', 'oh'].includes(words[i + 1]!)) {
        piece = String(TENS[w]! + next);
        i++;
      } else piece = String(TENS[w]);
    } else if (w in UNITS) piece = String(UNITS[w]);
    else if (FILLERS.has(w)) continue;
    else return null;

    // "double four" repeats a digit; "double 45" repeats only the first digit.
    out += repeat > 1 ? piece[0]!.repeat(repeat) + piece.slice(1) : piece;
    repeat = 1;
  }
  return out.length && repeat === 1 ? out : null;
}

const YES = new Set([
  'yes', 'yeah', 'yep', 'yup', 'haan', 'han', 'ha', 'ji', 'correct', 'right', 'confirm', 'confirmed',
  'ok', 'okay', 'sure', 'हाँ', 'हां', 'हा', 'जी', 'सही',
]);
const NO = new Set([
  'no', 'nope', 'not', 'dont', 'never', 'nahi', 'nahin', 'na', 'wrong', 'incorrect', 'cancel',
  'नहीं', 'नही', 'ना', 'गलत', 'मत',
]);
const YES_FILLERS = new Set(['it', 'is', 'its', 'that', 'thats', 'i', 'do', 'please', 'tick', 'absolutely', 'hai', 'है']);

/** "yes" only when everything said is agreement. Any hint of "no" wins. */
export function parseYesNo(text: string): 'yes' | 'no' | null {
  const words = tokens(text);
  if (words.some((w) => NO.has(w))) return 'no';
  if (words.some((w) => YES.has(w)) && words.every((w) => YES.has(w) || YES_FILLERS.has(w))) return 'yes';
  return null;
}

export type Command = 'skip' | 'repeat' | 'stop' | 'back' | 'help' | 'explain' | 'progress' | 'review' | 'slower' | 'faster';

/** These must be the whole utterance, so "12 Back Street" stays an address. */
const PHRASES: Record<string, Command> = {
  health: 'help', skin: 'skip', skimp: 'skip', skib: 'skip',
  back: 'back', 'go back': 'back', previous: 'back', 'previous question': 'back', peeche: 'back', 'पीछे': 'back',
  help: 'help', 'help me': 'help', 'what can i say': 'help', madad: 'help', 'मदद': 'help',
  explain: 'explain', 'explain this': 'explain', 'what is this': 'explain', 'what does this mean': 'explain',
  'where am i': 'progress', 'how many left': 'progress', 'how many are left': 'progress', progress: 'progress',
  'read my answers': 'review', 'read back my answers': 'review', 'what did i say': 'review', review: 'review',
  slower: 'slower', 'speak slower': 'slower', 'talk slower': 'slower', 'too fast': 'slower', dheere: 'slower', 'धीरे': 'slower',
  faster: 'faster', 'speak faster': 'faster', 'talk faster': 'faster', 'too slow': 'faster',
};

/** Commands count only in short utterances, so they can't fire from inside an address. */
export function parseCommand(text: string, expect?: string): Command | null {
  const words = tokens(text);
  // A name can be Kim, but a yes-or-no or a number can't.
  if ((expect === 'yesno' || expect === 'digits' || expect === 'date') && words.join(' ') === 'kim') return 'skip';
  const phrase = PHRASES[words.filter((w) => w !== 'please').join(' ')];
  if (phrase) return phrase;
  if (words.length === 0 || words.length > 3) return null;
  const has = (...list: string[]) => words.some((w) => list.includes(w));
  if (has('skip', 'skipped', 'chhodo', 'छोड़ो', 'छोड़')) return 'skip';
  if (has('repeat', 'again', 'dobara', 'दोबारा')) return 'repeat';
  if (has('stop', 'quit', 'रुको')) return 'stop';
  return null;
}

const MONTHS = [
  'january', 'february', 'march', 'april', 'may', 'june',
  'july', 'august', 'september', 'october', 'november', 'december',
];
const MONTHS_HI = [
  'जनवरी', 'फरवरी', 'मार्च', 'अप्रैल', 'मई', 'जून',
  'जुलाई', 'अगस्त', 'सितंबर', 'अक्टूबर', 'नवंबर', 'दिसंबर',
];

const ORDINALS: Record<string, number> = {
  first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9,
  tenth: 10, eleventh: 11, twelfth: 12, thirteenth: 13, fourteenth: 14, fifteenth: 15,
  sixteenth: 16, seventeenth: 17, eighteenth: 18, nineteenth: 19, twentieth: 20, thirtieth: 30,
};

function monthIndex(word: string): number {
  const hi = MONTHS_HI.indexOf(word);
  if (hi >= 0) return hi + 1;
  if (word.length < 3) return 0;
  return MONTHS.findIndex((m) => m === word || (word.length === 3 && m.startsWith(word))) + 1;
}

/** Day of month from "5", "5th", "fifth" or "twenty first". */
function parseDay(words: string[]): number | null {
  const w = words.filter((x) => x !== 'of' && x !== 'the');
  if (w.length === 1) {
    const m = /^(\d{1,2})(st|nd|rd|th)?$/.exec(w[0]!);
    if (m) return Number(m[1]);
    if (w[0]! in ORDINALS) return ORDINALS[w[0]!]!;
  }
  if (w.length === 2 && w[0]! in TENS && w[1]! in ORDINALS) return TENS[w[0]!]! + ORDINALS[w[1]!]!;
  const digits = parseDigits(w.join(' '));
  return digits && digits.length <= 2 ? Number(digits) : null;
}

/** Year from "1952", "nineteen fifty two" or "two thousand five". */
function parseYear(words: string[]): number | null {
  const w = words.filter((x) => x !== 'and' && x !== 'of');
  if (w[0] === 'two' && w[1] === 'thousand') {
    const rest = w.length > 2 ? parseDigits(w.slice(2).join(' ')) : '0';
    return rest && rest.length <= 2 ? 2000 + Number(rest) : null;
  }
  if (w[0] === 'nineteen' && w[1] === 'hundred') {
    const rest = w.length > 2 ? parseDigits(w.slice(2).join(' ')) : '0';
    return rest && rest.length <= 2 ? 1900 + Number(rest) : null;
  }
  const digits = parseDigits(w.join(' '));
  return digits && digits.length === 4 ? Number(digits) : null;
}

/** Returns DD/MM/YYYY for a real past date (1900 onwards), otherwise null. */
export function parseDate(text: string, today = new Date()): string | null {
  const words = tokens(text);
  let day: number | null = null;
  let month = 0;
  let year: number | null = null;

  const at = words.findIndex((w) => monthIndex(w) > 0);
  if (at >= 0) {
    month = monthIndex(words[at]!);
    const before = words.slice(0, at);
    const after = words.slice(at + 1);
    if (before.length) {
      day = parseDay(before);
      year = parseYear(after);
    } else {
      // "March 5, 1952": the day is the first word, or first two ("twenty first").
      const n = after[0]! in TENS && after[1]! in ORDINALS ? 2 : 1;
      day = parseDay(after.slice(0, n));
      year = parseYear(after.slice(n));
    }
  } else {
    const groups = words.filter((w) => /^\d+$/.test(w));
    if (groups.length === 3 && groups.length === words.length) {
      day = Number(groups[0]); month = Number(groups[1]);
      year = groups[2]!.length === 4 ? Number(groups[2]) : null;
    } else {
      const digits = parseDigits(text);
      if (digits?.length === 8) {
        day = Number(digits.slice(0, 2)); month = Number(digits.slice(2, 4)); year = Number(digits.slice(4));
      }
    }
  }

  if (!day || !month || !year || year < 1900) return null;
  const date = new Date(year, month - 1, day);
  if (date.getMonth() !== month - 1 || date.getDate() !== day || date > today) return null;
  return `${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}/${year}`;
}

export function speakableDate(ddmmyyyy: string): string {
  const [d, m, y] = ddmmyyyy.split('/');
  const name = MONTHS[Number(m) - 1]!;
  return `${Number(d)} ${name[0]!.toUpperCase()}${name.slice(1)} ${y}`;
}

/** Digits read one at a time, in groups of four: "1 2 3 4, 5 6 7 8". */
export function speakableDigits(digits: string): string {
  return (digits.match(/.{1,4}/g) ?? []).map((g) => g.split('').join(' ')).join(', ');
}

const clean = (text: string) =>
  text.replace(/\[[^\]]*\]|\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim().replace(/[.!?,;:]+$/, '');

export function parseName(text: string): string | null {
  let value = clean(text).replace(/^(my name is|i am|this is)\s+/i, '');
  const parts = value.split(/[\s,.-]+/).filter(Boolean);
  // Spelled out letter by letter: "S H A N T A".
  if (parts.length >= 3 && parts.every((p) => /^\p{L}$/u.test(p))) value = parts.join('').toLowerCase();
  if (!/\p{L}{2}/u.test(value) || /\d/.test(value)) return null;
  return value.replace(/(^|\s)(\p{Ll})/gu, (_, s: string, c: string) => s + c.toUpperCase());
}

/**
 * A name spelled aloud. "N for Nagpur" is taken from the word, which speech
 * recognition hears far more reliably than a lone letter.
 */
export function parseSpelling(text: string, atLeast = 2): string | null {
  const said = clean(text);
  const byWord = [...said.matchAll(/(double\s+)?(?:\b[a-z]\b[\s-]*)?(?:\bfor\b|4|\bas in\b)\s*([a-z])[a-z-]*/gi)];
  let letters = byWord.map((m) => (m[1] ? m[2]! + m[2]! : m[2]!)).join('');
  if (!letters) {
    // Bare letters: "N A V E E N" or "N-A-V, double E, N".
    const parts = said.replace(/\bdouble\s+([a-z])\b/gi, '$1 $1').split(/[\s,.-]+/).filter(Boolean);
    if (parts.every((p) => /^[a-z]$/i.test(p))) letters = parts.join('');
  }
  if (letters.length < atLeast) return null;
  return letters[0]!.toUpperCase() + letters.slice(1).toLowerCase();
}

/** For reading a name back letter by letter: "S, H, A, then D, E". */
export const spellOut = (name: string) =>
  name.split(/\s+/).map((word) => word.toUpperCase().match(/\p{L}\p{M}*/gu)?.join(', ') ?? '').join(', then ');

export function parseFreeText(text: string): string | null {
  const value = clean(text).replace(/^(my address is|i live at)\s+/i, '');
  return value.length >= 2 ? value : null;
}

export function parseEmail(text: string): string | null {
  const value = clean(text)
    .toLowerCase()
    .replace(/\s+at\s+/g, '@')
    .replace(/\s+dot\s+/g, '.')
    .replace(/\s+underscore\s+/g, '_')
    .replace(/\s+/g, '');
  return /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/.test(value) ? value : null;
}

/** A PAN is five letters, four digits and a letter: "A B C D E one two three four F". */
export function parsePan(text: string): string | null {
  const value = tokens(text)
    .map((w) => (w in UNITS && w.length > 2 ? String(UNITS[w]) : w))
    .join('')
    .toUpperCase();
  return /^[A-Z]{5}\d{4}[A-Z]$/.test(value) ? value : null;
}

// Verhoeff checksum, used by Aadhaar numbers. Catches a misheard or swapped digit on the device.
const D = [
  '0123456789', '1234067895', '2340178956', '3401289567', '4012395678',
  '5987604321', '6598710432', '7659821043', '8765932104', '9876543210',
];
const P = [
  '0123456789', '1576283094', '5803796142', '8916043527',
  '9453126870', '4286573901', '2793806415', '7046913258',
];

export function verhoeffValid(digits: string): boolean {
  if (!/^\d+$/.test(digits)) return false;
  let c = 0;
  [...digits].reverse().forEach((ch, i) => {
    c = Number(D[c]![Number(P[i % 8]![Number(ch)])]);
  });
  return c === 0;
}
