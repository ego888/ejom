#!/usr/bin/env bash
set -Eeuo pipefail

cd "$(dirname "$0")/.."
root=$(git rev-parse --show-toplevel)
cd "$root"
state=$(git rev-parse --absolute-git-dir)/ejom-deploy
mkdir -p "$state"
exec 9>"$state/lock"
flock -n 9 || { echo "Another deployment is running."; exit 1; }

require_clean_main() {
    if [[ $(git branch --show-current) != main || -n $(git status --porcelain) ]]; then
        echo "Deployment requires a clean main branch."
        git status -sb
        exit 1
    fi
}

require_clean_main
git fetch origin main
target=$(git rev-parse origin/main)
current=$(git rev-parse HEAD)
git merge-base --is-ancestor "$current" "$target" || {
    echo "Server history has diverged from origin/main."
    exit 1
}
for file in Server/index.js Server/utils/db.js Frontend/src/config.js Frontend/vite.config.js; do
    [[ -f "$file" ]] || { echo "Missing server configuration: $file"; exit 1; }
done
pm2 describe ejom-backend >/dev/null
previous=$current
if [[ -s "$state/live" ]]; then
    previous=$(<"$state/live")
fi
git log --oneline "$previous..$target"
echo "Deploying $target"

# Keep the current Nginx files available while Vite builds.
stage=$(mktemp -d "$root/.deploy-build.XXXXXXXX")
cleanup() {
    # Only remove the temporary checkout created by this invocation.
    node -e 'require("fs").rmSync(process.argv[1], {recursive:true, force:true})' "$stage/Frontend"
    rmdir "$stage" 2>/dev/null || echo "Previous frontend retained at $stage/previous"
}
trap cleanup EXIT
git archive "$target" Frontend | tar -x -C "$stage"
cp Frontend/src/config.js "$stage/Frontend/src/"
cp Frontend/vite.config.js "$stage/Frontend/"
for file in Frontend/.env Frontend/.env.local Frontend/.env.production Frontend/.env.production.local; do
    if [[ -f "$file" ]]; then cp "$file" "$stage/Frontend/"; fi
done
(
    cd "$stage/Frontend"
    npm ci --include=dev
    npm run build
    test -s dist/index.html
)

restart=false
if [[ ! -f "$state/live" || ! -d Server/node_modules ]] ||
    ! git diff --quiet "$previous" "$target" -- Server; then
    restart=true
fi
require_clean_main
[[ $(git rev-parse HEAD) == "$current" ]] || exit 1
echo "$previous" > "$state/previous"
git merge --ff-only "$target"
if [[ "$restart" == true ]]; then
    node --check Server/index.js
    node --check Server/Routes/DTRRoute.js
    if [[ ! -f "$state/live" || ! -d Server/node_modules ]] ||
        ! git diff --quiet "$previous" "$target" -- Server/package.json Server/package-lock.json; then
        (cd Server && npm ci --omit=dev)
    fi
    pm2 restart ejom-backend
fi

healthy=false
for attempt in {1..15}; do
    if curl -fsS --max-time 2 http://127.0.0.1:3000/test |
        node -e 'const reply = JSON.parse(require("fs").readFileSync(0, "utf8") || "{}"); process.exit(reply.message === "Server is running" ? 0 : 1)'; then
        healthy=true
        break
    fi
    sleep 1
done
if [[ "$healthy" != true ]]; then
    echo "API check failed. Check pm2 logs ejom-backend --lines 30 --nostream. Previous commit: $previous"
    exit 1
fi

if [[ -d Frontend/dist ]]; then
    mv Frontend/dist "$stage/previous"
fi
if ! mv "$stage/Frontend/dist" Frontend/dist; then
    if [[ -d "$stage/previous" ]]; then mv "$stage/previous" Frontend/dist; fi
    exit 1
fi
echo "$target" > "$state/live"
echo "Deployed $target"
