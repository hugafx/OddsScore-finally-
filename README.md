# OddsScore AI — Full Upgrade

## What this version does
- Upcoming 7-day fixture scan.
- Pre-match 1X2 odds consensus across available bookmakers.
- Removes bookmaker overround and calculates fair probabilities/odds.
- Independent API-Football prediction model is blended with the market rather than simply copying it.
- Poisson exact-score distribution with top score probabilities.
- BTTS and Over 2.5 probabilities.
- API model advice, predicted winner and goal estimates when available.
- Fixture-specific injuries/availability when covered.
- Live scores with automatic refresh.
- Confidence, value flag and sortable match list.
- PWA install support for Android.
- API key stored only in browser session storage, not in GitHub files.

## GitHub Pages
Upload the contents of this folder to the repository and deploy with GitHub Pages / the included workflow.

## API usage
The app intentionally caps the number of analyzed matches because API-Football has request limits. The free plan currently lists 100 requests/day. The app is designed to reduce unnecessary calls by getting odds by date and only requesting detailed prediction/injury data for the selected matches.

## Important
This is a probabilistic football model, not a guarantee or betting advice. Data coverage varies by competition. API keys should never be committed to a public repository.
