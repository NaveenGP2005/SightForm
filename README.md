# SIGHTFORM

**AWS reads the form. Only your device reads you.**

Fill a paper form by voice. It is built for Dadi, 74, with low vision, who missed the 30 November life certificate deadline and now has a paper form she cannot read.

Point the phone at the form. Beeps guide it into place. The app asks each question aloud, warns about boxes that would cost money, and makes a filled PDF, with nothing she says leaving the phone. After she prints it, the app guides her finger or pen to the signature box.

The bank, the person and the form in this repo are fictional.

## How it works

```mermaid
flowchart LR
  subgraph phone["Phone: everything about the person"]
    cam["Camera + beep guidance<br/>straighten, blank check"]
    talk["Interview<br/>Whisper speech to text"]
    cedar["Cedar rules"]
    pdf["Filled PDF"]
    cam --> talk --> cedar --> pdf
  end
  subgraph aws["AWS: the blank form only"]
    cf["CloudFront + S3<br/>app and /api on one address"]
    api["API Gateway + Lambda"]
    worker["Worker Lambda"]
    textract["Textract<br/>boxes and labels"]
    nova["Bedrock Nova 2 Lite<br/>plain questions"]
    ergo["Bedrock Ergo<br/>trap audit"]
    polly["Polly<br/>spoken questions"]
    db[("DynamoDB + S3<br/>one blueprint per layout")]
    cf --> api --> worker
    worker --> textract & nova & ergo & polly
    api & worker <--> db
  end
  cam -- "layout fingerprint;<br/>empty page, after a spoken yes" --> cf
  cf -- "blueprint and recordings" --> talk
```

A form is read once. The next person with the same form gets the stored blueprint and uploads nothing.

| AWS service | What it does here |
|---|---|
| Textract `AnalyzeDocument` | Finds the labels, blanks and tick boxes on the empty page |
| Bedrock, Nova 2 Lite | Turns each label into a plain spoken question |
| Bedrock, Ergo | Audits the tick boxes for paid add-ons, waivers and data sharing |
| Polly (Kajal) | Records the questions and warnings about the form |
| Lambda, API Gateway, DynamoDB, S3, CloudFront | Serve the app and read new forms ([infra/template.yaml](infra/template.yaml)) |
| [Cedar](https://www.cedarpolicy.com/) | Decides, on the phone, what may be written or ticked ([policies/](policies/)) |

## What is done

| Part | State |
|---|---|
| Voice interview, trap warning, Cedar rules, filled PDF, offline | Working; tested in real Chrome with the network off |
| Camera guidance, auto-capture, straightening, blank-form check | Working; tested on generated photos and tried on an Android phone with the sample form |
| Reading a form the app has never seen | Working end to end on a laptop, with **stored stand-in answers** in place of AWS |
| Sharing the PDF, and guiding a finger or pen to the signature box | Working in real Chrome on generated video; **not yet tried on a phone** |
| Textract, Nova, Ergo, Polly, deployment | Code and template written; **not yet run against AWS** |

The stand-in answers in `functions/recorded/sample/` were built from the sample form's layout. They are not recordings of AWS output.

### Trap audit score

Twelve short clauses, six of them traps (`functions/shared/trap-set.json`). Not yet run; `npm run score` in `functions/` prints the table that belongs here.

## Privacy, as built

- Speech is recognised on the phone (Whisper in WebAssembly). Only voices marked as on-device speak the person's answers.
- Before the first question the app is **sealed**: a service worker and an in-page guard block all network use. A test checks that the server receives nothing.
- Answers are stored AES-GCM encrypted in the browser and erased on request. They have no route to the server: the API accepts a layout fingerprint and a picture of an empty page, nothing else.
- The page is checked for writing before anything is sent, and sending a new page needs a spoken yes.
- **One limit:** on a form nobody has read, the phone cannot tell black handwriting *outside* the boxes and lines from print. Such a page could be uploaded. Textract then detects the handwriting, and the image is deleted without being used. Blue ink and writing in boxes or on lines are caught on the phone.
- The models run through global inference profiles, so the blank page may be processed outside India.

## Run it

Needs Node 22+ and Chrome.

```bash
cd web
npm install
npm run assets   # one-time: speech models and runtime, about 145 MB
npm start        # builds, then serves http://localhost:4173
```

To read new forms, also start the backend in a second terminal:

```bash
cd functions
npm install
npm start        # stored answers, no AWS account; knows only the sample form
npm run live     # real AWS services, with the `sightform` AWS profile
```

`npm run dev` also works, but the offline cache is off there. To deploy, see [DEPLOY.md](DEPLOY.md).

### On an Android phone

With USB debugging on and the phone connected:

```bash
adb reverse tcp:4173 tcp:4173
```

Then open `http://localhost:4173` in Chrome on the phone.

### Using it

Print [samples/life-certificate.pdf](samples/life-certificate.pdf), put it on a dark cloth and tap **Scan my paper form**. Headphones make the direction of the beeps clearer.

Every name is read back letter by letter. If it was heard wrong, say "no" and spell it with words, like "N for Nagpur, A for apple". Speech recognition often gets Indian names wrong from the sound alone, and gets spelled words far more reliably.

**Signing.** Print the saved PDF, put it on a dark cloth and press **Help me sign** (or **Help me sign a printed form** on the start screen, any time later). Hold the phone over the whole page with the other hand away, then reach in from below with one finger or the tip of an ordinary pen. The app says how far to move, and when you are where the signature starts. With a finger: keep it there, put the phone down, and sign beside it.

- `?typed` answers a scanned form by keyboard.
- `?capturetest` scans repeatedly and shows the measurements of each attempt.
- `?speechtest` measures speech recognition speed and accuracy on this device.

After rebuilding, if the app shows an error on start, reload the page once.

## Test it

```bash
cd functions
npm install && npm test && npm run typecheck

cd ../web
npm test && npm run typecheck && npm run lint
npm run build && npm run e2e   # real Chrome; the voice tests need Windows
```

## Not done yet

- Hindi and Kannada: questions are asked and answered in English.
- Filling the answers onto the original paper: the answers are in the PDF, which needs printing.

## Credits

| Component | Licence |
|---|---|
| [Cedar](https://www.cedarpolicy.com/) (AWS open source) | Apache-2.0 |
| [Whisper](https://github.com/openai/whisper) by OpenAI, ONNX export by [onnx-community](https://huggingface.co/onnx-community) | See the model cards |
| [Transformers.js](https://github.com/huggingface/transformers.js) | Apache-2.0 |
| [ONNX Runtime](https://github.com/microsoft/onnxruntime) | MIT |
| [pdf-lib](https://github.com/Hopding/pdf-lib) | MIT |
| [React](https://react.dev/) | MIT |
| [AWS SDK for JavaScript](https://github.com/aws/aws-sdk-js-v3) | Apache-2.0 |

AI coding tools used: Claude Code.
