/** Change after the phone speech test: 'whisper-tiny.en' is faster, 'whisper-base.en' more accurate. */
export const DEFAULT_MODEL = 'whisper-base.en';
export const MODELS = ['whisper-base.en', 'whisper-tiny.en'];

/** How long a pause ends an answer. People pause between digits; "yes" needs no wait. */
export const PAUSE_MS = { yesno: 800, digits: 1700, date: 1500, text: 1400 } as const;
