# Submission writeup (draft)

Finish the bracketed parts after the AWS deployment. Remove this line and the brackets before submitting.

---

## SIGHTFORM: AWS reads the form. Only your device reads you.

### The problem

Every November, pensioners in India must prove they are alive. Dadi, 74, has low vision. She missed the 30 November deadline, her pension stopped, and what stands between her and it is a paper form she cannot read. She could ask a neighbour, and hand over her Aadhaar number, her bank details and her signature. Or she could tick a box she cannot see and pay ₹1,499 for insurance she did not want.

### What we built

A web app for the phone she already has:

1. **Beeps guide the camera** onto the page. The picture is taken by itself.
2. **AWS reads the empty form, once** per layout: where each blank is, what to ask, and which tick boxes are traps.
3. **The phone asks her**, aloud. She answers aloud. Names are read back letter by letter.
4. **Cedar rules decide** what may be written. A paid add-on cannot be ticked without a warning and two separate yeses.
5. **A filled PDF** is made on the phone, to print or share.
6. **The phone guides her hand to the signature box.** She reaches over the printed page with a finger or an ordinary pen and hears how far to move. She signs; the app never does.

Once the form is loaded, it works with the network off.

### Where AWS fits

- **Amplify Hosting** serves the app and, on the same address, the API.
- **API Gateway, Lambda, SQS, DynamoDB and S3** take in a new blank page and keep one blueprint per layout, so the next person with that form uploads nothing.
- **EC2** runs the form reader, with no open ports.
- **Rekognition** reads the words on the page. The blanks and tick boxes come from our own line finder, the same one the phone uses.
- **Strands Agents**, AWS's open-source agent toolkit, asks an open model (Qwen 3.5 2B on the same server) for plain questions and an audit of the tick boxes. On our 12-clause test it got 12 of 12.
- **Polly** (Kajal) speaks the form's questions and warnings.
- **Cedar**, AWS's open-source policy language, runs in the browser and gates every fill and tick.

We built this for Textract and Bedrock first. Our new AWS account was refused both, and CloudFront, while it awaited verification, so we rebuilt those parts around what it could use. The Textract and Bedrock code is in the repository and has never run.

### The design choice we care about

The cloud is good at reading forms and has no business hearing her answers. So the split is by what the data is about: everything about the **form** may go to AWS, everything about the **person** stays on the phone. Speech recognition runs on the device, the network is blocked during the interview, and the API has no field that could carry an answer.

### What it does not do yet

English only. The answers go into a PDF, so it has to be printed. A new form with black handwriting outside its boxes and lines cannot be told from a blank one, by the phone or by Rekognition, so a newly read page is not given to anyone else until a person has looked at it. Reading a new form takes three to four minutes on our small server. The sample bank and form are fictional.

### Live link and code

- App: https://main.dvi11hj1p9fcm.amplifyapp.com
- Code: https://github.com/NaveenGP2005/SightForm
- Video: [YouTube URL]

### AI coding tools used

Claude Code. [Add any tool a teammate used.]
