import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSpeaker } from '../src/audio/tts';
import { parseRequest } from '../src/interview/assistant';
import { runInterview, type InterviewOptions } from '../src/interview/interview';
import { parseCommand, parsePan, parseYesNo } from '../src/interview/normalise';
import { S } from '../src/interview/strings';
import { boost, Endpointer } from '../src/stt/endpoint';
import type { Blueprint } from '../src/types';
import { policy, sample, scriptedIO } from './helpers';

const only = (...ids: string[]): Blueprint => {
  const bp = sample();
  return { ...bp, fields: bp.fields.filter((f) => ids.includes(f.id)) };
};
async function run(bp: Blueprint, answers: string[], options?: InterviewOptions) {
  const s = scriptedIO(answers);
  const store = { ...s.store, remove: async (id: string) => { delete s.values[id]; } };
  const result = await runInterview(bp, s.io, store, policy, options);
  return { ...s, result };
}

afterEach(() => vi.unstubAllGlobals());

describe('talking during the form', () => {
  it('knows the new commands only as whole phrases', () => {
    expect(parseCommand('Go back, please.')).toBe('back');
    expect(parseCommand('What does this mean?')).toBe('explain');
    expect(parseCommand('12 Back Street')).toBeNull();
    expect(parseCommand('help colony, Mysuru')).toBeNull();
  });

  it('goes back and replaces the earlier answer', async () => {
    // Blueprint order is name, then mobile.
    const r = await run(only('mobile', 'name'), [
      'Shanta Devi', 'yes', 'go back', 'Kamala Rao', 'yes', '9000012345', 'yes',
    ]);
    expect(r.values).toEqual({ name: 'Kamala Rao', mobile: '9000012345' });
  });

  it('removes the earlier answer when the person then skips it', async () => {
    const r = await run(only('mobile', 'name'), ['Shanta Devi', 'yes', 'go back', 'skip', 'skip']);
    expect(r.values).toEqual({});
  });

  it('keeps the old answer when a change is not understood', async () => {
    const answers = new Map<string, string>();
    const s = scriptedIO(['9000012345', 'yes', '123', '', 'what']);
    const store = { ...s.store, remove: async (id: string) => { delete s.values[id]; } };
    for (let i = 0; i < 2; i++) await runInterview(sample(), s.io, store, policy, { only: 'mobile', answers });
    expect(s.values.mobile).toBe('9000012345');
    expect(s.said.at(-1)).toBe(S.kept);
  });

  it('knows how the recogniser mishears short commands', () => {
    expect(parseCommand('Health.')).toBe('help');
    expect(parseCommand('skin')).toBe('skip');
    expect(parseCommand('Kim.', 'yesno')).toBe('skip');
    expect(parseCommand('Kim', 'text')).toBeNull();
  });

  it('answers help and read-back without using up a try or storing anything', async () => {
    const r = await run(only('mobile', 'name'), [
      'Shanta Devi', 'yes', 'help', 'read my answers', 'how many left', '9000012345', 'yes',
    ]);
    expect(r.said).toContain(S.help);
    expect(r.said).toContain(S.review(['Full name: Shanta Devi']));
    expect(r.said).toContain(S.progress(2, 2, 'Mobile number', 1));
    expect(Object.keys(r.values)).toHaveLength(2);
  });

  it('never ticks the trap because of an aside', async () => {
    const r = await run(only('health_shield'), ['explain', 'yes', 'help', 'no']);
    expect(r.values).toEqual({});
  });

  it('asks only the one field when changing an answer', async () => {
    const answers = new Map<string, string>();
    const r = await run(sample(), ['9000012345', 'yes'], { only: 'mobile', answers });
    expect(r.said[0]).not.toContain('I will ask you');
    expect(r.said.at(-1)).toBe(S.saved);
    expect(answers.get('mobile')).toBeDefined();
  });

  it('uses the singular for one', () => {
    expect(S.intro('F', 1, 1)).toContain('ask you 1 question. This form has 1 warning.');
    expect(S.done(1, 1, 0)).toContain('1 answer, ticked 1 box,');
  });
});

describe('asking after the form is finished', () => {
  const { fields } = sample();
  it('understands requests and does not guess a field', () => {
    expect(parseRequest('Change my mobile number.', fields)).toEqual({ kind: 'change', fieldId: 'mobile' });
    expect(parseRequest('change my number', fields)).toEqual({ kind: 'unknown' });
    expect(parseRequest('start again', fields)).toEqual({ kind: 'restart' });
    expect(parseRequest('Read my answers', fields)).toEqual({ kind: 'review' });
    expect(parseRequest('erase my answers', fields)).toEqual({ kind: 'erase' });
    expect(parseRequest('save the PDF', fields)).toEqual({ kind: 'save' });
    expect(parseRequest('thank you', fields)).toEqual({ kind: 'unknown' });
  });
});

describe('fixed problems', () => {
  it('understands a longer yes', () => {
    expect(parseYesNo("Yes, it's right.")).toBe('yes');
    expect(parseYesNo('yes, tick it')).toBe('yes');
    expect(parseYesNo("no, it's not")).toBe('no');
  });

  it('reads a spoken PAN', () => {
    expect(parsePan('A B C D E one two three four F')).toBe('ABCDE1234F');
    expect(parsePan('ABCDE 1234 F')).toBe('ABCDE1234F');
    expect(parsePan('my card')).toBeNull();
  });

  it('times the answer from the first word, not from the question', () => {
    const e = new Endpointer({ sampleRate: 16000, maxMs: 2000, noSpeechMs: 8000 });
    const frame = (level: number) => new Float32Array(640).fill(level); // 40 ms
    for (let i = 0; i < 100; i++) e.push(frame(0.001)); // 4 s of thinking
    expect(e.push(frame(0.2))).toBe('speaking');
    expect(e.push(frame(0.2))).toBe('speaking');
  });

  it('stops the rest of a message, not just the current sentence', async () => {
    const said: string[] = [];
    let end: (() => void) | undefined;
    class Utterance {
      onend?: () => void;
      constructor(public text: string) {}
    }
    const synth = { cancel: () => end?.(), speak: (u: Utterance) => { said.push(u.text); end = () => u.onend?.(); } };
    vi.stubGlobal('window', { speechSynthesis: synth });
    vi.stubGlobal('speechSynthesis', synth);
    vi.stubGlobal('SpeechSynthesisUtterance', Utterance);

    const speaker = createSpeaker({ name: 'v', lang: 'en-IN' } as SpeechSynthesisVoice);
    const speaking = speaker.speak('One. Two. Three.');
    speaker.stop();
    await speaking;
    expect(said).toEqual(['One.']);
  });
});

describe('listening in a noisy room', () => {
  const frame = (level: number) => new Float32Array(640).fill(level); // 40 ms
  /** Plays levels into a fresh listener; says how long it took to stop, if it did. */
  const listen = (seconds: number, level: (ms: number) => number) => {
    const e = new Endpointer({ sampleRate: 16000, silenceMs: 1000, noSpeechMs: 12_000, maxMs: 15_000 });
    for (let ms = 0; ms < seconds * 1000; ms += 40) {
      const state = e.push(frame(level(ms)));
      if (state === 'done' || state === 'silent') return { state, ms };
    }
    return { state: 'still listening', ms: seconds * 1000 };
  };
  const answer = (ms: number) => ms >= 2000 && ms < 3000;

  it('stops soon after the answer despite a steady fan', () => {
    const r = listen(20, (ms) => (answer(ms) ? 0.2 : 0.03));
    expect(r.state).toBe('done');
    expect(r.ms).toBeLessThan(4500);
  });

  it('stops soon after the answer despite a television', () => {
    const r = listen(20, (ms) => (answer(ms) ? 0.2 : ms % 400 < 200 ? 0.025 : 0.004));
    expect(r.state).toBe('done');
    expect(r.ms).toBeLessThan(4500);
  });

  it('hears a faint microphone', () => {
    const r = listen(20, (ms) => (answer(ms) ? 0.007 : 0.0004));
    expect(r.state).toBe('done');
    expect(r.ms).toBeLessThan(4500);
  });

  it('turns a faint recording up, and leaves a loud one alone', () => {
    expect(Math.max(...boost(new Float32Array([0.05, -0.02])))).toBeCloseTo(0.5);
    const loud = new Float32Array([0.8, -0.3]);
    expect(boost(loud)).toBe(loud);
  });

  it('does not take steady noise for an answer', () => {
    expect(listen(20, () => 0.03).state).toBe('silent');
  });
});
