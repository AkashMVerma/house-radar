# House Radar

A daily search for houses and apartments between Leuven and Diest, published as one page on GitHub Pages.
Every morning it reads Immoweb, Immoscoop, Century 21, ERA, Heylen and the agency sites of Jan Stas, Marnix,
Covas, Homies, BOND immo (formerly Verimass), We Invest, Immo Liv'it and Ardes, keeps what matches the
criteria, merges the same house found on several sites, and ranks everything by how close it is to the
houses you liked.

## What it looks for

Set in `scraper/config.mjs`:

- Two collections, switched at the top of the page. A listing can be in both.
  - **Direction Mol**: within ~31 km of Leuven (up to Diest), between due north and due east, plus anything
    within 6 km of Leuven, plus Geetbets and Boutersem (a 4 km circle around Vertrijk station). Sint-Truiden,
    Tienen, Landen, Linter, Bierbeek and Hoegaarden postcodes are excluded from this one.
  - **Near Leuven**: anywhere within ~40 min by e-bike of the Grote Markt, in any direction (20 km/h, roads ~25%
    longer than a straight line, so ~10.7 km as the crow flies). Change `NEAR_LEUVEN` in `scraper/config.mjs`.
  - All other rules (price, EPC, bedrooms, garden, build year, station) are the same for both.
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

## Marks on the page

Each card has four buttons, saved to the private `house-radar-marks` repository so you both see them:

- **Like / Not interested**: used for ranking ("Best match"); Not interested also hides the listing.
- **Applied**: who applied, when, and an optional note (visit time, offer). The Applied tab lists them, newest first,
  and keeps showing a listing after it disappears from the sites.
- **Under option**: for listings the sites haven't caught up on yet. Flagged listings leave Best matches and New
  (tick "Show under option" to see them) and appear in the Under option tab. The daily run already drops anything a
  site marks as under option.

Immo 3000 isn't read: its listings only load through an API that needs the site's private key.

## Where it runs

GitHub runs it every morning (`.github/workflows/daily.yml`, around 05:47 Brussels time, with a backup run at
07:17): it reads the sites, commits `site/data/listings.json`, and deploys `site/` to Pages. A commit whose
message contains `[scrape]` also triggers a run. The page footer shows per site whether the last fetch worked;
`site/data/runlog.txt` has the details.

Zimmo and Realo are switched off (`SOURCES` in `scraper/config.mjs`): both refuse these automated requests,
from GitHub and from a home Mac alike. Most of their listings also appear on Immoweb or Immoscoop.
`mac/run-daily.sh` and `mac/install.sh` are kept in case you ever want the Mac to do the run instead.

## Run it by hand

```sh
npm ci
node scraper/run.mjs              # all sources
node scraper/run.mjs zimmo era    # just these
npm run serve                     # preview the page locally
```

`data/cache.json` keeps the details already read from each listing for 10 days, so a daily run only opens
pages for new listings.
