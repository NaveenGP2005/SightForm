import { describe, expect, it } from 'vitest';
import { pickVoice, speakable } from '../src/audio/tts';
import { createGuard } from '../src/seal/guard';
import { Endpointer, resample } from '../src/stt/endpoint';

const voice = (name: string, lang: string, localService: boolean) => ({ name, lang, localService });

describe('voices', () => {
  it('never picks a remote voice, even when it is the only match', () => {
    const voices = [voice('Google हिन्दी', 'hi-IN', false), voice('Heera', 'en-IN', true), voice('Cloud', 'en-IN', false)];
    expect(pickVoice(voices, 'en-IN')?.name).toBe('Heera');
    expect(pickVoice(voices, 'hi-IN')).toBeNull();
    expect(pickVoice([voice('David', 'en_US', true)], 'en-IN')?.name).toBe('David');
  });
  it('reads rupee amounts as words', () => expect(speakable('costs ₹1,499 a year')).toBe('costs 1,499 rupees a year'));
});

const RATE = 16000;
const frame = (level: number) => new Float32Array(640).map((_, i) => (i % 2 ? level : -level)); // 40 ms
function feed(e: Endpointer, level: number, ms: number) {
  let state = 'waiting';
  for (let t = 0; t < ms && state !== 'done' && state !== 'silent'; t += 40) state = e.push(frame(level));
  return state;
}

describe('end of speech', () => {
  it('finishes after a pause and keeps a little audio from before the first sound', () => {
    const e = new Endpointer({ sampleRate: RATE });
    feed(e, 0.001, 1000);
    expect(feed(e, 0.2, 600)).toBe('speaking');
    expect(feed(e, 0.001, 700)).toBe('speaking'); // a pause between digits
    expect(feed(e, 0.2, 400)).toBe('speaking');
    expect(feed(e, 0.001, 2000)).toBe('done');
    expect(e.audio().length / RATE).toBeGreaterThan(2.9);
  });
  it('reports silence, and ignores a single click', () => {
    expect(feed(new Endpointer({ sampleRate: RATE }), 0.001, 10000)).toBe('silent');
    const e = new Endpointer({ sampleRate: RATE });
    feed(e, 0.001, 400);
    feed(e, 0.3, 40);
    expect(feed(e, 0.001, 10000)).toBe('silent');
  });
  it('resamples 48 kHz to 16 kHz', () => expect(resample(new Float32Array(48000).fill(0.5), 48000)).toHaveLength(16000));
});

describe('network guard', () => {
  it('blocks and counts every API once sealed, and lets blob URLs through', async () => {
    const calls: string[] = [];
    class Socket { constructor(url: string) { calls.push(url); } }
    class Xhr { open(_m: string, url: string) { calls.push(url); } }
    const scope: Record<string, any> = { // eslint-disable-line @typescript-eslint/no-explicit-any
      fetch: async (url: string) => { calls.push(url); },
      WebSocket: Socket, EventSource: Socket, XMLHttpRequest: Xhr,
      navigator: { sendBeacon: (url: string) => (calls.push(url), true) },
    };
    const guard = createGuard(scope);
    await scope.fetch('/before');
    guard.seal();
    await expect(scope.fetch('/x')).rejects.toThrow('sealed');
    expect(() => new scope.WebSocket('wss://x')).toThrow('sealed');
    expect(() => new scope.EventSource('/x')).toThrow('sealed');
    expect(() => new scope.XMLHttpRequest().open('GET', '/x')).toThrow('sealed');
    expect(() => scope.navigator.sendBeacon('/x')).toThrow('sealed');
    await scope.fetch('blob:local');
    expect(guard.attempts()).toBe(5);
    expect(calls).toEqual(['/before', 'blob:local']);
    guard.unseal();
    await scope.fetch('/after');
    expect(calls).toContain('/after');
  });
});
