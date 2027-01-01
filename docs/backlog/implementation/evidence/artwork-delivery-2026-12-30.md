# Responsive covers on two browser engines

30 December 2026 · #87 · source `3bec91df6d63f247ea4364abbde4fef8bc385f76`
on `6e1096a10bfb25fe05cb016b003df00d53af13be`. Controlled local samples.

## Method

After installing the Web and API dependencies, run `npm run test:artwork`
from `web`. The [fixture](../../../../services/api/scripts/research/artworkFixture.mjs)
generates a 900 × 810 pattern and passes it through the API encoder and public
graph builder. It reads all six files back through the same directory lookup,
checks each against its source and checks all WebP dimensions. The graph in
this run contained 14 parts totaling 1,537,165 bytes. Encoder changes can alter
the root, byte counts and part count.

The [browser suite](../../../../web/e2e/artwork-delivery.pilot.ts) mounts
the actual cover component twice at one width on a 390 × 844 viewport at
2×. Interception disables the ordinary HTTP cache and supplies the checked
WebP bytes at controlled addresses. The report in `web/.data/artwork-report.json`
counts fulfilled response bodies without transport overhead. The elapsed time
ends after image decode and two animation frames. It approximates presentation
and cannot establish what a person saw on a phone.

## Results

A preliminary Chromium run used the same two-slot probe against the base
component. Each cell below represents a single cold run. Both candidate engines
requested exactly one file for the two slots.

| CSS width | File | Base Chromium requests / bytes | Candidate requests / bytes | Chromium base → candidate (ms) | WebKit candidate (ms) |
| ---: | --- | ---: | ---: | ---: | ---: |
| 44 | 160.webp | 2 / 9,480 | 1 / 4,740 | 53 → 64 | 106 |
| 148 | 320.webp | 2 / 27,124 | 1 / 13,562 | 43 → 46 | 54 |
| 310 | 640.webp | 2 / 61,228 | 1 / 30,614 | 71 → 46 | 82 |

A second document with independent page memory and the same browser storage
added zero requests, including when composing a system PNG from the largest
variant. After eviction a fresh load fetched the selected size once. Private
WebKit sessions can lose Cache Storage when the last document disappears.
The [bounded cache](../../../reference/public-artwork-cache.md) treats this
as a cold start. The byte reduction is repeatable in this fixture. Timing alone
does not establish a speed improvement.

All 26 checks passed, including CORS refusal, a stalled cache read,
broken image bytes, a delayed first gateway, unavailable relay, scroll into
view and a change of artist during a pending load. The 25 Chromium listening
and continuous-player checks also passed, covering system metadata, interrupted
playback and repeated solo swipes. The restart assertion now observes the first
playing event on the replacement element so driver latency cannot count as
resumed listening.

## What remains

No publication, live host, external gateway, edge or physical lock screen was
used. Verify one new authorized publication, cold and warm display on a phone
and native controls in the matched Web and Product builds. Reassess an edge with
#288 only if measured delivery still misses the listening budget.
