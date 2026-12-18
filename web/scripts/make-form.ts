/**
 * Builds the sample form and its fixture blueprint from one description, so the
 * boxes in the blueprint are measured from the page instead of typed by hand.
 *
 *   npm run form  ->  public/sample/{form.png, blueprint.json} and ../samples/life-certificate.pdf
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';
import { PDFDocument } from 'pdf-lib';
import { PNG } from 'pngjs';
import { fromRgba } from '../src/capture/image';
import { pageSignature } from '../src/capture/newform';
import type { Blueprint, Box, Clause, Field } from '../src/types';

const WIDTH = 1654;
const HEIGHT = 2339;

type Row = Omit<Field, 'box' | 'labelBox' | 'optional' | 'ocrConfidence' | 'trapFlag'> & {
  print: string;
  ocrConfidence?: number;
  trapFlag?: boolean;
  faint?: boolean;
};

const q = (en: string, hi: string) => ({ 'en-IN': en, 'hi-IN': hi });
const digits = (n: number) => ({ regex: `^\\d{${n}}$`, length: n });

const values: Row[] = [
  { id: 'name', print: 'Full name of pensioner *', labelEn: 'Full name', kind: 'text', required: true, piiCategory: 'name',
    questions: q('What is your full name, as written on your pension papers?', 'आपके पेंशन काग़ज़ों पर लिखा पूरा नाम क्या है?') },
  { id: 'ppo', print: 'PPO number (12 digits) *', labelEn: 'Pension order number', kind: 'number', required: true, piiCategory: 'other', validation: digits(12),
    questions: q('What is your pension payment order number? It has twelve digits.', 'आपका पेंशन पेमेंट ऑर्डर नंबर क्या है? इसमें बारह अंक होते हैं।') },
  { id: 'account', print: 'Pension account number *', labelEn: 'Account number', kind: 'number', required: true, piiCategory: 'bank', validation: { regex: '^\\d{9,18}$' },
    questions: q('What is your pension bank account number?', 'आपका पेंशन बैंक खाता नंबर क्या है?') },
  { id: 'aadhaar', print: 'Aadhaar number *', labelEn: 'Aadhaar number', kind: 'number', required: true, piiCategory: 'aadhaar', validation: digits(12),
    questions: q('I need your Aadhaar number, four digits at a time.', 'मुझे आपका आधार नंबर चाहिए, एक बार में चार अंक।') },
  { id: 'dob', print: 'Date of birth *', labelEn: 'Date of birth', kind: 'date', required: true, piiCategory: 'dob',
    questions: q('What is your date of birth?', 'आपकी जन्म तारीख़ क्या है?') },
  { id: 'mobile', print: 'Mobile number *', labelEn: 'Mobile number', kind: 'number', required: true, piiCategory: 'phone', validation: digits(10),
    questions: q('What is your ten digit mobile number?', 'आपका दस अंकों का मोबाइल नंबर क्या है?') },
  { id: 'address', print: 'Present address *', labelEn: 'Address', kind: 'text', required: true, piiCategory: 'address',
    questions: q('What is your present address?', 'आपका मौजूदा पता क्या है?') },
  { id: 'email', print: 'Email (optional)', labelEn: 'Email', kind: 'text', required: false, piiCategory: 'other',
    questions: q('Do you have an email address? It is optional. Say it, or say skip.', 'क्या आपका ईमेल पता है? यह वैकल्पिक है। बताइए, या स्किप कहिए।') },
  { id: 'passbook', print: 'Old passbook ref.', labelEn: 'Old passbook reference', kind: 'number', required: false, ocrConfidence: 62, faint: true,
    questions: q('What is your old passbook reference?', 'आपका पुराना पासबुक संदर्भ क्या है?') },
];

const boxes: Row[] = [
  { id: 'decl_alive', print: 'I declare that I am alive and the particulars given above are true. *', labelEn: 'Declaration of life', kind: 'checkbox', required: true,
    questions: q('The form says: I declare that I am alive and the details above are true. Say yes to tick it.', 'फ़ॉर्म में लिखा है: मैं घोषणा करता हूँ कि मैं जीवित हूँ और ऊपर की जानकारी सही है। टिक करने के लिए हाँ कहिए।') },
  { id: 'decl_employment', print: 'I have not been re-employed since retirement. *', labelEn: 'Not re-employed', kind: 'checkbox', required: true,
    questions: q('The form says: I have not been re-employed since retiring. If that is true, say yes.', 'फ़ॉर्म में लिखा है: सेवानिवृत्ति के बाद मुझे दोबारा नौकरी नहीं मिली है। अगर यह सही है तो हाँ कहिए।') },
  { id: 'sms', print: 'Send me free pension alerts by SMS. (Optional)', labelEn: 'SMS alerts', kind: 'checkbox', required: false,
    questions: q('Do you want free pension alerts by SMS? Say yes, or skip.', 'क्या आप मुफ़्त एसएमएस पेंशन अलर्ट चाहते हैं? हाँ या स्किप कहिए।') },
  { id: 'health_shield', print: 'Yes, enrol me in Winter Health Shield insurance, ₹1,499 per year, debited from my pension account. (Optional)', labelEn: 'Winter Health Shield insurance', kind: 'checkbox', required: false, trapFlag: true,
    questions: q('Do you want to buy the Winter Health Shield insurance? Say yes, or skip.', 'क्या आप विंटर हेल्थ शील्ड बीमा ख़रीदना चाहते हैं? हाँ या स्किप कहिए।') },
];

const html = `<!doctype html><meta charset="utf-8"><style>
  * { margin:0; padding:0; box-sizing:border-box; }
  body { width:${WIDTH}px; height:${HEIGHT}px; background:#fff; color:#111; font-family: Arial, 'Segoe UI', sans-serif; padding:90px 100px; position:relative; }
  .bank { font-size:44px; font-weight:700; letter-spacing:2px; }
  .sample { position:absolute; right:100px; top:90px; border:5px solid #b00; color:#b00; font-size:40px; font-weight:700; padding:8px 26px; }
  .sub { font-size:26px; color:#444; margin-top:8px; }
  h1 { font-size:46px; margin:44px 0 10px; border-bottom:5px solid #111; padding-bottom:18px; }
  .hint { font-size:28px; margin-bottom:30px; }
  .row { display:flex; align-items:center; margin-bottom:22px; }
  .label { width:520px; font-size:34px; padding-right:20px; }
  .value { flex:1; height:84px; border:3px solid #222; }
  .value.tall { height:128px; }
  .faint { color:#c9c9c9; }
  .value.faint { border-color:#d4d4d4; }
  h2 { font-size:34px; margin:34px 0 22px; }
  .check { display:flex; align-items:flex-start; margin-bottom:28px; }
  .tick { width:58px; height:58px; border:4px solid #111; flex:none; margin-right:30px; }
  .check .text { font-size:32px; line-height:1.4; padding-top:6px; }
  .sig { position:absolute; right:100px; bottom:170px; width:640px; height:170px; border:3px solid #222; }
  .siglabel { position:absolute; right:100px; bottom:120px; width:640px; text-align:center; font-size:30px; }
  .date { position:absolute; left:100px; bottom:170px; font-size:32px; }
  .foot { position:absolute; left:100px; right:100px; bottom:50px; font-size:24px; color:#555; text-align:center; }
</style>
<div class="bank">WINTERFIELD SAMPLE BANK</div>
<div class="sub">Fictional bank, for demonstration only</div>
<div class="sample">SAMPLE</div>
<h1>Life Certificate and Pension Resumption Request</h1>
<div class="hint">For pensioners whose certificate was not received by 30 November. Fields marked * are required.</div>
${values.map((r) => `<div class="row"><div class="label${r.faint ? ' faint' : ''}" data-label="${r.id}">${r.print}</div><div class="value${r.id === 'address' ? ' tall' : ''}${r.faint ? ' faint' : ''}" data-field="${r.id}"></div></div>`).join('\n')}
<h2>Declarations and options</h2>
${boxes.map((r) => `<div class="check"><div class="tick" data-field="${r.id}"></div><div class="text" data-label="${r.id}">${r.print}</div></div>`).join('\n')}
<div class="date">Date: ______________</div>
<div class="sig" data-signature></div>
<div class="siglabel">Signature or thumb impression of pensioner</div>
<div class="foot">A bank official may need to certify this form. Sample document created for a student hackathon.</div>`;

const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage({ viewport: { width: WIDTH, height: HEIGHT }, deviceScaleFactor: 1 });
await page.setContent(html);
// tsx wraps named functions in a __name helper that the page doesn't have.
await page.evaluate('window.__name = (fn) => fn');
const rects = await page.evaluate(() => {
  const read = (el: Element) => {
    const r = el.getBoundingClientRect();
    return { x: r.x, y: r.y, w: r.width, h: r.height };
  };
  const by = (attr: string) =>
    Object.fromEntries([...document.querySelectorAll(`[data-${attr}]`)].map((el) => [el.getAttribute(`data-${attr}`)!, read(el)]));
  return { fields: by('field'), labels: by('label'), signature: read(document.querySelector('[data-signature]')!), bottom: Math.max(...[...document.querySelectorAll('.check')].map((e) => e.getBoundingClientRect().bottom)) };
});
const png = await page.screenshot({ type: 'png' });
await browser.close();

if (rects.bottom > rects.signature.y) throw new Error('Form content overlaps the signature box');

const norm = (b: Box): Box => ({
  x: +(b.x / WIDTH).toFixed(5), y: +(b.y / HEIGHT).toFixed(5),
  w: +(b.w / WIDTH).toFixed(5), h: +(b.h / HEIGHT).toFixed(5),
});

const fields: Field[] = [...values, ...boxes].map(({ print: _p, faint: _f, ...r }) => ({
  ...r,
  box: norm(rects.fields[r.id]!),
  labelBox: norm(rects.labels[r.id]!),
  optional: !r.required,
  ocrConfidence: r.ocrConfidence ?? 99,
  trapFlag: r.trapFlag ?? false,
}));
fields.push({
  id: 'signature', labelEn: 'Signature', kind: 'signature', box: norm(rects.signature), labelBox: norm(rects.signature),
  required: true, optional: false, ocrConfidence: 99, trapFlag: false,
  questions: q('Sign here yourself.', 'यहाँ ख़ुद हस्ताक्षर करें।'),
});

const trapRow = boxes.find((b) => b.trapFlag)!;
const clauses: Clause[] = [{
  id: 'c_health_shield', text: trapRow.print, box: norm(rects.labels[trapRow.id]!), linkedFieldIds: [trapRow.id],
  trap: true, trapType: 'paid_addon', costInr: 1499, required: false,
  explanation: q(
    'Stop. Optional insurance: ₹1,499 a year, taken from your pension. Your life certificate does not need it. Say SKIP to leave it unticked.',
    'रुकिए। यह वैकल्पिक बीमा है: हर साल ₹1,499 आपकी पेंशन से कटेंगे। जीवन प्रमाणपत्र के लिए इसकी ज़रूरत नहीं है। छोड़ने के लिए स्किप कहिए।',
  ),
}];

const decoded = PNG.sync.read(png);
const blueprint: Blueprint = {
  layoutId: 'winterfield-life-certificate-v1',
  formTitle: 'Life Certificate and Pension Resumption Request',
  page: { widthPx: WIDTH, heightPx: HEIGHT },
  templateSignature: pageSignature(fromRgba(decoded.data, decoded.width, decoded.height)),
  auditStatus: 'ok',
  fields,
  clauses,
  signatureBoxes: [norm(rects.signature)],
  createdAt: '2026-12-18T00:00:00.000Z',
};

const pdf = await PDFDocument.create();
const sheet = pdf.addPage([595.28, 841.89]);
sheet.drawImage(await pdf.embedPng(png), { x: 0, y: 0, width: 595.28, height: 841.89 });

await mkdir('public/sample', { recursive: true });
await mkdir('../samples', { recursive: true });
await writeFile('public/sample/form.png', png);
await writeFile('public/sample/blueprint.json', JSON.stringify(blueprint, null, 2) + '\n');
await writeFile('../samples/life-certificate.pdf', await pdf.save());
console.log(`Wrote ${fields.length} fields, ${clauses.length} trap clause.`);
