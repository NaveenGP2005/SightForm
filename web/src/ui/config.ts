/** Change after the phone speech test: 'whisper-tiny.en' is faster, 'whisper-base.en' more accurate. */
export const DEFAULT_MODEL = 'whisper-base.en';
export const MODELS = ['whisper-base.en', 'whisper-tiny.en'];

/** How long a pause ends an answer. People pause between digits and letters; "yes" needs no wait. */
export const PAUSE_MS = { yesno: 1000, digits: 2200, date: 2000, text: 2000, spell: 3000 } as const;
/** Spelling a long name takes a while. Whisper hears at most 30 seconds at once. */
export const MAX_SPELL_MS = 28_000;
