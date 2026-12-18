# SIGHTFORM

**AWS reads the form. Only your device reads you.**

Fill a paper form by voice. Built for Dadi, 74, with low vision, who missed the 30 November life certificate deadline and needs a paper form she can't read.

## Status

| Part | State |
|---|---|
| Voice interview, trap warning, Cedar safety rules, filled PDF, offline | Working on the built-in sample form |
| Camera capture: guidance, auto-capture, straightening, blank-form check | Working in browser tests on generated photos; phone testing next |
| AWS form reading (Textract, Nova, Ergo, Polly) | Not built yet. The sample form uses a hand-authored blueprint |

The bank and form in this repo are fictional.

## Run it

Needs Node 22+ and Chrome.

```bash
cd web
npm install
npm run assets   # one-time: speech models and runtime, about 145 MB
npm start        # builds, then serves http://localhost:4173
```

`npm run dev` also works, but the offline cache is off there.

### On an Android phone

With USB debugging on and the phone connected:

```bash
adb reverse tcp:4173 tcp:4173
```

Then open `http://localhost:4173` in Chrome on the phone. `http://localhost:4173/?speechtest` measures speech recognition speed and accuracy.

Every name is read back letter by letter. If it was heard wrong, say "no" and spell it with words, like "N for Nagpur, A for apple". Speech recognition often gets Indian names wrong from the sound alone, and gets spelled words far more reliably.

## Scan a paper form

Print [samples/life-certificate.pdf](samples/life-certificate.pdf), put it on a dark cloth and tap **Scan my paper form**. Beeps and short directions guide the phone (headphones make the direction of the beeps clearer), the picture is taken by itself, and a page that already has writing on it is refused.

- `?capturetest` scans repeatedly and shows the result and measurements of each attempt.
- `?typed` answers a scanned form by keyboard.

All image processing runs on the phone, in a worker with the network locked. So far the blank-form check knows only the sample form.

After rebuilding, if the app shows an error on start, reload the page once.

## Test it

```bash
npm test          # unit tests, including every Cedar rule
npm run typecheck
npm run lint
npm run build && npm run e2e   # real Chrome, offline; the voice test needs Windows
```

## Privacy, as built

- Speech is recognised on the device (Whisper in WebAssembly).
- Only voices marked as on-device are used to speak.
- Before the first question the app is **sealed**: a service worker and an in-page guard block all network use. The server's request log stays empty, and a test checks that.
- Answers are stored AES-GCM encrypted in the browser, and erased on request.

## Credits

| Component | Licence |
|---|---|
| [Cedar](https://www.cedarpolicy.com/) (AWS open source) | Apache-2.0 |
| [Whisper](https://github.com/openai/whisper) by OpenAI, ONNX export by [onnx-community](https://huggingface.co/onnx-community) | See the model cards |
| [Transformers.js](https://github.com/huggingface/transformers.js) | Apache-2.0 |
| [ONNX Runtime](https://github.com/microsoft/onnxruntime) | MIT |
| [pdf-lib](https://github.com/Hopding/pdf-lib) | MIT |
| [React](https://react.dev/) | MIT |

AI coding tools used: Claude Code.
