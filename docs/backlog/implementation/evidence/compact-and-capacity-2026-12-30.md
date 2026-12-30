# Encrypted storage comparison, 30 December 2026

**No provider change.** See the [decision and limits](../../../research/compact-and-capacity-2026-12-30.md) and [#524](../../capacity-media-feasibility.md). Tested source `546dd08965d84b0e2533386907aa6ee1daaa1221` from `dev` at `e2aff1e5`, Node 22.13.1 on macOS, locked dependencies in both packages.

## What reached the guest

A single 24.2-second test tone was encoded and encrypted once. Both graph builders and the two in-memory replica stores used the same encrypted objects. SHA-256 of this run's generated JSON was `d4fafdc75a99bf79175295fe39d442bf7726b97c6d558498ae4bc0f89bffa33c`. Subsequent runs use fresh generations. Common encoding took 3,770 ms. Standard assembly took 212 ms and compact assembly 198 ms.

Each browser cell used a fresh page and cold reader caches. The Web path used the loopback API. Host used the real native dispatch code with a local substitute for the SDK and the ordinary bounded API fallback. Preparation includes checking the inventory and constructing the local store. Capacity preparation also verifies a second copy. The first detected tone follows a playback start and play gesture. The Room measurement starts with the same playback request and includes pausing, connecting a local WebRTC guest and resuming until the guest meter detects output. Both exclude storage preparation. Values are rounded milliseconds. The last column counts API block requests and local Host lookups, including fallback.

| Engine and dispatch | Model | Store preparation | First tone | Guest signal | API / Host |
| --- | --- | ---: | ---: | ---: | ---: |
| chromium · web | standard | 153 | 1230 | 1467 | 11 / 0 |
| chromium · web | compact | 105 | 278 | 516 | 7 / 0 |
| chromium · web | capacity | 540 | 291 | 529 | 7 / 0 |
| chromium · host | standard | 118 | 563 | 826 | 6 / 8 |
| chromium · host | compact | 168 | 324 | 558 | 5 / 8 |
| chromium · host | capacity | 583 | 327 | 565 | 5 / 8 |
| webkit · web | standard | 123 | 3330 | 3813 | 11 / 0 |
| webkit · web | compact | 310 | 1629 | 2087 | 7 / 0 |
| webkit · web | capacity | 736 | 1739 | 2166 | 7 / 0 |
| webkit · host | standard | 326 | 1841 | 2166 | 6 / 8 |
| webkit · host | compact | 113 | 1154 | 1588 | 5 / 9 |
| webkit · host | capacity | 572 | 1596 | 1897 | 5 / 9 |

These are individual observations on a shared development machine, with build and test work running. They are unsuitable for ranking latency. For example, Chromium Web used seven reader calls with either compact representation. Adding the measured encoding, graph, local preparation and tone intervals gives roughly 4.35 s for compact and 4.80 s for the two-copy model. Neither total includes real provider transport, signatures, catalogue registration, fees or settlement.

The standard graph has 40 blocks and 3,852,964 bytes. Compact has 31 blocks and 3,852,426 bytes. The Capacity model represents 31 primary node writes with 5,139,786 JSON body bytes, one 2,170-byte commit request and a separate 4,217-byte lookup map. This excludes authentication, response and sync traffic. There were zero public operations or approvals. The separate 283-second [publication comparison](bulletin-publication-progress-2026-12-06.md) reproduced 249 and 116 blocks respectively. Do not mix its size with the short browser fixture.

## Acceptance and reproduction

Four model tests exercise chunk and original CID checks, retained originals, corruption, failover, reconstitution, expiry, missing inventory, minimum size and cost arithmetic. All 726 API tests and six FFmpeg streaming tests passed. API typecheck and build, browser fixture typecheck, Web lint and formatting passed. The unchanged compact regression suite passed 21 cases with three existing exclusions on these two engines. The storage matrix passed 32 cases across local Chromium and WebKit. Each engine covered Web and Host dispatch, standard and compact, two stores, outage, corrupt reply, restored primary, both stores missing and simulated expiry. Denied cases received no audio bytes. Neither playback route needed archive blocks. Firefox could not start on this Mac due to its renderer sandbox and framebuffer. The Linux workflow includes it. No device or live provider claim follows.

With Node 22, FFmpeg with AAC, the locked dependencies in both packages, and matching Playwright engines installed, run from the repository root.

```sh
cd services/api
npm run test:storage-model
DOTIFY_TEST_FFMPEG="$(command -v ffmpeg)" node --import tsx src/scripts/streamingFixture.test.ts ../../web/.data/streaming-fixture.json ../../web/.data/compact-streaming-fixture.json --timings
node --import tsx scripts/compare-bulletin-publication.mjs
cd ../../web
npx tsc --noEmit -p tsconfig.compact.json
npx playwright test -c playwright.storage.config.ts
```

See the `storage-sample` attachments in the local `.data/storage-comparison.json`. Leave raw reports and test artifacts private. Failures before navigation are infrastructure failures. A response with unverified bytes, external traffic or audio after expiry is a failed test. The loopback server and comparison module are excluded from the runtime build.
