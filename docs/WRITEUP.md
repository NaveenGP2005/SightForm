# Submission answers

## Project title

SightForm: AWS reads the form. Only your device reads you.

## Links

- Repository: https://github.com/NaveenGP2005/SightForm
- Deployed: https://main.dvi11hj1p9fcm.amplifyapp.com

## What does your project do?

THE PROBLEM
Every November, pensioners in India must submit a life certificate to keep their pension coming. Picture Dadi, 74, with low vision. She missed the 30 November deadline, so her pension may stop, and on a cold December morning the way back is a paper form she cannot read. She can hand a stranger her Aadhaar number and bank details, or sign blind and risk ticking a box that buys ₹1,499 of insurance she never wanted. (Dadi, the bank and the form are fictional.)

WHAT SIGHTFORM DOES
A web app for the phone she already has:
1. Beeps guide the phone over the paper, and it takes the picture by itself.
2. It asks each question aloud. She answers aloud, hears it read back, and says yes or no. A name heard wrong can be spelled: "N for Nagpur".
3. It warns her before a box that costs money or gives something away, and needs a second yes to tick it.
4. It makes a filled PDF on the phone.
5. After printing, it guides her finger or pen to the signature box. She signs; the app never does.
She can also say "go back", "explain", "read my answers" or "slower" while filling.

ONLY YOUR DEVICE READS YOU
Her answers never leave the phone. Speech is recognised on the device, answers are encrypted in the browser, and the app seals itself off from the network before the first question, with a "requests since sealed" counter on screen. AWS sees only the empty page, once, after a spoken yes. A newly read form is shared with other phones only after a person has checked the page, and they then upload nothing. Once a form is loaded, it works with no internet.

TRY IT IN ONE MINUTE
Open the deployed link in Chrome and tap "Try it by typing" (no microphone needed) or "Try the sample form with voice" (downloads about 100 MB the first time). At the insurance box, answer yes and see what happens.

HONEST LIMITS
English only for now. Speech recognition often mishears Indian names, hence the spelling option. Reading a brand-new form takes about three minutes on our small server, which we switch off after the event; the sample form works without it. Phone photos of new forms can still misread small print such as the rupee sign. A bank may still need to certify the certificate.

Built with AI coding help: Claude Code.

## How did you use AWS in your project?

AWS reads the empty form. The phone handles everything about the person.

AWS OPEN SOURCE
- Cedar (running in the browser): deny-by-default rules gate every write. The app itself can never fill or tick anything; only the person can, after confirming. Cedar also forbids unreadable lines (confidence under 85), the signature box, any tick when the safety check failed, and a trap box whose warning has not been read.
- Strands Agents (TypeScript): calls an open model (Qwen 3.5 2B on Ollama, on our EC2 server) to write plain spoken questions and to audit tick boxes for paid add-ons, waivers and data sharing. Answers are validated; a bad one is retried once, and if the audit fails no box can be ticked.
- AWS SAM CLI and the AWS SDK for JavaScript: build, deploy and connect the backend.

AWS SERVICES (Mumbai, ap-south-1)
- Amplify Hosting: serves the app with the security headers on-device speech needs, and proxies /api to our API on the same address.
- API Gateway and Lambda: the API. It accepts only a layout fingerprint and a picture of an empty page, with throttling and a daily limit on new forms.
- SQS: queues new pages for the reader.
- EC2: runs the form reader, with no inbound ports and a least-privilege IAM role.
- Rekognition DetectText: reads the words; our own line finder locates the blanks and tick boxes.
- Polly (neural voice Kajal): records the questions and warnings for each new form.
- DynamoDB and S3: one blueprint per form layout; uploaded pages are deleted once read.
- Systems Manager and CloudFormation: run and update the server without SSH.

What the print settles is not left to the model: asterisks decide what is required, a declaration is read in its printed words, and a box that mentions a premium or a debit is flagged even if the model misses it.

MEASURED
A new form is read in about three minutes, and a second phone gets it without uploading. The model caught all traps on our 12-clause test (a small set we wrote ourselves). The project has 283 automated tests plus checks against the live site.

TEXTRACT AND BEDROCK
We built for Textract, Nova and Ergo first. Our new AWS account was refused Textract, Bedrock and CloudFront while awaiting verification, so we rebuilt those parts on Rekognition, EC2, Strands Agents and Amplify. The original code is still in the repository and has never run.

## Contributions: NaveenGP2005

- Built the core app: camera guidance with beeps, straightening and blank-form check, on-device speech recognition, the voice interview, encrypted storage, the network seal, Cedar rules, PDF filling and signature guidance.
- Built and deployed the AWS backend: Amplify, API Gateway, Lambda, SQS, DynamoDB, S3, and the EC2 form reader using Rekognition, Strands Agents and Polly.
- Rebuilt the form-reading pipeline when Textract and Bedrock were unavailable.
- Wrote the tests and documentation.

## Contributions: Prathamesh Sutar

- Redesigned the interface for readability, with clearer progress and large buttons.
- Added spoken commands (go back, explain, how many left, read my answers, slower, faster) and the "Talk to me" helper for changing answers after filling.
- Improved listening in noisy rooms and with faint microphones, and gave people longer to answer.
- Made erase and start-again need two taps, improved screen-reader behaviour, fixed the daily-limit guard, and added tests.

## Feedback: what we did not like

- New-account blocks were the biggest problem. Bedrock answered "Operation not allowed" with quotas at 0, Textract returned SubscriptionRequiredException, and CloudFront said the account must be verified. Nothing told us what verification needed or how long it would take. A status page in the console, or a small starter quota, would have saved us a redesign.
- The free plan also refused larger EC2 instance types, so we run a small model on m7i-flex.large and reading a form takes minutes.
- Rekognition DetectText reads at most 100 words per image, so we split each page into strips. It does not handle the rupee sign well: it read ₹1,499 as $1,499, and on a phone photo as 21,499. For Indian documents, that matters.
- Polly has no Kannada voice, which we wanted for our next language.
- Amplify manual deployments: one left pending blocked the next until we stopped it.
- Strands Agents (TypeScript) needed extra packages installed before it would bundle, for features we did not use.

## Feedback: what we liked

- Rekognition worked immediately on a brand-new account and gave clean line positions we could build on.
- SQS long polling let our EC2 server collect work with no open ports, running the same job code we wrote for Lambda.
- Systems Manager Run Command let us update and debug the server without SSH keys.
- Amplify Hosting let us set the cross-origin headers that on-device speech needs, and put the API on the same address with one rewrite rule.
- Polly's Kajal neural voice is clear in Indian English.
- SAM deployed the whole backend from one template.
- Cedar was a highlight: short readable rules, deny by default, runs in the browser, and each rule can be unit tested.
- Strands Agents let us point at our own model server and change models without touching the rest of the code.
