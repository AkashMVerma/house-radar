# House Radar

A daily search for houses and apartments between Leuven and Mol, published as one page on GitHub Pages.
Every morning it reads Immoweb, Zimmo, Immoscoop, Realo, Century 21, ERA and Heylen, keeps what matches the
criteria, merges the same house found on several sites, and ranks everything by how close it is to the
houses you liked.

## What it looks for

Set in `scraper/config.mjs`:

- Area: within ~47 km of Leuven, between due north and due east (towards Mol), plus anything within 6 km of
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

`.github/workflows/daily.yml` runs the search every day at 06:23 Brussels time on GitHub, commits
`site/data/listings.json`, and deploys `site/` to Pages. The footer of the page shows, per site, whether the
fetch worked.

If a site blocks GitHub's servers, run the search on the Mac instead:

```sh
git clone https://github.com/AkashMVerma/house-radar.git ~/house-radar
cd ~/house-radar && npm ci
bash mac/install.sh        # daily at 07:15 via launchd; logs in logs/
```

Then stop the GitHub search (the page keeps deploying) with a repository variable:
Settings › Secrets and variables › Actions › Variables › `SCRAPE_ON_GITHUB` = `false`.

## Run it by hand

```sh
npm ci
node scraper/run.mjs              # all sources
node scraper/run.mjs zimmo era    # just these
npm run serve                     # preview the page locally
```

`data/cache.json` keeps the details already read from each listing for 10 days, so a daily run only opens
pages for new listings.
