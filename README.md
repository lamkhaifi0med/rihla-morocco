# Rihla

Rihla is a local, single-traveler-workspace Morocco trip planner built with React and Next.js. Regular trips use sourced Moroccan landmarks. The isolated cancellation rehearsal connects Marrakech, Casablanca, Rabat and Tangier. A traveler approves the initial itinerary and every committed revision.

## Run on this PC

Use Node 22.14 or a compatible Node 22 release with `node:sqlite`. In PowerShell, run these commands from the project directory.

```powershell
npm.cmd ci
npm.cmd run dev
```

Open [the local app](http://127.0.0.1:3000). Copy `.env.example` to `.env.local` for a fresh checkout. Set `OPENAI_API_KEY` there and choose `OPENAI_MODEL=gpt-6.3-astra` for Astra. Restart the server after changing configuration. The assistant panel shows the configured model. The API key stays on the server.

For a presentation, use `npm.cmd run build` followed by `npm.cmd start` on a free port. The SQLite database is created automatically under `.local/`. Set `RIHLA_DB` to use a separate rehearsal database.

## Plan a trip

Choose **New journey** and select stops in travel order. Try Tangier, Casablanca, Marrakech and Essaouira for seven days. **Generate itinerary** looks up real places and stages a proposal. Inspect the source and map links on each day. **Review proposal** lets you approve the itinerary or reject it. Approval saves a schedule of suggested visits. The planner checks visit windows against matching Wikivoyage records and estimates admission in integer centimes for the group. Tiered prices assume foreign adults. The strict cap applies to this subtotal. Unpriced visits, transfers, rooms and meals prevent verification of the full budget.

## Rehearse a cancellation separately

The simulated catalog requires an explicit server setting and has its own database. For a rehearsal, build the app, then start a separate process in another PowerShell window with no custom RIHLA_DB.

```powershell
$env:RIHLA_DEMO = '1'
npm.cmd start -- --port 3200
```

1. Open [the rehearsal](http://127.0.0.1:3200) to review the simulated four-city itinerary and football match. Generate regular trips in the main workspace.
2. Open **Harness inspector**. Expand the context and tool events. Select **Review proposal**, inspect the checks and approve. The approved itinerary becomes version 1.
3. Open **Demo controls** and cancel the Marrakech → Casablanca leg. The event disables that departure and starts a new run. Inspect the alternative coach’s late venue arrival, the transfer’s budget violation and the feasible afternoon train. The proposed train is 60 MAD more per traveler in this fixture.
4. Review the before/after times, party cost and checks. Approve and refresh to see version 2. To demonstrate rejection, reset and repeat. Rejection keeps the disruption open and excludes the declined replacement on the next search.
5. **Harness inspector → Open recorded rehearsal** opens the saved event log of a successful live planning and cancellation run. It is explicitly labeled as a recording. **Demo controls → Reset demo** starts a fresh workspace and invalidates old proposal IDs.

Open **Explore the map** on Journey overview or choose **Destinations**. Search for a town such as Asilah, select it and reorder the stops. The map shows numbered stops, road geometry, distances per leg and the total. **Ask Rihla** opens the assistant on the map. Try “How far by road is Tangier from Asilah?” and inspect the actual tool events in Harness inspector.

**Plan this route** carries the stops into New journey. **Generate itinerary** prepares a proposal for approval. Both Journey overview and Itinerary show daily activities. **All activities** lists the whole trip. Regular trips mark each unpriced transfer and overnight stay separately.

## Architecture

```mermaid
flowchart LR
  UI[React workspace] --> API[Next.js routes]
  API --> Context[Task-specific context]
  Context --> Agent[OpenAI Agents SDK]
  Agent <--> Tools[Typed travel tools]
  Tools --> Checks[Catalog grounding, budget and timing checks]
  Checks --> Draft[Pending proposal]
  Draft --> DB[(SQLite)]
  UI --> Decision[Human decision endpoint]
  Decision --> Recheck[Revalidate and check trip version]
  Recheck --> DB
  DB --> Stream[Persisted events over SSE]
  Stream --> UI
```

The SDK runs one agent, invokes typed tools, and bounds model turns. Rihla supplies task-specific context, itinerary construction over dated inventory, travel constraints, budget arithmetic, alternative comparison, versioned approval and the Inspector. The browser receives operational summaries. The app disables SDK trace export and stores its own local event log.

- **Tools.** `set_trip_brief`, `search_cities`, `get_route_distances`, `lookup_attractions`, `search_local_experiences`, `assemble_itinerary`, `calculate_budget`, `validate_itinerary`, `propose_itinerary_change`, and `get_weather`. The simulation adds `search_transport` and `search_accommodation`. The assembler can use only retrieved options. The validator independently resolves each item against the catalog before a proposal can commit.
- **State.** SQLite stores the active workspace, approved version, pending proposal, rejected options, canceled service occurrences, recent conversation and timestamped events. Decisions use a transaction and recheck current inventory. Old runs and decisions cannot overwrite a reset workspace.
- **Bounds.** Eight model turns, twelve tool calls per planning session, two validation repair attempts, a 90-second model deadline and a four-second weather timeout. For a complete initial brief, the live attempt has 20 seconds to prepare a matching proposal. On failure, timeout or a text-only answer, the local planner reuses the same retrieved records and validates the original brief. The inspector records the fallback. The itinerary opens for traveler review on success.
- **Money and timing.** Unknown admission prices are null. The rehearsal uses integer centimes, with per-person, per-room/night and per-vehicle quantities. Each simulated intercity arrival includes a 45-minute estimated transfer for onward timing checks. Local event comparisons use the IANA Africa/Casablanca zone.
- **Events.** `GET /api/workspace` returns the current snapshot. `POST /api/workspace` accepts validated actions. `GET /api/activity` sends server-sent notifications keyed to persisted event sequence numbers. The client polls the same snapshot if streaming disconnects.

## Data and limits

| Data | Source and meaning |
|---|---|
| Destination introductions | Curated from the Moroccan National Tourist Office city guides for [Marrakech](https://www.visitmorocco.com/en/travel/marrakesh), [Casablanca](https://www.visitmorocco.com/en/travel/casablanca), [Rabat](https://www.visitmorocco.com/en/travel/rabat) and [Tangier](https://www.visitmorocco.com/en/morocco-kingdom-of-football/en/six-cities-one-passion/tangier). These introductions are separate from itinerary selection. |
| Landmarks | [Essaouira guide](https://www.visitmorocco.com/en/travel/essaouira-mogador) and [Wikidata](https://www.wikidata.org/wiki/Wikidata:Data_access) landmark names, descriptions and coordinates (CC0). The assistant and the `/api/attractions?place=2549263` endpoint use `lookup_attractions` data. Rihla caches live responses for one hour and bundles a labeled Wikidata extract. For cities without enough indexed records the planner discovers candidates through [MediaWiki geosearch](https://www.mediawiki.org/wiki/API:Geosearch). The server filters entity IDs, Morocco country claims and coordinates within 5 km of the selected city center. The planner leaves gaps when evidence is missing. Suggested times do not establish opening hours, visitor access, transfer feasibility or admission fees. |
| Visitor information | [Wikivoyage contributors](https://en.wikivoyage.org/wiki/Wikivoyage:Copyleft) via the English MediaWiki API. Adapted listings in data/visit-guides.json and derivative listing text are shared under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Each guide links to its source revision. Only exact Wikidata IDs attach to visits. The city guide can also show geolocated listings. Refresh with `node scripts/import-visit-guides.mjs`. Open **Why this visit?** to see interest matches, scheduling evidence, the price basis and any alternative compared by the solver. Opening hours can be outdated. Holiday schedules and tour durations still need confirmation. |
| Transport and lodging | No reservation provider is connected. Only the separate rehearsal uses simulated inventory. |
| Commitments | The isolated football fixture is simulated. Commitments entered by the traveler are labeled as traveler-supplied. Ticket costs already paid are excluded from additional expenses. |
| Weather | Near-term forecasts from [Open-Meteo](https://open-meteo.com/en/docs) under its [usage terms](https://open-meteo.com/en/terms). The 2030 demonstration has no live forecast. On provider failure the Inspector records the failure and the planner proceeds without weather. |
| City search | Live [Open-Meteo geocoding](https://open-meteo.com/en/docs/geocoding-api) and a local index of 46,041 populated places in the [GeoNames Morocco extract](https://download.geonames.org/export/dump/). IDs, coordinates, region names and alternate names come from GeoNames under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The local index also works when live search is unavailable. |
| Distances and map | Car routing uses [OSRM](https://project-osrm.org/docs/v5.24.0/api/) with [OpenStreetMap data](https://www.openstreetmap.org/copyright). If a road route cannot be retrieved, the map draws a dotted connection and labels the distances as straight-line calculations. Map tiles need a network connection. The overview illustration is AI-generated. |
| No server key | The UI explicitly switches to a local constraint planner for structured trips. The cancellation rehearsal also supports cheaper stays and recovery. Free-form OpenAI reasoning requires a working key. An OpenAI error is displayed and recorded. |

The supported range is 1–14 days and 1–8 travelers. Each selected city needs at least one day. The solver spreads distinct places across days and prioritizes interests and variety. It suggests up to three visits per day or two on intercity days. Initial schedule construction favors feasible coverage and stated interests. It does not guarantee a globally optimal trip. The rehearsal supports one open cancellation at a time. This app is designed for a trusted local demo and has no account system or commercial booking capability.

## Check missing visitor details

**Check the web** on a scheduled visit uses hosted web search through the configured OpenAI account. This can incur API charges. It sends the venue, city, public Wikidata ID and any reference URL. The result appears with source links and the date of the check. Treat it as research. It cannot change the schedule, admission subtotal or approved trip. The assistant can call the same tool on request. A missing citation or unavailable provider leaves the previous plan intact.

The reviewed extracts in `data/visitor-references.json` include individual source URLs and check dates. For new plans these supplement missing Wikivoyage fields by exact entity ID. Some provide only access rules. Previously saved estimates stay frozen until replanning.

## Verify

Both the web UI and the agent use the same server geography functions. The web endpoints are `GET /api/places?q=Asilah` and `GET /api/distances?stops=2530335,2557055`. The corresponding read-only agent tools are `search_cities` and `get_route_distances`. Refresh the bundled GeoNames index with `python scripts/import-places.py`. The import retains populated places under country code MA and preserves source IDs. Refresh individual landmark snapshots with `node scripts/import-landmarks.mjs 2549263` or pass multiple GeoNames IDs. The script uses the same provider and filters as the running app. It preserves existing snapshots when a response fails or yields fewer records.

```powershell
npm.cmd test
npm.cmd run typecheck
npm.cmd run build
```

The deterministic tests use disposable databases. They cover grounded planning, memory, timing, budget units, approval, rejection, impossible constraints, provider failure, stale decisions, refresh and reset. To run the opt-in integration test with real API usage, use a configured local key.

```powershell
$env:RIHLA_LIVE_SMOKE = '1'
node --env-file=.env.local node_modules/vitest/vitest.mjs run tests/live.test.ts
Remove-Item Env:RIHLA_LIVE_SMOKE
```

The live test uses an in-memory database. Setting `RIHLA_SAVE_REHEARSAL=1` for that test also exports the successful synthetic trip’s operational events to `public/demo/rehearsal.json`.

