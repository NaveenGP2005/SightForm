import { describe, expect, it } from 'vitest';
import {
  parseCommand, parseDate, parseDigits, parseEmail, parseName, parseYesNo, speakableDate, speakableDigits, verhoeffValid,
} from '../src/interview/normalise';
import { DEMO_AADHAAR } from './helpers';

describe('digits', () => {
  it.each([
    ['1234', '1234'],
    ['1, 2, 3, 4.', '1234'],
    ['one two three four', '1234'],
    ['double four nine', '449'],
    ['triple zero one', '0001'],
    ['oh one two', '012'],
    ['nineteen fifty two', '1952'],
    ['twelve thirty four', '1234'],
    ['ek do teen char', '1234'],
    ['एक दो तीन', '123'],
    ['१२३४', '1234'],
    ['my number is 98765 43210', '9876543210'],
    ['five to for eight', '5248'],
    // Formats Whisper actually produced in the browser tests.
    ['9,000, 012, 345.', '9000012345'],
    ['5-0-1-0 0-2-3-4 5-6-7-8', '501002345678'],
    ['890-6', '8906'],
    ['4.567', '4567'],
  ])('%s', (said, want) => expect(parseDigits(said)).toBe(want));

  it.each(['', '[BLANK_AUDIO]', 'thank you', 'one two maybe', 'double'])('refuses to guess: %s', (said) =>
    expect(parseDigits(said)).toBeNull());
});

describe('yes / no', () => {
  it.each(['Yes.', 'yes yes', 'haan ji', "That's correct", 'हाँ'])('yes: %s', (t) => expect(parseYesNo(t)).toBe('yes'));
  it.each(['No.', 'not correct', "I don't want it", 'yes no', 'नहीं'])('no: %s', (t) => expect(parseYesNo(t)).toBe('no'));
  it.each(['', 'maybe', 'you', 'Thank you.', 'yesterday', 'yes if it is free'])('unclear: %s', (t) =>
    expect(parseYesNo(t)).toBeNull());
});

describe('commands', () => {
  it('recognises short commands only', () => {
    expect(parseCommand('Skip.')).toBe('skip');
    expect(parseCommand('say again')).toBe('repeat');
    expect(parseCommand('stop')).toBe('stop');
    expect(parseCommand('12 near the bus stop road')).toBeNull();
  });
});

describe('dates', () => {
  it.each([
    '05/03/1952', '5-3-1952', '05 03 1952', '5th March, 1952', 'March 5, 1952', 'fifth of march nineteen fifty two',
    'zero five zero three one nine five two', '5 मार्च 1952',
  ])('%s', (said) => expect(parseDate(said)).toBe('05/03/1952'));
  it('handles compound days and years', () => {
    expect(parseDate('twenty first june two thousand five')).toBe('21/06/2005');
    expect(parseDate('December twenty five nineteen hundred and forty nine')).toBeNull();
    expect(parseDate('25 December nineteen hundred and forty nine')).toBe('25/12/1949');
  });
  it.each(['31 February 1952', '5 March', '1952', '5 March 2090', 'thank you'])('refuses: %s', (said) =>
    expect(parseDate(said)).toBeNull());
  it('reads back naturally', () => expect(speakableDate('05/03/1952')).toBe('5 March 1952'));
});

describe('text', () => {
  it('cleans names and accepts spelling', () => {
    expect(parseName('My name is shanta devi.')).toBe('Shanta Devi');
    expect(parseName('S, H, A, N, T, A')).toBe('Shanta');
    expect(parseName('1234')).toBeNull();
  });
  it('builds an email from speech', () => {
    expect(parseEmail('shanta dot devi at example dot com')).toBe('shanta.devi@example.com');
    expect(parseEmail('I do not have one')).toBeNull();
  });
});

describe('Aadhaar checksum', () => {
  it('accepts the demo number and rejects a single wrong digit', () => {
    expect(verhoeffValid(DEMO_AADHAAR)).toBe(true);
    for (let d = 0; d <= 9; d++) {
      if (String(d) !== DEMO_AADHAAR[5]) {
        expect(verhoeffValid(DEMO_AADHAAR.slice(0, 5) + d + DEMO_AADHAAR.slice(6))).toBe(false);
      }
    }
  });
  it('matches the textbook Verhoeff examples', () => {
    for (const ok of ['2363', '123451', '758722']) expect(verhoeffValid(ok)).toBe(true);
    for (const bad of ['2364', '123450', '758272']) expect(verhoeffValid(bad)).toBe(false);
  });
  it('groups digits for reading back', () => expect(speakableDigits('123456789012')).toBe('1 2 3 4, 5 6 7 8, 9 0 1 2'));
});
