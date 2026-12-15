#!/bin/bash

set -Eeuo pipefail

cd "$(git rev-parse --show-toplevel)"

if [[ $# -eq 0 ]]; then
    echo 'Usage: ./gitpush.sh "Your commit message"'
    exit 1
fi

branch=$(git branch --show-current)

if [[ -z "$branch" ]]; then
    echo "ERROR: No active Git branch."
    exit 1
fi

echo "=== CURRENT BRANCH ==="
echo "$branch"

echo "=== LOCAL CHANGES ==="
git status --short

git add -A

echo "=== FILES TO BE COMMITTED ==="
git diff --cached --name-status
git diff --cached --stat

echo
read -rp "Commit and push to '$branch'? (y/N): " confirm

case "$confirm" in
    y|Y|yes|YES) ;;
    *)
        echo "Push canceled. Changes remain staged."
        exit 0
        ;;
esac

if ! git diff --cached --quiet; then
    git commit -m "$*"
else
    echo "No new changes to commit."
fi

git push origin "$branch"

echo "Push completed successfully."
