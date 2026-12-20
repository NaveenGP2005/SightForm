<div align="center">

# SightForm

### AWS reads the form. Only your device reads you.

Fill a **paper** form by voice, without handing your private details to anyone.

**[▶ Try the live app](https://main.dvi11hj1p9fcm.amplifyapp.com)** · [How it works](#how-it-works) · [Privacy](#your-answers-never-leave-the-phone) · [Run it](#run-it)

![AWS](https://img.shields.io/badge/AWS-Mumbai%20ap--south--1-232F3E)
![Cedar](https://img.shields.io/badge/Policy-Cedar-065178)
![Strands Agents](https://img.shields.io/badge/Agents-Strands-065178)
![Tests](https://img.shields.io/badge/automated%20tests-283-14532d)

</div>

<table>
  <tr>
    <td align="center" width="30%"><img src="docs/screenshots/start.png" alt="Start screen with large buttons to scan a paper form or try the sample" width="100%"></td>
    <td align="center" width="30%"><img src="docs/screenshots/warning.png" alt="A warning about optional insurance costing 1,499 rupees a year, above the question" width="100%"></td>
    <td align="center" width="40%"><img src="docs/screenshots/filled.png" alt="The filled sample form, with the insurance box and signature box left empty" width="100%"></td>
  </tr>
  <tr>
    <td align="center"><b>Start</b><br>Large, high-contrast buttons</td>
    <td align="center"><b>Warned before paying</b><br>"Requests since sealed: 0"</td>
    <td align="center"><b>Filled</b><br>Insurance and signature left alone</td>
  </tr>
</table>

## The problem

Every November, pensioners in India must submit a life certificate to keep their pension coming. Picture **Dadi, 74, with low vision**. She missed the 30 November deadline, so her pension may stop, and on a cold December morning the way back is a paper form she cannot read.

She can hand a stranger her Aadhaar number and bank details, or sign blind and risk ticking a box that buys ₹1,499 of insurance she never wanted.

*Dadi, the bank and the form are fictional.*

## What SightForm does

1. **Guides the camera by sound.** Beeps lead the phone over the page, and it takes the picture by itself.
2. **Asks each question aloud.** She answers aloud, hears it read back, and says yes or no. A name heard wrong can be spelled: "N for Nagpur, A for apple".
3. **Warns before it costs her.** A box that takes money or gives something away gets a spoken warning, and needs a second yes.
4. **Makes a filled PDF** on the phone, to print or share.
5. **Guides her hand to sign.** It tracks a finger or an ordinary pen to the signature box. She signs; the app never does.

While filling she can say *skip*, *repeat*, *go back*, *explain*, *how many left*, *read my answers*, *slower*, *faster*, *help* or *stop*. Afterwards, **Talk to me** takes requests such as *change my mobile number*.

## Try it in one minute

Open **<https://main.dvi11hj1p9fcm.amplifyapp.com>** in Chrome, then either:

- tap **Try it by typing** (no microphone needed), or
- tap **Try the sample form with voice** (downloads about 100 MB of speech model the first time).

At the insurance box, answer **yes** and see what happens. Once the first question is asked, you can turn on airplane mode and finish.

## Your answers never leave the phone

| Promise | How it is enforced |
|---|---|
| Speech is understood on the phone | Whisper runs in the browser (WebAssembly). Only on-device voices read your answers back |
| Nothing goes out while you answer | A service worker and an in-page guard **seal the network** before the first question. A counter on screen shows the attempts, and a test checks the server receives nothing |
| Only one part of the app may use the network | A lint rule forbids network calls outside `web/src/api/` and `web/src/seal/` |
| Answers are protected at rest | AES-256-GCM in IndexedDB with a non-extractable key, erased on request |
| AWS sees only the empty page | The API accepts a layout fingerprint and a picture of a blank page, nothing else. The page is checked for writing, and sending it needs a spoken yes |

**One limit.** On a form nobody has read, neither the phone nor Rekognition can tell black handwriting *outside* the boxes and lines from print. Such a page could be uploaded after the spoken yes, so it is **not given to any other phone until a person has looked at it**.

## Cedar decides what gets written

The rules run in the browser and deny by default. The app itself can never fill or tick anything; only the person can, after confirming ([policies/fill.cedar](policies/fill.cedar)).

```cedar
permit (principal == User::"owner", action == Action::"tick", resource)
when { context.userConfirmed };

forbid (principal, action, resource)
when { resource.ocrConfidence < 85 };       // never guess at unclear print

forbid (principal, action, resource)
when { resource.kind == "signature" };      // only you sign

forbid (principal, action == Action::"tick", resource)
when { resource.trapFlag && !context.warningHeard };
```

The model is not trusted with what the print already settles: asterisks decide what is required, a declaration is read out in its printed words, and a box that mentions a premium or a debit is flagged even if the model misses it ([functions/shared/printed.ts](functions/shared/printed.ts)).

## How it works

```mermaid
flowchart LR
  subgraph phone["Phone: everything about the person"]
    cam["Camera + beep guidance<br/>straighten, blank check"]
    talk["Voice interview<br/>Whisper on device"]
    cedar["Cedar rules"]
    pdf["Filled PDF<br/>+ signing guidance"]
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

**A form is read once.** The next person with the same form gets the stored blueprint and uploads nothing.

| AWS | What it does here |
|---|---|
| [Cedar](https://www.cedarpolicy.com/) (open source) | Decides, on the phone, what may be written or ticked |
| [Strands Agents](https://strandsagents.com/) (open source) | Asks Qwen 3.5 2B (on Ollama, same server) for plain spoken questions and audits tick boxes for paid add-ons, waivers and data sharing |
| Rekognition `DetectText` | Reads the words on the empty page; our own line finder locates blanks and tick boxes |
| Polly (neural, Kajal) | Records the questions and warnings for each new form |
| Amplify Hosting | Serves the app, and proxies `/api` so there is one address |
| API Gateway + Lambda | The API, with throttling and a daily limit on new forms |
| SQS + EC2 | Queues new pages for a reader with no inbound ports |
| DynamoDB + S3 | One blueprint per layout; uploaded pages are deleted once read |
| SAM, CloudFormation, Systems Manager | Deploy and run it without SSH ([infra/](infra/)) |

### Why not Textract and Bedrock?

The app was built for Textract, Nova and Ergo. Our new AWS account was refused Textract, Bedrock and CloudFront while it awaited verification, so we rebuilt those parts on Rekognition, EC2, Strands Agents and Amplify. The original path is still here (`Engine=bedrock` in [infra/template.yaml](infra/template.yaml)) and **has never run**.

## What we measured

| | Result |
|---|---|
| Reading a new form on the deployed server | About 3 to 4 minutes, once per layout |
| Second phone with the same form | No upload |
| Automated tests | 283: 240 app, 31 backend, 12 in real Chrome, plus checks against the live site |

**Trap audit.** Twelve short clauses, six of them traps ([trap-set.json](functions/shared/trap-set.json)), run on the server itself:

| Model | Correct | Traps missed | False alarms |
|---|---|---|---|
| Qwen 3.5 2B (used) | 12/12 | none | none |
| Qwen 3.5 2B + printed-word rule | 12/12 | none | none |
| Qwen 3.5 4B | no usable answer: it twice stated a price the form does not print, so it was rejected | | |

The set is small and we wrote it, so read this as a sanity check, not a measure of accuracy. The printed-word rule was written with these clauses in view, so the second row is not independent evidence for it.

## Honest limits

- **English only.** Hindi and Kannada are not yet asked or answered.
- **Indian names are hard to hear.** Say "no" and spell it. Names are read back as words, so two spellings that sound alike can slip through.
- **Phone photos of new forms can be misread.** We have seen the rupee sign, some asterisks and the signature box read wrongly.
- **Reading a new form needs our small server**, which we switch off after the event. The sample form works without it.
- **The answers go into a PDF**, so it has to be printed. A bank may still need to certify the certificate.

## Run it

Needs Node 22+ and Chrome.

```bash
cd web
npm install
npm run assets   # one-time: speech models and runtime, about 145 MB
npm start        # builds, then serves http://localhost:4173
```

To read new forms locally, also start the backend in a second terminal:

```bash
cd functions
npm install
npm start        # stored answers, no AWS account; knows only the sample form
npm run live     # Textract and Bedrock, with the `sightform` AWS profile
```

`npm run dev` also works, but the offline cache is off there. To deploy, see [DEPLOY.md](DEPLOY.md).

<details>
<summary><b>With a paper form, and on an Android phone</b></summary>

Print [samples/life-certificate.pdf](samples/life-certificate.pdf), put it on a dark cloth and tap **Scan my paper form**. Headphones make the direction of the beeps clearer.

For signing, print the saved PDF, put it on a dark cloth and tap **Help me sign**. Hold the phone over the whole page with your other hand away, then reach in from below with one finger or the tip of a pen.

To run your local build on a phone, connect it with USB debugging on:

```bash
adb reverse tcp:4173 tcp:4173
```

Then open `http://localhost:4173` in Chrome on the phone.

Handy addresses: `?typed` answers a scanned form by keyboard, `?capturetest` shows scan measurements, `?speechtest` measures speech speed and accuracy. After rebuilding, if the app shows an error on start, reload once.

</details>

## Test it

```bash
cd functions
npm install && npm test && npm run typecheck

cd ../web
npm test && npm run typecheck && npm run lint
npm run build && npm run e2e   # real Chrome; the voice tests need Windows
```

## Repository

```
web/         the phone app: capture, speech, interview, Cedar, vault, PDF, signing
functions/   API, form reader, checks and prompts
policies/    Cedar schema and rules
infra/       SAM and CloudFormation templates, website deploy script
samples/     the blank sample form
docs/        submission answers and screenshots
```

`functions/recorded/sample/` holds stand-in answers for working without an account. They were built from the sample form's layout and are not recordings of AWS output.

## Team

| | |
|---|---|
| **NaveenGP2005** | The core app, its tests and the documentation |
| **Prathamesh Sutar** | The AWS backend, interface and voice improvements, and the demo video |

## Credits

| Component | Licence |
|---|---|
| [Cedar](https://www.cedarpolicy.com/) (AWS open source) | Apache-2.0 |
| [Strands Agents](https://github.com/strands-agents) (AWS open source) | Apache-2.0 |
| [AWS SDK for JavaScript](https://github.com/aws/aws-sdk-js-v3) | Apache-2.0 |
| [Whisper](https://github.com/openai/whisper) by OpenAI, ONNX export by [onnx-community](https://huggingface.co/onnx-community) | See the model cards |
| [Qwen 3.5](https://huggingface.co/Qwen) by Alibaba | Apache-2.0 |
| [Ollama](https://github.com/ollama/ollama) | MIT |
| [Transformers.js](https://github.com/huggingface/transformers.js) | Apache-2.0 |
| [ONNX Runtime](https://github.com/microsoft/onnxruntime) | MIT |
| [React](https://react.dev/), [pdf-lib](https://github.com/Hopding/pdf-lib) | MIT |
| [jpeg-js](https://github.com/jpeg-js/jpeg-js), [pngjs](https://github.com/pngjs/pngjs) | BSD-3-Clause, MIT |

AI coding tools used: Claude Code.
