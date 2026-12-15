#!/bin/bash

set -Eeuo pipefail

cd "$(git rev-parse --show-toplevel)"

branch=$(git branch --show-current)

if [[ -z "$branch" ]]; then
    echo "ERROR: No active Git branch."
    exit 1
fi

if [[ -n "$(git status --porcelain)" ]]; then
    echo "ERROR: Local changes detected."
    git status --short
    exit 1
fi

echo "=== CURRENT BRANCH: $branch ==="

read -rp "Pull latest changes for '$branch'? (y/N): " confirm

case "$confirm" in
    y|Y|yes|YES) ;;
    *)
        echo "Pull canceled."
        exit 0
        ;;
esac

git pull --ff-only origin "$branch"

echo "Update completed successfully."
