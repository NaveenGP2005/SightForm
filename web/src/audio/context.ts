let shared: AudioContext | undefined;

/** One audio context for beeps and microphone. Call first from a tap, or the browser keeps it muted. */
export function audioContext(): AudioContext {
  shared ??= new AudioContext();
  void shared.resume();
  return shared;
}

/** Short tone: rising when the app starts listening, falling when it has heard you. */
export function earcon(kind: 'listen' | 'heard' | 'alert'): Promise<void> {
  const ctx = audioContext();
  const [from, to, ms] = { listen: [520, 880, 120], heard: [700, 440, 90], alert: [300, 300, 450] }[kind];
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = kind === 'alert' ? 'square' : 'sine';
  osc.frequency.setValueAtTime(from!, ctx.currentTime);
  osc.frequency.linearRampToValueAtTime(to!, ctx.currentTime + ms! / 1000);
  gain.gain.setValueAtTime(kind === 'alert' ? 0.12 : 0.18, ctx.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + ms! / 1000);
  osc.connect(gain).connect(ctx.destination);
  osc.start();
  osc.stop(ctx.currentTime + ms! / 1000);
  return new Promise((ok) => setTimeout(ok, ms! + 40));
}
