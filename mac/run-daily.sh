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
# Zimmo and Realo block GitHub's servers; GitHub fetches the other sites at 06:23.
node scraper/run.mjs ${HOUSE_RADAR_SOURCES:-zimmo realo}
git add site/data/listings.json site/data/runlog.txt data/cache.json
if git diff --cached --quiet; then
  echo "No changes."
else
  git commit -q -m "Listings $(date +%Y-%m-%d) (Mac)"
  # If GitHub's own run pushed meanwhile, keep this Mac's (fuller) data.
  git pull --rebase -X theirs -q || { git rebase --abort; exit 1; }
  git push -q
fi
