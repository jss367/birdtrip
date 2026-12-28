# Birdtrip

A route-first birding planner for [birdtrip.org](https://birdtrip.org). Birdtrip finds birding stops along a driving route within a maximum detour budget, then ranks them using recent eBird observations, notable sightings, target species, and route impact.

Setting an optional departure time estimates when you would reach each stop and flags time-of-day mismatches — for example, arriving at a marsh at 2 PM when it is best at dawn. Sunrise and sunset are computed locally from the stop's coordinates; no extra API is needed. Ranked results can also be reordered into drive order.

## Find this bird

Choose **Find this bird**, enter a starting point and species, and set the date, earliest departure and latest return. Use the sample button to try a Snowy Plover outing from San Diego tomorrow morning. Each result is a separate round trip. Select its name to locate it on the map.

Birdtrip compares up to five locations, allowing at least 20 minutes to watch and estimating both drives. It uses recent eBird counts, a small sample of complete checklists where available, local daylight and, for some coastal shorebirds, nearby NOAA tide predictions. Expand a checklist summary to see the dates and counts behind it. A reporting frequency from a few visits cannot predict your chance of seeing the bird.

The planner skips personal eBird pins and sites whose names indicate access restrictions. Verify entry, hours and parking before leaving. Use **Species** to see the wider sightings map. Saved trips preserve the original results. Shared links rerun the search for the chosen date.

## Run

```sh
npm ci
npm start
```

Then open `http://localhost:4177`.

## Verify

Run the unit tests and lint checks before submitting changes:

```sh
npm test
npm run lint
```

The unit tests cover route-corridor geometry, detour calculations, ranking scores, seasonal analysis, and server-side caching behavior.

## Launch

See [DEPLOY.md](./DEPLOY.md) for production hosting, DNS, Docker, and environment-variable notes.

## Map Services

Birdtrip can run on OpenStreetMap services or Google Maps.

OpenStreetMap is the default and does not need a map key:

```sh
npm start
```

Google Maps mode needs a browser key for the Maps JavaScript API and a server key for Geocoding API and Routes API requests:

```sh
MAP_PROVIDER=google \
GOOGLE_MAPS_BROWSER_KEY=... \
GOOGLE_MAPS_SERVER_KEY=... \
npm start
```

For local experimentation, `GOOGLE_MAPS_API_KEY=...` can be used as a single key for both browser and server requests. Production deployments should use restricted keys.

## Bird Data

Live bird data uses the eBird API. Either:

- paste an eBird API token into the app, or
- start the server with `EBIRD_API_KEY=... npm start`.

You can also import an eBird or iNaturalist CSV/TSV life list in the app. Imported common names, scientific names, and eBird species codes stay in the browser and highlight recent reports of species not on your list. The Seasonal Birds page reads the same list to mark seasonal specialties you haven't seen, and can filter to only those.

### ABA rarity codes (optional)

Birdtrip can label species with their [ABA Checklist](https://www.aba.org/aba-checklist/) code, which rates how hard a species is to find across the US and Canada. In a stop's details, Codes 2 through 5 appear as a badge next to nearby notable reports and unseen species. One report of each Code 3, 4, or 5 species is listed first among the notable reports, and unseen species are listed rarest first. Stops outside the US, Canada, and Saint-Pierre and Miquelon show no codes.

The checklist is copyrighted and its notice forbids reproducing it without the American Birding Association's written permission, so this repository does not include it. To turn the badges on, download the CSV from the ABA Checklist page and point the server at it:

```sh
ABA_CHECKLIST_CSV=/path/to/ABA_Checklist-8.19.csv npm start
```

Get the ABA's permission before turning this on for a public site, and do not commit the file. Without the setting, the app works as before and shows no codes.

## Sign-In (Optional)

Signed-in users (Google) get their life list, target species, eBird API token, and search preferences remembered across browsers and devices. Sign-in is optional; anonymous use is unchanged.

The feature is currently behind a `?auth=1` query-string flag while it's validated. Enable Supabase by setting `SUPABASE_URL` and `SUPABASE_ANON_KEY` (see `db/migrations/0001_profiles.sql` for the schema and `docs/plans/2026-05-23-user-accounts-design.md` for the design).

OpenStreetMap mode uses public Nominatim and OSRM demo endpoints for geocoding and routing. That is fine for local experimentation, but a production deployment should use services with explicit quotas.

## Server safeguards

Successful upstream responses are cached in memory. eBird and routing responses default to a 10-minute time to live, while geocoding responses default to 24 hours. Concurrent identical requests share one upstream fetch, so repeated searches and overlapping searches do not spend quota unnecessarily. The cache is bounded to 1,000 entries and is cleared whenever the server restarts.

API routes are also limited to 300 requests per client per minute by default and return `429` with `RateLimit-*` and `Retry-After` headers when the limit is exceeded. These settings can be adjusted with environment variables described in [DEPLOY.md](./DEPLOY.md).
