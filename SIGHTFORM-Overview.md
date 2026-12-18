# SIGHTFORM — What we're building (plain-language overview)

> **AWS reads the form. Only your device reads you.**

---

## The problem in one paragraph

In India, opening a bank account, giving hospital consent or applying for a disability card still means filling a **paper form**. A blind person can't read it. An elderly person may miss the fine print. Someone with limited hand movement can't easily write on it. They end up relying on a clerk or a relative who says "just tick here and sign". Sometimes that tick is a ₹1,499 insurance add-on they never asked for. And the "AI form-filler" apps that exist upload your Aadhaar and bank details to the cloud.

---

## What SIGHTFORM does

All it needs is a laptop webcam or a phone camera pointed at the paper.

1. **Helps you take a good photo without seeing.** The app plays beeps in your left or right ear and says "move left… tilt… hold steady… captured". You get a straight, sharp picture of the page on your own.

2. **Understands the blank form.** Only the **empty** form is sent to AWS. AWS works out where each box is, what it asks for, and turns each label into a simple question in Hindi or English.

3. **Warns you about traps.** An AI checks every checkbox and declaration before you start. If something is optional and costs money, or makes you give up rights, it says so out loud: *"STOP: this is an optional ₹1,499 insurance. You don't need it. Say SKIP."*

4. **Asks you questions, and you answer by voice.** "What is your date of birth?" You speak, it repeats the answer back to confirm. Your answers are understood **on your own device**. Your name, Aadhaar and bank details never go to the internet.

5. **Refuses to guess.** If the form's text is too blurry to be sure, the app says it can't fill that box and asks you to check with the clerk. It never ticks optional boxes for you.

6. **Fills the form for you.** It prints your answers into the right boxes of a PDF, right on your device, even on old scanned forms with no fillable fields.

7. **Guides your pen to the signature box** *(if time allows).* Put coloured tape on your pen. The beeps guide your hand: "3 cm right… 1 cm down… stop, safe to sign".

8. **Reads what's under your finger** *(if time allows).* Slide your finger across the paper and it reads that line aloud.

9. **Hands-free mode** *(stretch).* Nod for yes, shake for no, for people who can't easily speak or type.

---

## Why it's private

| Goes to the cloud | Stays on your device |
|---|---|
| A photo of the **blank** form | Your name, DOB, Aadhaar, PAN, phone, address |
| The form's printed text | Your bank details and medical info |
| Pre-recorded question audio | Your voice answers |
| — | The filled PDF |

If the photo already has handwriting on it, the app **refuses to upload it**.

Once the form is understood, you can **turn Wi-Fi off** and still finish filling it.

---

## Why it's cheap

The first person to use a form (e.g. SBI account opening) makes the cloud process it once. After that, everyone else using the same form gets it back in under a tenth of a second at almost no cost. The whole demo runs on about $12 of AWS credits.

---

## How it's built (simple view)

```
 Your phone / laptop                          AWS (Mumbai)
 ───────────────────                          ────────────
 Camera + beeps (framing)
 Straighten photo
 "Is it blank?" check  ── blank photo ──►  Textract: find boxes & text
                                           Nova: write simple questions
                                           Ergo: spot traps
                                           Polly: record questions
                       ◄── form map ──────  Save for next user
 Voice Q&A (on device)
 Safety rules check (Cedar)
 Encrypted local storage
 Print answers onto PDF
 Pen / finger guidance
```

**Cedar** is a rule language from AWS. We use it to write rules like "never tick an optional box unless the user said yes out loud" and "never fill a box if the text is unclear". The app checks those rules before every fill.

---

## Honest limits

- Works best on **one well-known form** for the demo. Not every form in India on day one.
- AWS's form reader handles **English labels** best. Most Indian forms print English alongside Hindi/Kannada, so we read the English and translate the questions.
- **Kannada** voice uses the phone's built-in voice; Hindi and Indian English come first.
- The trap warning **points things out**. It isn't legal advice. You decide.
- We help you sign **by yourself**. We don't claim anything about the signature's legal status.

---

## What we build first vs later

**Must have:** photo guidance → blank check → form understanding → trap warnings → voice Q&A → safety rules → filled PDF.

**Should have:** pen guidance to signature box, finger reading.

**Nice to have:** nod/blink control, Kannada, extra AWS workflow visuals.

---

## Team roles

| Person | Owns |
|---|---|
| CV + Audio | Camera, beeps, straightening, finger & pen tracking |
| Cloud | AWS pipeline, caching, safety rules |
| Voice + Vault | On-device speech, encrypted storage, PDF filling |
| Demo + Pitch | Trap-detection prompt, sample form, video, slides |

---

## The demo (≈3 minutes)

1. A teammate wears a blindfold and captures the form using only the beeps.
2. We show the network tab: only the blank form went out.
3. We **turn Wi-Fi off**.
4. They fill in Aadhaar and bank details by voice. Nothing leaves the laptop.
5. The app warns about the ₹1,499 insurance. They say "SKIP", and it stays unticked.
6. The beeps guide their pen into the signature box.
7. The filled PDF appears, made offline.
8. A second user loads the same form and it's ready instantly from the cache.
