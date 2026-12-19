import { describe, expect, it } from 'vitest';
import type { Question } from '../shared/checks';
import { printedFacts, shortName, soundsCostly } from '../shared/printed';
import type { Found } from '../shared/textract';

const box = { x: 0, y: 0, w: 0.1, h: 0.1 };
const field = (label: string, kind: Found['kind'] = 'blank'): Found => ({ id: label, label, kind, box, labelBox: box, confidence: 99 });
const guess: Question = {
  id: '', kind: 'text', piiCategory: 'other', required: false, labelEn: 'x',
  questions: { 'en-IN': 'x?', 'hi-IN': 'x?' },
};

describe('what the print settles', () => {
  it('reads the kind of value from the label', () => {
    const labels = ['Aadhaar number', 'Date of birth *', 'Mobile number *', 'Pension account number *', 'Email address (optional)'];
    const facts = printedFacts(labels.map((l) => field(l)), labels.map(() => guess));
    expect(facts.map((f) => [f.piiCategory, f.kind])).toEqual([
      ['aadhaar', 'number'], ['dob', 'date'], ['phone', 'number'], ['bank', 'number'], ['other', 'text'],
    ]);
  });

  it('takes "required" from the asterisks when the form uses them', () => {
    const facts = printedFacts([field('Name *'), field('Nickname')], [guess, { ...guess, required: true }]);
    expect(facts.map((f) => f.required)).toEqual([true, false]);
  });

  it('leaves "required" to the model on a form without asterisks', () => {
    const facts = printedFacts([field('Name'), field('Email (optional)')], [{ ...guess, required: true }, { ...guess, required: true }]);
    expect(facts.map((f) => f.required)).toEqual([true, false]);
  });

  it('reads a tick box in its printed words', () => {
    const facts = printedFacts(
      [field('I am alive. *', 'checkbox'), field('Send me alerts (Optional)', 'checkbox')],
      [guess, guess],
    );
    expect(facts.map((f) => f.questions['en-IN'])).toEqual([
      'The form says: I am alive. Say yes to tick it, or no.',
      'The form says: Send me alerts. Say yes to tick it, or skip.',
    ]);
  });

  it('asks aloud when the model says to write', () => {
    const written = { ...guess, questions: { 'en-IN': 'Please write your name here.', 'hi-IN': 'x' } };
    const facts = printedFacts([field('Full name of pensioner *'), field('Email (optional)'), field('Date of birth *')], [written, written, guess]);
    expect(facts.map((f) => f.questions['en-IN'])).toEqual([
      'What is your full name of pensioner?',
      'What is your email? It is optional: you may say skip.',
      'x?',
    ]);
  });

  it('names a long tick box in a few of its own words', () => {
    expect(shortName('Yes, enrol me in Winter Health Shield insurance, 1,499 per year, debited from my pension account. (Optional)')).toBe(
      'Enrol me in Winter Health Shield insurance, 1,499 per year',
    );
    expect(shortName('Aadhaar number *')).toBe('Aadhaar number');
  });

  it('knows a box that costs money or a right from one that does not', () => {
    expect(soundsCostly('Yes, enrol me in Winter Health Shield insurance, 1,499 per year. (Optional)')).toBe(true);
    expect(soundsCostly('I consent to my details being shared with partner companies.')).toBe(true);
    expect(soundsCostly('Send me account alerts by SMS. Charges of ₹30 per quarter apply.')).toBe(true);
    expect(soundsCostly('Send me free pension alerts by SMS. (Optional)')).toBe(false);
    expect(soundsCostly('I declare that I am alive and the particulars given above are true. *')).toBe(false);
  });
});
