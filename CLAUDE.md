# CLAUDE.md — SIGHTFORM build spec

> **Read `PLAN.md` first.** It sets the winter theme, scope, build order and fixes to this spec. Where the two disagree, `PLAN.md` wins. In particular, its phases replace the milestones in §7, and its Cedar, capture, API and voice fixes replace the matching parts of §2, §4, §5 and §6.

You are building **SIGHTFORM** for a hackathon. It is a browser app that helps blind, elderly and motor-impaired users fill **physical paper forms** (bank KYC, hospital consent, UDID, pension). It uses a webcam or phone camera, spatial audio, voice, and a small AWS backend.

Ship a **working end-to-end demo on one form** before adding anything else. Follow the milestone order in §7.

---

## 1. Non-negotiable invariants

Check every change against these. If a change would break one, stop and flag it.

1. **PII never leaves the device.** Personal values include name, DOB, Aadhaar, PAN, phone, address, bank details and medical info. They must never be sent in any network request, log, analytics event, error report, URL or query string.
2. **Only the blank form goes to AWS.** Upload only the deskewed image of a page that passed the blank-form guard (§5.2).
3. **Speech for PII stays on device.** Use on-device speech-to-text for answers. Use `window.speechSynthesis` to read back user values. AWS Transcribe and Polly must never see user answers.
4. **Cedar gates every fill/tick.** Nothing is stamped on the PDF unless the in-browser Cedar check returns `Allow`. On `Deny`, the app speaks the reason.
5. **The app never auto-ticks optional or trap fields.** Ticking one needs an explicit spoken confirmation from the user after the warning.
6. **Low OCR confidence (< 85) means refuse and explain.** Never guess.
7. **The app works offline after the blueprint loads.** The demo turns Wi-Fi off mid-flow.

Add an automated test that intercepts `fetch`/`XMLHttpRequest`/`WebSocket` during the interview and stamping phases and fails if any request is made.

---

## 2. Tech stack

### Frontend (`/web`)
- Vite + TypeScript + React (keep UI minimal; this is an audio-first app)
- **OpenCV.js:** corner detection, ORB features, `findHomography`, `warpPerspective`, HSV colour tracking
- **MediaPipe Tasks Vision:** `HandLandmarker` (should-have), `FaceLandmarker` (stretch)
- **Web Audio API:** `PannerNode` (HRTF) for sonar pings
- **On-device STT:** transformers.js Whisper (tiny/base, WebGPU with WASM fallback). Vosk-browser is the alternative.
- **TTS:** `speechSynthesis` for PII and Kannada. Cached Polly MP3s from S3 for form questions.
- **Web Crypto:** AES-GCM vault in IndexedDB. Key derived with PBKDF2 from a spoken PIN, or kept as a non-extractable `CryptoKey`.
- **@cedar-policy/cedar-wasm:** policy enforcement in the browser
- **pdf-lib:** stamp values onto the scanned page image wrapped in a PDF

### Backend (`/infra`, `/functions`), region `ap-south-1`
- AWS CDK (TypeScript) or SAM, whichever the team is faster with; default CDK
- API Gateway HTTP API → Lambda (Python 3.12 or Node 20)
- Amazon Textract `AnalyzeDocument` with `FeatureTypes=[FORMS, TABLES, SIGNATURES, LAYOUT]`
- Bedrock **Nova 2 Lite**: plain-language questions in hi-IN / en-IN / kn-IN
- Bedrock **Ergo 1.0** (`global.amazon.ergo-1.0` inference profile): trap audit. Runs **once per layout**, never per user.
- Polly Neural (Kajal, `hi-IN` / `en-IN`): question audio → S3
- DynamoDB: blueprint cache, keyed by `layoutId`
- Amazon Verified Permissions: holds the Cedar policies (source of truth). Export them to the frontend at build time.
- Step Functions: **stretch only**. Start with a single orchestrating Lambda.

### Known constraints
- Textract FORMS supports only EN/FR/DE/IT/PT/ES. Hindi is supported only for text/tables/signatures/layout. Kannada is not supported. Extract keys from the **English labels** and let Nova translate.
- Transcribe Kannada is batch-only, so it is not used anyway (STT is on device).
- Polly has no Kannada voice, so use `speechSynthesis` for Kannada.
- Ergo always reasons, which is slow and billed per output token. Cache its output aggressively.

---

## 3. Repo layout

```
sightform/
├── CLAUDE.md
├── web/
│   ├── src/
│   │   ├── capture/        # corner detect, sonar framing, deskew, blank guard
│   │   ├── audio/          # sonar (PannerNode), tts, earcons
│   │   ├── stt/            # on-device whisper worker
│   │   ├── vault/          # AES-GCM IndexedDB vault
│   │   ├── policy/         # cedar-wasm wrapper + exported policies
│   │   ├── interview/      # state machine: question -> answer -> confirm -> policy -> store
│   │   ├── stamp/          # pdf-lib stamping
│   │   ├── track/          # fingertip + coloured pen-tip tracking, page-space mapping
│   │   ├── templates/      # client-side layout matcher (ORB / pHash)
│   │   └── api/            # ONLY blueprint fetch + blank upload live here
│   └── tests/
├── functions/
│   ├── blueprint/          # orchestrator lambda
│   └── shared/             # prompts, schemas
├── policies/
│   ├── schema.cedarschema
│   └── fill.cedar
├── infra/                  # CDK app
└── samples/                # one blank public form (PDF + photo)
```

Rule: **only `web/src/api/` may import `fetch`**. Enforce this with an ESLint `no-restricted-globals` / `no-restricted-imports` rule.

---

## 4. Data contracts

### 4.1 Blueprint (returned by backend, cached in DynamoDB and IndexedDB)

```ts
type Blueprint = {
  layoutId: string;                 // stable id for this form layout
  formTitle: string;
  page: { widthPx: number; heightPx: number };   // deskewed canvas size
  templateSignature: string;        // pHash/ORB summary for client matching
  fields: Field[];
  clauses: Clause[];
  signatureBoxes: Box[];
  createdAt: string;
};

type Box = { x: number; y: number; w: number; h: number }; // normalised 0..1, page space

type Field = {
  id: string;
  labelEn: string;
  kind: "text" | "date" | "checkbox" | "number" | "signature";
  box: Box;                         // where the value goes
  labelBox: Box;
  required: boolean;
  optional: boolean;
  ocrConfidence: number;            // 0..100 from Textract
  trapFlag: boolean;
  piiCategory?: "name" | "dob" | "aadhaar" | "pan" | "phone" | "address" | "bank" | "medical" | "other";
  questions: { "en-IN": string; "hi-IN": string; "kn-IN"?: string };
  audio?: { "en-IN"?: string; "hi-IN"?: string };   // S3 URLs, question audio only
  validation?: { regex?: string; length?: number };
};

type Clause = {
  id: string;
  text: string;
  box: Box;
  linkedFieldIds: string[];
  trap: boolean;
  trapType?: "paid_addon" | "liability_waiver" | "data_sharing" | "auto_renewal" | "other";
  costInr?: number;
  explanation: { "en-IN": string; "hi-IN": string };  // spoken alert text
  required: boolean;
};
```

### 4.2 API

```
POST /blueprint/match
  body: { templateSignature: string }
  200: { layoutId, blueprint } | 404

POST /blueprint/compile
  body: multipart { image: <blank deskewed JPEG>, templateSignature }
  200: { layoutId, blueprint }
```
Nothing else. No endpoint accepts user values.

### 4.3 Ergo trap-audit prompt (in `functions/shared/prompts/trap_audit.md`)
Input: Textract LAYOUT text plus the list of checkbox fields. Output: strict JSON `Clause[]`. The prompt instructs:
- Flag optional paid add-ons, bundled insurance, liability waivers, data-sharing consents and auto-renewals.
- Mark `required` only if the text states it is mandatory.
- Never invent costs. Leave `costInr` null if the amount isn't printed.
- Write the explanation in plain spoken language, ≤ 25 words, ending with "Say SKIP to leave it unticked."

Validate the output against a JSON schema. Retry once on failure, then fall back to `trap=false` with `ocrConfidence` lowered so that Cedar refuses the field.

---

## 5. Module specs

### 5.1 Capture + sonar
- Camera at 1280×720. Run detection on a downscaled frame at ≥ 15 FPS (target 30).
- Pipeline: grayscale → blur → Canny → `findContours` → largest 4-point polygon whose area is > 25% of the frame.
- Score framing as `{area, skew, centerOffset, blur(Laplacian var), brightness}`.
- Sonar: pan the ping toward the direction to move. Pitch rises as the page gets closer. Ping rate rises as alignment improves. Short spoken cues every ~2 s ("move left", "tilt", "hold steady").
- Auto-capture after **N=10 consecutive good frames**. Then `warpPerspective` to a fixed A4-ratio canvas (e.g. 1654×2339).

### 5.2 Blank-form guard
After deskewing, look for dark-pixel ink inside the fields of any template that matched. If there is no match, use handwriting heuristics (stroke density outside printed text lines). Above the threshold, speak "This form already has writing on it. I won't upload it." and block the upload.

### 5.3 Template match → blueprint
1. Compute `templateSignature` locally and call `/blueprint/match`.
2. On a miss, call `/blueprint/compile`.
3. Cache the blueprint in IndexedDB.

### 5.4 Interview state machine
States: `ASK → LISTEN → NORMALISE → CONFIRM → POLICY → STORE → NEXT`

- For clauses linked to a field, speak the clause alert **before** asking that field.
- `NORMALISE` converts spoken digits ("double four") and Hindi number words into values, then applies validation.
- `CONFIRM` reads the value back via `speechSynthesis` and waits for yes/no (voice; head-nod in stretch).
- `POLICY` runs the Cedar check (§6). On deny, speak the reason and skip.
- `STORE` encrypts the value into the vault.

### 5.5 Stamping
pdf-lib: embed the deskewed page image, draw text inside `field.box` with auto-fit font size, and draw ✓ for allowed checkboxes. Never draw on signature boxes. Save the result locally (download / share sheet).

### 5.6 Point-to-read (should)
Map the HandLandmarker index tip (landmark 8) to page space using the inverse homography from the **live** frame (re-detect the page each frame). Find the LAYOUT line under the point, debounce 300 ms, then speak it. If the point is in a trap clause, play the alert.

### 5.7 Signature sonar (should)
Track a coloured tape on the pen tip with an HSV mask → largest blob centroid, then map it to page space. Compare with the `signatureBoxes[0]` centre. Convert the pixel offset to cm using the A4 page width (21 cm). Speak "X cm right / Y cm down". When the pen is inside the box, play a continuous tone and say "centred, safe to sign".

### 5.8 Head-nod / blink (stretch)
FaceLandmarker pitch delta for nod = yes, yaw for shake = no, and an eye-aspect-ratio threshold for a deliberate long blink.

---

## 6. Cedar

`policies/schema.cedarschema`: entities `Agent`, `User`, `Field` with attributes `required: Bool`, `optional: Bool`, `ocrConfidence: Long`, `trapFlag: Bool`. Actions `fill`, `tick`. Context `userConfirmedAloud: Bool`.

`policies/fill.cedar`:
```cedar
permit (principal == Agent::"sightform", action in [Action::"fill", Action::"tick"], resource)
when { resource.required && resource.ocrConfidence >= 85 && !resource.trapFlag };

forbid (principal == Agent::"sightform", action == Action::"tick", resource)
when { resource.optional || resource.trapFlag };

permit (principal == User::"owner", action == Action::"tick", resource)
when { context.userConfirmedAloud && resource.ocrConfidence >= 85 };

forbid (principal, action, resource)
when { resource.ocrConfidence < 85 };
```
Map each deny to a spoken reason: low confidence / optional / trap.

Unit tests should cover every branch, including an optional field with no confirmation (deny) and a trap field ticked by the user after confirmation (allow).

---

## 7. Milestones (do in order)

**M1 — Skeleton:** repo, CDK stack deploys, `/blueprint/compile` returns a stub, web app loads the camera.
*Accept:* `cdk deploy` succeeds, the page shows the camera feed.

**M2 — Capture:** corner detection, sonar, auto-capture, deskew, blank guard.
*Accept:* a blindfolded tester captures the sample form in < 30 s, and the output is visibly straight.

**M3 — Blueprint pipeline:** Textract → Nova questions → Ergo audit → Polly → DynamoDB. Client matcher with cache hit/miss.
*Accept:* the sample form compiles into a valid `Blueprint`, and a second call hits the cache in < 100 ms.

**M4 — Interview + vault + Cedar:** on-device STT, confirm loop, encrypted storage, policy gate, trap alert.
*Accept:* with Wi-Fi off, every sample field is filled by voice, the trap clause is refused unless the user confirms, and the network-intercept test passes.

**M5 — Stamping:** filled PDF generated offline.
*Accept:* values sit inside their boxes on the output PDF, and signature boxes are untouched.

**M6 (should) — Signature sonar + point-to-read.**

**M7 (stretch) — Nod/blink, Kannada, Step Functions, AVP console demo.**

---

## 8. Engineering rules

- TypeScript strict mode. No `any` in `policy/`, `vault/` or `api/`.
- Never `console.log` vault contents or user answers. Add a lint rule banning `console.*` in `vault/` and `interview/`.
- Run heavy CV and STT in Web Workers.
- Every user-facing state has a spoken equivalent. No UI-only information.
- Keep secrets in env / SSM. Never commit AWS keys.
- **Git:** commit under the repo owner's configured name and email. Do **not** add `Co-Authored-By` trailers, session links, or "Generated with" footers to commits or PRs.

---

## 9. Demo checklist

1. Blindfolded capture with sonar.
2. Blueprint loads; the DevTools Network tab shows only the blank upload.
3. Turn Wi-Fi off.
4. Fill Aadhaar + bank details by voice → zero requests.
5. Trap alert on the ₹1,499 add-on → "SKIP" → Cedar denies the tick.
6. Pen guided into the signature box.
7. PDF stamped offline.
8. Second run → cache hit < 100 ms.
