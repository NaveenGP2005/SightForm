/**
 * Speech output using only voices that run on the device. Some browser voices
 * send their text to a server, which must never happen with a person's answers.
 */
export function pickVoice<V extends { lang: string; localService: boolean; default?: boolean }>(
  voices: readonly V[],
  lang: string,
): V | null {
  const norm = (l: string) => l.replace('_', '-').toLowerCase();
  const local = voices.filter((v) => v.localService === true);
  const prefix = norm(lang).split('-')[0]!;
  return (
    local.find((v) => norm(v.lang) === norm(lang)) ??
    local.find((v) => norm(v.lang).startsWith(prefix) && v.default) ??
    local.find((v) => norm(v.lang).startsWith(prefix)) ??
    null
  );
}

export const speakable = (text: string) =>
  text.replace(/₹\s?([\d,]+)/g, '$1 rupees').replace(/\bP D F\b|\bPDF\b/g, 'P D F');

export function loadVoices(): Promise<SpeechSynthesisVoice[]> {
  if (!('speechSynthesis' in window)) return Promise.resolve([]);
  return new Promise((resolve) => {
    const ready = () => resolve(speechSynthesis.getVoices());
    if (speechSynthesis.getVoices().length) return ready();
    speechSynthesis.addEventListener('voiceschanged', ready, { once: true });
    setTimeout(ready, 2000);
  });
}

export type Speaker = {
  voiceName: string | null;
  speak(text: string): Promise<void>;
  stop(): void;
  /** How fast to talk; 1 is normal. */
  setRate?(rate: number): void;
};

export function createSpeaker(voice: SpeechSynthesisVoice | null): Speaker {
  let speed = 1;
  // Raised by every stop, so an interrupted message doesn't carry on with its next sentence.
  let run = 0;
  const stop = () => {
    run++;
    window.speechSynthesis?.cancel();
  };
  return {
    voiceName: voice?.name ?? null,
    stop,
    setRate: (rate) => { speed = rate; },
    // Without a local voice we stay silent: the text is still on screen.
    speak: async (text) => {
      if (!voice) return;
      stop();
      const mine = run;
      // One utterance per sentence: Chrome cuts off long ones.
      for (const part of speakable(text).split(/(?<=[.?!।])\s+/)) {
        if (mine !== run) return;
        await new Promise<void>((done) => {
          const utterance = new SpeechSynthesisUtterance(part);
          utterance.voice = voice;
          utterance.lang = voice.lang;
          utterance.rate = 0.95 * speed;
          const timer = setTimeout(done, 3000 + (part.length * 120) / speed); // some engines never fire onend
          utterance.onend = utterance.onerror = () => { clearTimeout(timer); done(); };
          speechSynthesis.speak(utterance);
        });
      }
    },
  };
}
