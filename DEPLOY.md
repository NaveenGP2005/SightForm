# Deploying SIGHTFORM to AWS

For the teammate who owns the AWS account. Region: **ap-south-1**. Expected cost for the hackathon is a few dollars (see [PLAN.md](PLAN.md) §7).

Nothing here has been run against a real account yet. The code and template are written and checked locally; expect to fix small things on the first run, and tell the team what they were.

## Start here

Read [README.md](README.md) for what the app does, then [PLAN.md](PLAN.md). Where this file differs from `PLAN.md` or `CLAUDE.md` about AWS, **this file is current**: deployment is SAM (not CDK), and hosting is CloudFront with S3 (not Amplify), so the app and `/api` share one address.

| Your task | By (IST) |
|---|---|
| Section 0: budget alert, sign-in, access checks | As soon as you can |
| Section 1: real services from a laptop; every box in the right place | Sat 19 Dec, 5 PM |
| Sections 2 and 3: live link, checked on a phone | Sat 19 Dec, 10 PM |
| Feature freeze | Sun 20 Dec, 12 PM |

Hand back to the team:

- The live URL.
- The table from `npm run score`, for the README and [docs/WRITEUP.md](docs/WRITEUP.md).
- A screen recording for the video: the blank form going to AWS, Textract's boxes and Nova's questions ([PLAN.md](PLAN.md) §8).
- Anything you had to change, as commits.

Two things to know:

- If Bedrock is still blocked at **Sat 12 PM**, tell the team at once. `PLAN.md` §6 names a fallback (Strands Agents with a small model on a laptop), and **it has not been built**.
- The repo is public. Commit under your own name, without AI trailers, and never commit keys.

## 0. Before anything (do this first: it can take days to fix)

- Set an AWS Budget alert at $20.
- Deploy from your own machine with your own admin sign-in, saved as the CLI profile `sightform` (region `ap-south-1`). Deploying creates IAM roles, so limited keys are not enough.
- If the build laptop should also call AWS (step 1), make it a separate IAM user that may only use Bedrock, Textract and Polly, and give it the same profile name there. Share those keys privately and delete the user after judging. Never put any keys in the repo or a chat.
- Install [AWS SAM CLI](https://docs.aws.amazon.com/serverless-application-model/latest/developerguide/install-sam-cli.html) and Node 22.
- Check access, one call each:

```bash
aws bedrock-runtime converse --profile sightform --region ap-south-1 --model-id global.amazon.nova-2-lite-v1:0 --messages "[{\"role\":\"user\",\"content\":[{\"text\":\"Say ok\"}]}]"
aws bedrock-runtime converse --profile sightform --region ap-south-1 --model-id global.amazon.ergo-1.0 --messages "[{\"role\":\"user\",\"content\":[{\"text\":\"Say ok\"}]}]"
aws polly synthesize-speech --profile sightform --region ap-south-1 --engine neural --voice-id Kajal --output-format mp3 --text "Hello" hello.mp3
```

If Bedrock refuses (quota 0 is common on new accounts), open a support case and ask on the WeMakeDevs Discord the same day.

## 1. Try the live services from a laptop

No deployment needed. This is the quickest way to find access problems.

```bash
cd functions && npm ci && npm run live      # terminal 1
cd web && npm ci && npm run assets && npm start   # terminal 2
```

Open `http://localhost:4173`, scan the printed sample form, and answer yes when asked to send it. The backend terminal shows the tokens used. Then check the trap audit, and paste the table it prints into the README:

```bash
cd functions && npm run score
```

If Textract puts a box in the wrong place, save its response: it should replace `functions/recorded/sample/textract.json`.

## 2. Deploy

```bash
cd web && npm ci && npm run assets && npm run build
cd ../functions && npm ci && npm run bundle
cd ../infra
sam deploy --profile sightform --region ap-south-1 --stack-name sightform --resolve-s3 --capabilities CAPABILITY_IAM
```

The outputs give `Url`, `SiteBucketName` and `DistributionId`. Upload the app (from `infra/`, in a bash shell; on Windows use Git Bash):

```bash
BUCKET=<SiteBucketName>
aws s3 sync ../web/dist s3://$BUCKET --delete --cache-control no-cache --profile sightform
# Three file types need their content type set by hand.
for pair in "wasm application/wasm" "mjs text/javascript" "webmanifest application/manifest+json"; do
  set -- $pair
  aws s3 cp ../web/dist s3://$BUCKET --recursive --exclude "*" --include "*.$1" --content-type $2 --cache-control no-cache --profile sightform
done
aws cloudfront create-invalidation --distribution-id <DistributionId> --paths "/*" --profile sightform
```

## 3. Check the live link

On the Android phone, with no USB cable:

1. Open the `Url`. Choose "Try the sample form with voice", and fill it with airplane mode on. The counter must stay at 0.
2. Reload, scan the printed form, say yes to sending it. The Network tab (or CloudWatch) should show one upload of the blank page.
3. On a second phone or a private window, scan the same form: it must appear without any upload.
4. "Add to Home screen", then open it from the icon in airplane mode.

## Settings

| Parameter | Default | Change it when |
|---|---|---|
| `AuditModel` | `global.amazon.ergo-1.0` | Ergo is slow or blocked: set it to the Nova id |
| `DailyCompiles` | 50 | You need more new forms per day |

Pass with `--parameter-overrides AuditModel=global.amazon.nova-2-lite-v1:0`.

## Cost guards in place

API throttling (10 requests a second), a daily limit on new forms, uploads deleted as soon as they are read and after one day regardless, and a 5 MB image limit.

## After judging

Empty both buckets (`aws s3 rm s3://<name> --recursive`), then `sam delete --stack-name sightform --profile sightform`.
