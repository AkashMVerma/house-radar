#!/bin/bash
# Fetch listings from this Mac and push them; GitHub then redeploys the page.
set -euo pipefail
cd "$(dirname "$0")/.."
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
mkdir -p logs
exec >>"logs/$(date +%Y-%m).log" 2>&1
echo "=== $(date) ==="
git pull --rebase --autostash -q
[ -d node_modules ] || npm ci --silent
node scraper/run.mjs
git add site/data/listings.json data/cache.json
if git diff --cached --quiet; then
  echo "No changes."
else
  git commit -q -m "Listings $(date +%Y-%m-%d) (Mac)"
  git push -q
fi
