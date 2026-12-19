# Deploying SIGHTFORM to AWS

Region **ap-south-1**. Use a CLI profile with administrator access (`export AWS_PROFILE=<name>`); never put keys in the repo. Run these in Git Bash on Windows.

The website, the backend and the form reader are separate stacks.

## 1. The website

```bash
cd web && npm ci && npm run assets && npm run build && cd ..
bash infra/deploy-site.sh            # Amplify Hosting; prints the address
```

An account allowed to use CloudFront can deploy [infra/site.yaml](infra/site.yaml) instead.

## 2. The backend

```bash
cd functions && npm ci && npm run bundle && cd ../infra
sam deploy --stack-name sightform --resolve-s3 --capabilities CAPABILITY_IAM
cd .. && bash infra/deploy-site.sh <ApiUrl output>   # connects /api to the backend
```

## 3. The form reader

For an account that may not use Textract and Bedrock. `TableName`, `BucketName`, `QueueUrl` and `QueueArn` are outputs of the backend stack.

```bash
tar -czf infra/.build/worker.tar.gz -C infra/.build/server .
aws s3 cp infra/.build/worker.tar.gz s3://<BucketName>/code/worker.tar.gz
aws cloudformation deploy --template-file infra/worker.yaml --stack-name sightform-worker --capabilities CAPABILITY_IAM \
  --parameter-overrides TableName=<...> BucketName=<...> QueueUrl=<...> QueueArn=<...>
```

The server takes about five minutes to install and download the model. It has no open ports; to look at it use Systems Manager (`aws ssm start-session --target <InstanceId>`), then `journalctl -u sightform`.

**It costs about $0.10 an hour** (`m7i-flex.large`) and switches itself off after 30 hours (`Hours`). Start it again from the EC2 console, or stop it sooner when you have finished.

After changing its code: bundle, tar and upload as above, then `systemctl restart sightform` on the server.

## Check it

```bash
cd functions
npx tsx scripts/try-live.ts <site address>      # sends the sample page and prints what comes back
cd ../web && LIVE_URL=<site address> npx playwright test live.spec.ts
```

## A newly read page waits for review

The server cannot tell handwriting from print, so no other phone gets a new page until you have looked at it:

```bash
cd functions
TABLE=<TableName> BUCKET=<BucketName> npm run review               # saves the waiting pages to look at
TABLE=<TableName> BUCKET=<BucketName> npm run review -- <layoutId> # shares one
TABLE=<TableName> BUCKET=<BucketName> npm run review -- --remove <layoutId> # deletes one with writing on it
```

## With Textract and Bedrock instead

Deploy the backend with `--parameter-overrides Engine=bedrock` and skip section 3. This path has never run against an account.

## Cost guards

API throttling (10 requests a second), a daily limit on new forms, uploads deleted as soon as they are read and after one day regardless, a 5 MB image limit, and the server's own switch-off.

## After judging

```bash
aws cloudformation delete-stack --stack-name sightform-worker
aws s3 rm s3://<BucketName> --recursive
aws cloudformation delete-stack --stack-name sightform
aws amplify delete-app --app-id <the id in the site address>
```
