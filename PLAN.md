# SIGHTFORM: execution plan for Winter Hacks

Written Fri 18 Dec 2026, 4:45 PM IST. **Form closes Sun 20 Dec, midnight IST. Our own deadline is Sun 8 PM.**

`CLAUDE.md` stays the build spec. Where this file disagrees with it, this file wins (see §3).

---

## 1. The winter story (this was missing)

The brief is "winter and the festive season". The current docs never mention winter, so as written we would lose points on the first criterion. The product stays the same; the person, the form and the trap change.

> **Dadi is 74 and has low vision. She missed the 30 November life certificate deadline, so her pension may stop in December. It is a cold, foggy morning, her fingers are stiff, and the fix is a paper form she can't read.**

- **The form:** "Life Certificate and Pension Resumption Request".
- **The trap:** a pre-worded tick box for an optional **₹1,499 "Winter Health Shield"** insurance.
- **The line:** *"Fill it at home, warm, in your own voice. One short trip instead of three."*
- **Tagline (keep):** *"AWS reads the form. Only your device reads you."*

The form uses a **made-up bank** and says "SAMPLE" on it. No real bank's name or logo.

**Claims to keep honest**
- A bank official may still have to certify the certificate. We fill the pensioner's part only.
- Jeevan Pramaan (digital certificate) exists. Our user is the person for whom the app or face scan doesn't work.
- RBI guidance says pensioners can submit the certificate at any branch of their pension-paying bank, and mentions paper submission. News reports say most banks accept it late and then pay the arrears. Say "most banks", not "all banks".

---

## 2. What we ship

Judges score only what the video shows, and "one feature that runs beats five that almost do".

| Tier | Feature |
|---|---|
| **Must** | Voice interview → trap warning → Cedar check → filled PDF, all offline |
| **Must** | Beep-guided capture, straighten, blank-form check |
| **Must** | Blank form → AWS → blueprint, cached for the next user |
| **Must** | "Try the sample form" button, so a judge with no paper or camera can use the live link |
| **Should** | Pen guidance to the signature box (only if every Must passes by Sat 8 PM) |
| **Cut** | Finger reading, nod/blink, Kannada, Verified Permissions, LocalStack |

---

## 3. Problems in the current spec, and the fix

| # | Problem | Fix |
|---|---|---|
| 1 | **A 720p webcam is too low-res.** Textract needs text at least 15 px tall. A full A4 page at 720p is about 62 DPI, so 8-pt text is about 7 px. Enlarging it adds no detail. | Capture on a **phone's** rear camera at full photo resolution. Use the small frame only for guidance. |
| 2 | **Read-back can leak personal data.** Some browser voices are remote. This laptop has local Indian English voices (Heera, Ravi) but no local Hindi voice. | Only use voices with `localService === true`. Hindi digits and months play from a pre-downloaded Polly clip set. |
| 3 | **Compile will time out.** HTTP API requests stop at 30 s; Textract + Nova + Ergo + Polly can take longer. | `POST /compile` returns a job ID, a worker Lambda runs, the app polls. |
| 4 | **Cedar blocks harmless optional text** such as email, because only required fields may be filled. It also lets the app tick a *required* declaration without asking. | Text: allow once the user confirms the value aloud. Ticks: always need the user's spoken yes. |
| 5 | **Cache lookup by exact signature fails.** Two photos of one form give slightly different hashes. | Compare by distance, then confirm with ORB feature matching. |
| 6 | **Beeps need all 4 corners**, but a blind user starts with the page half out of frame. | Fall back to the bright page area on a dark cloth, and steer toward its centre. |
| 7 | **A failed trap audit is hidden** by lowering the OCR score. | Add `auditStatus: "ok" / "failed"`. If it failed, the app says so and refuses all ticks. |
| 8 | Offline can break: question audio, speech model and WASM load from the network. | Download everything first, then **seal**: a service worker blocks every request until the PDF is saved. |

**Privacy proof:** the seal is enforced in code, has an automated test, and shows on screen as "Requests since sealed: 0".

**Digits by voice:** ask for Aadhaar in groups of four, read it back, and run its checksum on the device. Keyboard entry is always available. Demo numbers are fake (start with 0 or 1, which real Aadhaar numbers don't).

---

## 4. Architecture

One TypeScript codebase. The Lambda handler and the local server run the **same code**; only the adapters change.

```
 Phone / laptop browser                     Backend (same handler, two modes)
 ──────────────────────                     ─────────────────────────────────
 capture → straighten → blank check         LOCAL: node server on localhost
        │                                          file store + recorded results
        └── blank image only ──────────►    AWS:   API Gateway → Lambda → worker
                                                   Textract   boxes and text
        ◄── blueprint + question audio ──          Nova 2 Lite simple questions
 ═══ SEALED: no network from here ═══              Ergo 1.0    trap audit
 voice Q&A (Whisper) → confirm                     Polly       question audio
 → Cedar (WASM) → encrypted vault                  DynamoDB + S3  cache
 → PDF
```

- **Deploy:** AWS SAM. SAM and **Cedar** are both on the organisers' list of AWS open-source tools, so the project has a real AWS component even if cloud access is delayed.
- **Product form:** a mobile-first **installable web app (PWA)**. One link, "Add to Home screen", own icon, full screen, works offline once loaded. Design for the phone first; the laptop is the fallback. No native app or Play Store before the deadline.
- **Hosting:** Amplify (gives the HTTPS that cameras need). **Region:** `ap-south-1`.
- **Models:** `global.amazon.nova-2-lite-v1:0` and `global.amazon.ergo-1.0`. Both can be called from Mumbai but may run in other regions. That is fine for a blank form, but don't claim "data stays in India".
- **Recorded results** are for tests and local work. The video must show a real AWS compile.

---

## 5. Phases and gates

Don't start a phase until the gate before it passes. Phase 0 runs alongside everything.

### Phase 0: accounts (tonight)
Student verification: **done**.

**AWS teammate, on the new $200 account.** AWS comes second in the build, but access must be checked tonight. Many new accounts report a Bedrock quota of 0, and fixing that can take days.
- [ ] From `ap-south-1`, run one call each: Nova 2 Lite, Ergo 1.0, Textract `AnalyzeDocument`, Polly (Kajal, Hindi).
- [ ] If Bedrock refuses: open a support case, ask on the WeMakeDevs Discord, and submit the credits form, all tonight.
- [ ] Set an AWS Budget alert at $20.
- [ ] Before Phase 3, create a limited IAM user (Bedrock, Textract, Polly, DynamoDB, S3) for the build laptop. Share its keys privately, never in the repo or a chat channel. Save them as the AWS CLI profile `sightform`.
- [ ] Don't use the laptop's existing `sagemaker-cli` login. It belongs to the old account.

**Build laptop owner**
- [ ] Every teammate has checked in to Winter Hacks itself, not only the tour.
- [ ] iQOO Neo 10: turn on USB debugging, install current Chrome, connect by USB, and check that `adb devices` lists it.
- [ ] Get a dark cloth and coloured tape. Print 5 sample forms once Phase 1 creates the PDF.

### Phase 1: local core, no camera (gate: Fri 11 PM)
Built first because it is the part that wins.
1. `git init`, Vite + React + TypeScript, tests, lint rules.
2. Sample form PDF and a hand-written blueprint for it.
3. Interview with typed answers → Cedar → vault → PDF.
4. Add Whisper speech input, read-back, trap alert and the network seal.
5. Measure Whisper speed and digit accuracy **on the phone tonight**. This is the biggest untested assumption in the plan; the fallbacks are in §6.

**Gate:** sample form filled by voice with Wi-Fi off; SKIP leaves the ₹1,499 box empty; zero-request test passes; every Cedar branch is tested.

### Phase 2: local capture (gate: Sat 1 PM)
1. Camera, page detection, beeps, auto-capture, straighten.
2. Blank-form check and form matching.
3. Test on the iQOO Neo 10 (`adb reverse` makes localhost count as secure).

**Gate:** 5 blindfolded attempts, at least 4 captured in under 45 s; all 5 blank pages accepted; 5 handwritten pages all refused.

### Phase 3: backend, run locally (gate: Sat 5 PM)
1. Handler, job polling, JSON checks, recorded-result adapters.
2. Switch on real Textract, Nova, Ergo and Polly, still from localhost.
3. Trap test set: about 12 short clauses, half of them harmless. Compare Ergo with Nova and publish the score in the README.

**Gate:** a phone photo of the sample form compiles into a valid blueprint with every box in the right place.

### Phase 4: AWS, led by the AWS teammate (gate: Sat 10 PM)
1. `sam deploy`, Amplify hosting, then rerun the Phase 1 and 2 tests on the live link.
2. Make it installable: web manifest, icons, full-screen display. Reuse the service worker from Phase 1.
3. Cost guards: API throttling, a daily compile limit, 1-day deletion of uploaded images.

**Gate:** the live link works on a phone that has never opened it, installs to the home screen, and opens from its icon in airplane mode. A second user gets the cached form.

### Phase 5: polish and submit (Sunday)
| Time | Work |
|---|---|
| 9 AM–12 PM | Someone outside the team tries it with no help. Fix what confuses them. Pen guidance only if already working. |
| **12 PM** | **Feature freeze** |
| 12–5 PM | Record and edit the video |
| 5–7 PM | README, architecture diagram, writeup with AI tools listed |
| **8 PM** | **Submit.** Check the repo and YouTube links in a signed-out browser. |

---

## 6. If something goes wrong

| Risk | What we do |
|---|---|
| Bedrock still blocked Sat 12 PM | Run the questions and trap audit through a small open model on the laptop with **Strands Agents** (AWS open source). Textract, Polly and Lambda stay on AWS. Say so in the writeup. |
| Ergo slow or blocked | Use Nova 2 Lite for the audit too; it is one config value. |
| Whisper too slow or inaccurate on the phone | Smaller model → laptop for the interview → keyboard entry |
| Textract misplaces a box | Enlarge the boxes on our sample form. Don't hand-edit the result and present it as automatic. |
| Capture unreliable by Sat 1 PM | Tap-to-capture with beep guidance; drop auto-capture. |

---

## 7. Budget

| Item | Estimate |
|---|---|
| Textract, ~100 pages | ~$7 |
| Nova + Ergo, ~100 compiles | ~$2 |
| Polly, Lambda, DynamoDB, S3, Amplify | ~$2 |
| **Total** | **~$11 of $200** |

Estimates only; check the Billing page on Saturday night. No other paid API is used.

---

## 8. Video (target 2:45, limit 3:00)

| Time | Shot | Criterion |
|---|---|---|
| 0:00–0:20 | Foggy morning, Dadi, the stopped pension, the form she can't read | Idea |
| 0:20–0:50 | Blindfolded capture with the beeps audible | Design |
| 0:50–1:15 | Blank form goes to AWS: live console, Textract boxes, Nova questions | AWS |
| 1:15–1:25 | **Airplane mode on.** Counter shows 0 requests. | Execution |
| 1:25–1:55 | Voice answers, number read back | Execution |
| 1:55–2:15 | **"Stop. This is an optional ₹1,499 insurance."** "Skip." The box stays empty. | Idea |
| 2:15–2:30 | Filled PDF appears offline (plus pen guidance if shipped) | Execution |
| 2:30–2:45 | Second user, instant load. Architecture. Tagline. | AWS |

Add captions. Use fake personal data only.

---

## 9. Repo rules

- Commit after each working step. Judges check that history matches the event dates.
- No AI trailers on commits (per `CLAUDE.md`), but the rules say to **list AI coding tools in the writeup**.
- Never commit AWS keys. Credit and license every third-party asset.
