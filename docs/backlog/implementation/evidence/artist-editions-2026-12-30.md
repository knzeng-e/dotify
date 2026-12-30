# Artist editions and official downloads, 30 December 2026

**Decision.** Accept the [rehearsal](../../../reference/artist-month.md#make-and-pass-on-an-album) for local review. Keep [live settlement](../../product-cash-access-settlement.md) and real file delivery closed. See the [rights and transfer model](../../../design/artist-editions-2026-12-30.md) for what the experiments cover.

## Signed orders, protected segments and admission

Reviewed `0fb8b5fcaa4ef138c3b6125543f99a00710d5647` with the merged #568 base `e2aff1e5`, Node 22.13.1 and the locked dependencies.

* In `web`, 1,558 tests passed across 200 files with `npm run test:unit -- --maxWorkers=3`. The two artist-month files passed 23 tests. All ten Chromium cases passed again with the command below, including a one-use admission on mobile in French, a reusable discount on desktop in English, a handoff and a recharge. Amounts in French use a decimal comma.
* Web formatting, lint, ordinary build and frozen Product build passed. A search of both JavaScript outputs for the sample account, album builder and holder offer prompts found no matches. Bundle size warnings remain.
* In `contracts/evm`, `npm run test:editions` type-checked and passed 16 tests. They exercise fictional deposits, signed prices and purposes, allocation, interrupted and cancelled issuance, authorization after transfer, current proof, same-session continuation, corrupted encrypted data, single-use admission and reusable benefits. Tests read the local contract and use a test registry. No external authority was consulted. The existing 136 tests and formatting passed. Regenerating ABIs left the tracked bindings unchanged.
* The rehearsal remains separate from the contract tests. SQLite is experimental in this Node release. A verified chunk in the test process cannot establish that a real listener received and saved a file. No public payment, grant, issuance or venue admission took place.

## Initial browser and builds

Reviewed `1aaaa82ae49a48e9745552d7389c671317ca0cbd` from the development line at `7ba2859a`, using Node 22.13.1 and the locked web dependencies.

* In `web`, `npm run test:unit -- --maxWorkers=3` passed 1,557 tests across 200 files. The focused run of `npm run test:unit -- src/features/artist-month` passed 22 tests.
* `npm run build`, `npm run lint`, `npm run fmt:check` and `npm run build:product-devnet:frozen` passed. The ordinary and frozen Product JavaScript outputs did not contain the sample wallet ID, demo album or copy IDs, or the selected English/French test buttons. This spot check complements the development-mode guard. Large bundle warnings remain.
* `npx playwright test -c playwright.artist-month.config.ts --workers=1` passed 10 Chromium cases. Two cases exercised the album journey in French at 375 × 812 and English at 1400 × 950. They covered inclusion, the ownership review, a failed test file request (HTTP 503) without lost credit, transfer and return, a recipient proving eligibility separately, exhaustion, the holder offer and the reviewed extension for one recording. In both cases the new holder downloaded the included subscription track without subscribing or proving identity. Only the gated recording awaited proof. The artist selected Full in the French case. The English case accepted Lite or Full. A separate unit test rejected Lite for a Full recording without charging a slot. The suite also checked single sales, months, activation, withdrawal and room playback. The downloaded fixture is a test tone.
* These are desktop browser and simulated viewport results. They establish neither physical device acceptance nor a native Product Host result. The demo uses editable tab state and fictional receipts.

## Local contracts and delivery

The contract tree was exercised at `44c119f398d269a60b617c4a6a9f153346965347` and unchanged in the web revision above. In `contracts/evm`, `npm test` passed 136 existing tests. `npm run test:editions` type-checked the experiment and passed five separate Hardhat tests. Formatting of the experiment passed. Node reports SQLite as experimental.

The tests cover one issue per order, rejection of malformed editions, batch and operator transfers, fresh ownership versions on return, proof and recording checks, durable counters, concurrent requests for the last slot, bounded continuation and one extension per matching exhausted cycle. The test reader supplies local observations and the ledger authorizes ranges. There is no live key delivery or proof of receipt of an entire file.

The two experiments share a policy and use different implementations. The browser does not call the test contract or SQLite. No public payment, deployed NFT, chain upgrade, Full verification, ticket redemption, recovery of lost keys, or migration of existing listeners was attempted.
