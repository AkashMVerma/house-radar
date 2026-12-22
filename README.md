# House Radar

A daily search for houses and apartments between Leuven and Diest, published as one page on GitHub Pages.
Every morning it reads Immoweb, Zimmo, Immoscoop, Realo, Century 21, ERA and Heylen, keeps what matches the
criteria, merges the same house found on several sites, and ranks everything by how close it is to the
houses you liked.

## What it looks for

Set in `scraper/config.mjs`:

- Area: within ~31 km of Leuven (up to Diest), between due north and due east, plus anything within 6 km of
  Leuven. Sint-Truiden, Tienen, Landen and Linter postcodes are excluded.
- Price ≤ €480,000, 2+ bedrooms, EPC A–C, built 2024 or earlier (no new builds, no projects).
- Houses need a garden. Apartments are included without one.
- Nearest served train station ≤ 10 km in a straight line.

## How the page works

- **Best matches** ranks listings by similarity to everything marked Liked (price, plot, living area,
  bedrooms, build year, EPC, house type and location), and pushes down anything that resembles what you
  marked Not interested.
- Likes are stored in the private repo `house-radar-marks` (`marks.json`), so you both see the same marks.
  Each phone needs a fine-grained GitHub token with *Contents: read and write* on that one repo, entered
  once under Settings. The token stays in that browser.
- **New** shows listings first seen in the last 3 days. Price changes are flagged.

## Where it runs

Two daily runs share the work, because Zimmo and Realo refuse requests from GitHub's servers:

- **GitHub** (`.github/workflows/daily.yml`, around 05:47 Brussels time, with a backup run at 07:17) reads Immoweb, Immoscoop, Century 21, ERA and
  Heylen, commits `site/data/listings.json`, and deploys `site/` to Pages.
- **The Mac** (`mac/run-daily.sh`, 07:15) reads Zimmo and Realo and pushes; the push redeploys the page.

Each run keeps the other run's listings, so a missed Mac run only means Zimmo/Realo listings aren't re-checked
that day (the card then says when it was last checked). The page footer shows per site whether the last
fetch worked; `site/data/runlog.txt` has the details.

Set up the Mac once (needs Node 20+: `brew install node` if `node -v` fails):

```sh
git clone https://github.com/AkashMVerma/house-radar.git ~/house-radar
cd ~/house-radar && npm ci
bash mac/run-daily.sh && tail -20 logs/*.log   # first run, ~5-10 min
bash mac/install.sh                            # then daily at 07:15 via launchd
```

To have the Mac read every site instead: `HOUSE_RADAR_SOURCES="" bash mac/run-daily.sh`, and turn the GitHub
search off with the repository variable `SCRAPE_ON_GITHUB` = `false` (Settings › Secrets and variables ›
Actions › Variables).

## Run it by hand

```sh
npm ci
node scraper/run.mjs              # all sources
node scraper/run.mjs zimmo era    # just these
npm run serve                     # preview the page locally
```

`data/cache.json` keeps the details already read from each listing for 10 days, so a daily run only opens
pages for new listings.
