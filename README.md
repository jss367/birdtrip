# Birdtrip

A route-first birding planner for [birdtrip.org](https://birdtrip.org). Birdtrip finds birding stops along a driving route within a maximum detour budget, then ranks them using recent eBird observations, notable sightings, target species, and route impact.

Setting an optional departure time estimates when you would reach each stop and flags time-of-day mismatches — for example, arriving at a marsh at 2 PM when it is best at dawn. Sunrise and sunset are computed locally from the stop's coordinates; no extra API is needed. Ranked results can also be reordered into drive order.

## Skip the beginning of a drive

In **Route**, set **Skip first** to the number of miles you want to drive before looking for stops, then choose **Find Stops**. For example, enter **20** to start searching at mile 20. Set it to **0** to search the whole drive.

Birdtrip uses the nearest point on the direct route to decide which stops qualify. It uses the remaining stretch for hotspot checks and keeps the full drive for detour and arrival estimates. Saved routes and shared links remember the setting.

## Plan stops in a downloaded report

Choose **Download HTML** after a Route or Area search. Open the file in a browser and drag the slider to keep the highest-ranked stops. The map, target matches and stop details update offline. Change **Birding per stop** to adjust the total time spent watching birds. At 60 minutes per stop, eight stops add up to eight hours of birding, plus travel.

For routes, set **Extra driving (min)** to limit the combined estimated detours. Birdtrip considers the exported stops in rank order, skips any that would exceed the remaining allowance and opens directions in drive order. With OpenStreetMap routing, the estimate covers the whole drive through the selected stops, so nearby stops share the detour. It uses drive times saved with the report and excludes traffic. With Google Maps, or if those times are unavailable, the estimate adds up single-stop detours. Any itinerary pinned before download stays available separately.

## Weather alerts

After a Route or Area search in the US, Birdtrip checks the [National Weather Service](https://www.weather.gov/documentation/services-web-api) for active watches, warnings and advisories. Route checks cover the start, the destination, up to ten points along the drive and the top ten stops. Each alert shows when it applies, in local time there, and which parts of the trip it covers. Loading a saved trip checks again.

The Birdtrip server sends these locations, rounded to about 100 m, to the National Weather Service. Alerts do not change the ranking. Downloaded reports keep the alerts from the moment they were made. Outside the US, Birdtrip shows no weather information.

## Find this bird

Choose **Find this bird**, enter a starting point and species, and set the date, earliest departure and latest return. Use the sample button to try a Snowy Plover outing from San Diego tomorrow morning. Each result is a separate round trip. Select its name to locate it on the map.

Birdtrip compares up to five locations, allowing at least 20 minutes to watch and estimating both drives. It uses recent eBird counts, a small sample of complete checklists where available, local daylight and, for some coastal shorebirds, nearby NOAA tide predictions. Expand a checklist summary to see the dates and counts behind it. A reporting frequency from a few visits cannot predict your chance of seeing the bird.

The planner skips personal eBird pins and sites whose names indicate access restrictions. Verify entry, hours and parking before leaving. Use **Species** to see the wider sightings map. Saved trips preserve the original results. Use **Share search** to rerun the search for the chosen date or **Share report** to keep the current recommendations.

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

### Share a report

After a search, choose **Share report** and **Preview** to check what others will see. Choose **Copy link** to paste the link into a message, or use **Share…** on supported devices. Anyone with the link can open the map and recommendations without an account or an eBird token. Use the slider to pick top stops or check individual stops and adjust birding time. For routes, set **Extra driving (min)** to skip stops that exceed the remaining budget. Changes stay in the current view. Driving estimates work the same way as in a [downloaded report](#plan-stops-in-a-downloaded-report).

The link reveals locations, including the start and destination, and the birds recommended from your list comparison. It omits your full uploaded lists, list names, account details and tokens. The viewer loads background tiles from OpenFreeMap for the region and keeps a stop diagram if those tiles fail.

Short links expire after 90 days without a visit. When short links are unavailable, Birdtrip puts the compressed report in the link itself. If the report is too large, a messaging app cuts off the link, or your companion needs an offline copy, review and send the **Download HTML** file.

### Offline maps

Use **Download HTML** or Birdtrip’s print button after a route or area search. While connected, the browser requests [OpenFreeMap](https://openfreemap.org/) tiles for the displayed region and embeds a static map in the report. The tile requests include the map region. Birdtrip draws the route and stops locally. The saved HTML opens offline, including its numbered stops and place names. Directions links still need a connection.

If the background map cannot load, Birdtrip saves a labeled stop diagram and coordinates. The browser’s own print shortcut also uses the diagram. After editing the map renderer, run `npm run build:map` to rebuild the browser bundle. Installation runs this step automatically.

## Bird Data

Live bird data uses the eBird API. Either:

- paste an eBird API token into the app, or
- start the server with `EBIRD_API_KEY=... npm start`.

Route and Area leave out hotspots whose names say access is restricted, such as *permission required*, *closed*, or *private*. A note names up to three of them in case you have permission. eBird has no closure calendar, so check hours and seasonal closures yourself.

### Compare stops with your bird lists

Open **My lists** in the planner or Settings. Give each upload a name such as *Life List*, *Big Year 2026*, or *Birds photographed*. Import an eBird or iNaturalist CSV or TSV, or a text file with one species per line. Birdtrip matches common names, scientific names, and eBird species codes. Existing imports appear as **Life List**. You can rename, replace, or delete each list independently.

In **Route** or **Area**, choose one list under **Compare against**. Stops where you are more likely to find a species missing from that list rank higher. Check **Only show stops with species missing from this list** to require a recent report at the stop itself. Nearby notable sightings alone do not qualify. Choose **None** to turn off comparisons while keeping your lists.

To judge that, Birdtrip reads up to four recent complete checklists, at most one per day, at the top-ranked stops. The stop then shows how often each missing species turned up, such as *Clark's Grebe on 3 of 3 recent checklists*. Species found on most checklists count for much more than a single old report. The counts describe recent visits and cannot promise a sighting. Stops without a checklist sample rank on their recent reports alone.

Lists can use names that eBird has since changed. Birdtrip matches renamed species, such as *Gray Jay* and *Canada Jay*. When eBird has split a species, an old name such as *Willet* could mean any of the new ones, so Birdtrip treats Prairie Willet and Saltmarsh Willet as already seen. **My lists** shows which names are affected. To compare exactly, use the current name in your file and replace the list. Names that eBird kept for one of the new species match only that species.

The table of old names comes from eBird's taxonomies since 2017. After eBird's yearly update, run `npm run build:names` and commit `public/old-names.js`.

Switching lists updates the stops already checked. Run the search again to look for additional matches. Saved trips keep their original ranking. **Seasons** uses the selected list and has its own filter for missing species.

Birdtrip remembers your lists and selection in this browser and syncs them when signed in. Shared search links omit your lists and filter.

### ABA rarity codes

Birdtrip downloads the [ABA Checklist](https://www.aba.org/aba-checklist/) automatically during installation. Codes 2 through 5 appear next to nearby notable reports and unseen species at stops in the US, Canada, and Saint-Pierre and Miquelon. They describe rarity across the ABA Area.

Stop details list unseen species rarest first and highlight one report of each Code 3, 4, or 5 species at the top of the notable reports. Codes do not affect stop scores.

## Sign-In (Optional)

Signed-in users (Google) get their bird lists, target species, eBird API token, and search preferences remembered across browsers and devices. Sign-in is optional; anonymous use is unchanged.

The feature is currently behind a `?auth=1` query-string flag while it's validated. Enable Supabase by setting `SUPABASE_URL` and `SUPABASE_ANON_KEY` (see `db/migrations/0001_profiles.sql` for the schema and `docs/plans/2026-05-23-user-accounts-design.md` for the design).

OpenStreetMap mode uses public Nominatim and OSRM demo endpoints for geocoding and routing. That is fine for local experimentation, but a production deployment should use services with explicit quotas.

## Server safeguards

Successful upstream responses are cached in memory. eBird and routing responses default to a 10-minute time to live, while geocoding responses default to 24 hours. Concurrent identical requests share one upstream fetch, so repeated searches and overlapping searches do not spend quota unnecessarily. The cache is bounded to 1,000 entries and is cleared whenever the server restarts.

API routes are also limited to 300 requests per client per minute by default and return `429` with `RateLimit-*` and `Retry-After` headers when the limit is exceeded. These settings can be adjusted with environment variables described in [DEPLOY.md](./DEPLOY.md).
