#!/usr/bin/env bash
# Puts the built app (web/dist) on Amplify Hosting. Used because a new account
# may not create CloudFront distributions (infra/site.yaml). Run from Git Bash:
#   npm run build (in web/), then
#   AWS_PROFILE=<profile> bash infra/deploy-site.sh [backend API URL]
# The API URL makes /api/* on the same address go to the backend.
set -euo pipefail
export AWS_REGION="${AWS_REGION:-ap-south-1}" AWS_PAGER=""
here="$(cd "$(dirname "$0")" && pwd)"
api="${1:-}"
# Text answers from the AWS CLI end in a carriage return on Windows.
ask() { aws "$@" --output text | tr -d '\r'; }

app=$(ask amplify list-apps --query "apps[?name=='sightform'].appId | [0]")
if [ "$app" = "None" ]; then
  app=$(ask amplify create-app --name sightform --query app.appId)
  aws amplify create-branch --app-id "$app" --branch-name main >/dev/null
fi

# The same headers web/scripts/serve.ts sends (a test keeps them equal).
headers="customHeaders:
  - pattern: '**/*'
    headers:
      - key: Cross-Origin-Opener-Policy
        value: same-origin
      - key: Cross-Origin-Embedder-Policy
        value: require-corp
      - key: Content-Security-Policy
        value: \"default-src 'self'; script-src 'self' 'wasm-unsafe-eval' blob:; worker-src 'self' blob:; connect-src 'self' blob: data:; img-src 'self' blob: data:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; form-action 'none'\"
      - key: Referrer-Policy
        value: no-referrer
      - key: Cache-Control
        value: no-cache
"
if [ -n "$api" ]; then
  rules="[{\"source\":\"/api/<*>\",\"target\":\"${api%/}/api/<*>\",\"status\":\"200\"}]"
else
  rules="[]"
fi
aws amplify update-app --app-id "$app" --custom-headers "$headers" --custom-rules "$rules" >/dev/null

# Zip with forward slashes, which Windows' own zipper does not write.
mkdir -p "$here/.build"
python - "$here/../web/dist" "$here/.build/site.zip" <<'PY'
import os, sys, zipfile
root, out = sys.argv[1], sys.argv[2]
with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED, compresslevel=1) as z:
    for folder, _, files in os.walk(root):
        for name in files:
            path = os.path.join(folder, name)
            z.write(path, os.path.relpath(path, root).replace(os.sep, '/'))
PY

# A deployment that was interrupted blocks the next one.
for old in $(ask amplify list-jobs --app-id "$app" --branch-name main --query "jobSummaries[?status=='PENDING'].jobId"); do
  aws amplify stop-job --app-id "$app" --branch-name main --job-id "$old" >/dev/null
done
read -r job url < <(ask amplify create-deployment --app-id "$app" --branch-name main --query '[jobId,zipUploadUrl]')
curl --silent --show-error --fail -T "$here/.build/site.zip" "$url"
aws amplify start-deployment --app-id "$app" --branch-name main --job-id "$job" >/dev/null
while :; do
  status=$(ask amplify get-job --app-id "$app" --branch-name main --job-id "$job" --query job.summary.status)
  case "$status" in
    SUCCEED) break ;;
    FAILED | CANCELLED) echo "deployment $status" >&2; exit 1 ;;
  esac
  sleep 5
done
echo "https://main.$app.amplifyapp.com"
