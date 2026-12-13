# Implementation checklist

- [x] Inspect runtime and approve stack, four cities and human approval.
- [x] Implement catalog tools, SQLite state, deterministic constraints and a bounded SDK agent.
- [x] Integrate the React workspace, proposal comparison, budget, commitments and Harness Inspector.
- [x] Exercise cancellation, rejection, reset, provider failure, refresh and the production build.
- [x] Verify the server-side key and live model/tool loop with actual planning and replanning.
- [x] Verify a natural-language clarification followed by a new trip with different cities and dates.
- [x] Add the near-term weather tool, interactive destination map and labeled recorded rehearsal.
- [x] Rehearse on a production server using a separate database, including mobile navigation.
- [x] Add Morocco-wide place search, ordered route editing, sourced driving distances, an offline city directory and shared geography tools for the assistant.

- [x] Use sourced Wikidata visits for normal trips and isolate the simulated cancellation fixture.

- [x] Check listed visit times, estimate admission and explain selections and alternatives.

## Demo handoff

All P0 milestones are implemented. The README contains the startup instructions and a three-minute judging script. The live agent initially selected an activity that conflicted with the match arrival window. The schedule assembler now works over the agent’s retrieved options, and the API returns specific violations for repair. The browser rehearsal also caught a loopback-host normalization issue. A regression test covers the decision route.

Verification includes 38 deterministic and route tests and four opt-in live SDK integration tests. The suite covers planning, timeout recovery, cancellation, sourced geography and landmark lookups, offline distance fallback and persistence of small-town activities.

Normal trips use sourced visits and leave unsupported costs unknown. Simulated transport, rooms and the football fixture are confined to the cancellation rehearsal. Tile and weather providers require a network connection. Accounts, real bookings, official fixtures, payments and additional disruption types are outside this demo. Local QA databases, screenshots and the clean-install check are in the ignored .local directory. The team retains control of external submission.

