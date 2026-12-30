# Artist editions and official downloads, 30 December 2026

**Decision.** Accept the [rehearsal](../../../reference/artist-month.md#make-and-pass-on-an-album) for local review. Keep [live settlement](../../product-cash-access-settlement.md) and real file delivery closed. See the [rights and transfer model](../../../design/artist-editions-2026-12-30.md) for what the experiments cover.

## Browser and builds

Reviewed `1aaaa82ae49a48e9745552d7389c671317ca0cbd` from the development line at `7ba2859a`, using Node 22.13.1 and the locked web dependencies.

* In `web`, `npm run test:unit -- --maxWorkers=3` passed 1,557 tests across 200 files. The focused run of `npm run test:unit -- src/features/artist-month` passed 22 tests.
* `npm run build`, `npm run lint`, `npm run fmt:check` and `npm run build:product-devnet:frozen` passed. The ordinary and frozen Product JavaScript outputs did not contain the sample wallet ID, demo album or copy IDs, or the selected English/French test buttons. This spot check complements the development-mode guard. Large bundle warnings remain.
* `npx playwright test -c playwright.artist-month.config.ts --workers=1` passed 10 Chromium cases. Two cases exercised the album journey in French at 375 × 812 and English at 1400 × 950. They covered inclusion, the ownership review, a failed test file request (HTTP 503) without lost credit, transfer and return, a recipient proving eligibility separately, exhaustion, the holder offer and the reviewed extension for one recording. In both cases the new holder downloaded the included subscription track without subscribing or proving identity. Only the gated recording awaited proof. The artist selected Full in the French case. The English case accepted Lite or Full. A separate unit test rejected Lite for a Full recording without charging a slot. The suite also checked single sales, months, activation, withdrawal and room playback. The downloaded fixture is a test tone.
* These are desktop browser and simulated viewport results. They establish neither physical device acceptance nor a native Product Host result. The demo uses editable tab state and fictional receipts.

## Local contracts and delivery

The contract tree was exercised at `44c119f398d269a60b617c4a6a9f153346965347` and unchanged in the web revision above. In `contracts/evm`, `npm test` passed 136 existing tests. `npm run test:editions` type-checked the experiment and passed five separate Hardhat tests. Formatting of the experiment passed. Node reports SQLite as experimental.

The tests cover one issue per order, rejection of malformed editions, batch and operator transfers, fresh ownership versions on return, proof and recording checks, durable counters, concurrent requests for the last slot, bounded continuation and one extension per matching exhausted cycle. The test reader supplies local observations and the ledger authorizes ranges. There is no live key delivery or proof of receipt of an entire file.

The two experiments share a policy and use different implementations. The browser does not call the test contract or SQLite. No public payment, deployed NFT, chain upgrade, Full verification, ticket redemption, recovery of lost keys, or migration of existing listeners was attempted.
