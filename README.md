# SIGHTFORM

**AWS reads the form. Only your device reads you.**

**Try it:** https://main.dvi11hj1p9fcm.amplifyapp.com (Chrome). Tap **Try it by typing**, or **Try the sample form with voice**.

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
    web["Amplify Hosting<br/>app and /api on one address"]
    api["API Gateway + Lambda"]
    queue["SQS"]
    subgraph ec2["EC2, no open ports"]
      rek["Rekognition + our box finder<br/>words and blanks"]
      llm["Open model via Strands Agents<br/>questions, trap audit"]
      polly["Polly<br/>spoken questions"]
    end
    db[("DynamoDB + S3<br/>one blueprint per layout")]
    web --> api --> queue --> ec2
    api & ec2 <--> db
  end
  cam -- "layout fingerprint;<br/>empty page, after a spoken yes" --> web
  web -- "blueprint and recordings" --> talk
```

A form is read once. The next person with the same form gets the stored blueprint and uploads nothing.

| AWS | What it does here |
|---|---|
| Rekognition `DetectText` | Reads the words on the empty page. The blanks and tick boxes come from the same line finder the phone uses |
| [Strands Agents](https://strandsagents.com/) (AWS open source) on EC2, running Qwen 3.5 2B through Ollama | Turns each label into a plain spoken question and audits the tick boxes for paid add-ons, waivers and data sharing |
| Polly (Kajal) | Records the questions and warnings about the form |
| Amplify Hosting, API Gateway, Lambda, SQS, DynamoDB, S3 | Serve the app and hand new forms to the server ([infra/](infra/)) |
| [Cedar](https://www.cedarpolicy.com/) (AWS open source) | Decides, on the phone, what may be written or ticked ([policies/](policies/)) |

**Why not Textract and Bedrock?** The app was built for Textract, Nova and Ergo, and that code is still here (`Engine=bedrock` in [infra/template.yaml](infra/template.yaml)). The new AWS account we had for the hackathon was refused Textract, Bedrock and CloudFront while it awaited verification, so the version that runs uses the services above. Textract, Nova and Ergo have never run.

What the print settles is not left to the model: asterisks decide what is required, a label like "Aadhaar number" decides what kind of answer fits, a declaration is read out in its printed words, and a box that mentions a premium or a debit is flagged even if the model misses it ([functions/shared/printed.ts](functions/shared/printed.ts)).

## What is done

| Part | State |
|---|---|
| Voice interview, trap warning, Cedar rules, filled PDF, offline | Working; tested in real Chrome with the network off, locally and on the deployed site |
| Camera guidance, auto-capture, straightening, blank-form check | Working; tested on generated photos and tried on an Android phone with the sample form |
| Reading a form the app has never seen, on AWS | Working end to end on the deployed site in real Chrome with a simulated camera: 3 to 4 minutes for the sample page, then a second phone gets it without uploading. With phone photos the page is read, but the rupee sign, some asterisks and the signature box were sometimes misread |
| Sharing the PDF, and guiding a finger or pen to the signature box | Working in real Chrome on generated video; **not yet tried on a phone** |
| Textract, Nova, Ergo | Written, **never run**: the account was not allowed |

`functions/recorded/sample/` holds stand-in answers for working without an account. They were built from the sample form's layout and are not recordings of AWS output.

### Trap audit score

Twelve short clauses, six of them traps (`functions/shared/trap-set.json`), run on the server itself (`node scripts/score.mjs`):

| Model | Correct | Traps missed | False alarms |
|---|---|---|---|
| Qwen 3.5 2B (used) | 12/12 | none | none |
| Qwen 3.5 2B + printed-word rule | 12/12 | none | none |
| Qwen 3.5 4B | no usable answer: it twice stated a price the form does not print, so the answer was rejected | | |

The set is small and was written by us, so read this as a sanity check, not a measure of accuracy. The printed-word rule that backs up the model was written with these clauses in view, so the second row is not independent evidence for the rule.

## Privacy, as built

- Speech is recognised on the phone (Whisper in WebAssembly). Only voices marked as on-device speak the person's answers.
- Before the first question the app is **sealed**: a service worker and an in-page guard block all network use. A test checks that the server receives nothing.
- Answers are stored AES-GCM encrypted in the browser and erased on request. They have no route to the server: the API accepts a layout fingerprint and a picture of an empty page, nothing else.
- The page is checked for writing before anything is sent, and sending a new page needs a spoken yes.
- **One limit:** on a form nobody has read, the phone cannot tell black handwriting *outside* the boxes and lines from print, and neither can Rekognition. Such a page could be uploaded after the spoken yes. It is therefore **not given to any other phone until a person has looked at it** (`npm run review`). Blue ink and writing in boxes or on lines are caught on the phone.
- Everything on AWS runs in Mumbai (ap-south-1).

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
npm run live     # Textract and Bedrock, with the `sightform` AWS profile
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

Names are read back as words. If one was heard wrong, say "no" and spell it with words, like "N for Nagpur, A for apple". Speech recognition often gets Indian names wrong from the sound alone, and gets spelled words far more reliably.

**Talking to it.** At any question you can say *skip*, *repeat*, *go back*, *explain*, *how many left*, *read my answers*, *slower*, *faster*, *help* or *stop*. On the finished screen, **Talk to me** takes requests such as *read my answers*, *change my mobile number*, *save*, *help me sign* or *start again*.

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
| [Strands Agents](https://github.com/strands-agents) (AWS open source) | Apache-2.0 |
| [Ollama](https://github.com/ollama/ollama) | MIT |
| [Qwen 3.5](https://huggingface.co/Qwen) by Alibaba | Apache-2.0 |
| [jpeg-js](https://github.com/jpeg-js/jpeg-js), [pngjs](https://github.com/pngjs/pngjs) | BSD-3-Clause, MIT |
| [React](https://react.dev/) | MIT |
| [AWS SDK for JavaScript](https://github.com/aws/aws-sdk-js-v3) | Apache-2.0 |

AI coding tools used: Claude Code.
