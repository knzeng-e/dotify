# Publication and listening comparison, 30 December 2026

Local source `0fffedf6b112944f54ebf4c5d91cd3e7b90cea58`, based on tested dev `e2aff1e5573e7fc6b1cc99636daf7864ab0d092c`. [Procedure](../../../operations/publication-comparison.md) · [Scope](../../bulletin-publication-admission.md)

* In `web`, `npm run test:unit -- --maxWorkers=3` passed 1,559 cases. The new tests exercise cold and prepared attempts, invalid clocks, account-independent measurement, muted audio, disconnects, a second stream and confirmation ordering. The original account suspension and single-flight publication checks still apply.
* `npm run test:first-sound-readiness` passed all 43 tests. Generated comparisons isolate publication versus listening deltas. Invalid files, reused attempts, incompatible device profiles and private extra fields are denied.
* `npm run test:e2e -- --workers=2 e2e/artist-publish.spec.ts e2e/publication-review.spec.ts` passed 51 Chromium cases. French widths of 320, 390, 1,280 and 1,440 CSS pixels cover the success details and the English delayed catalog path checks the explicit copy action and a single registration.
* `npm run test:e2e -- --workers=2 --repeat-each=3 e2e/room-join.spec.ts e2e/audio-startup.spec.ts -g 'operator times|readiness panel captures'` passed 6/6 in Chromium. A local host sent generated audio over loopback WebRTC. The test guest had no clipboard. The scripted confirmation checked the output shape and playback continuity. A paused host had provided silence during setup, so the final fixture explicitly starts host playback.
* Formatting, lint, backlog validation and both `npm run build` and `npm run build:product-devnet:frozen` passed. The clean builds retain the bundle-size and upstream annotation warnings.

No actual operator comparison, physical listening, external music, approved publication, network charge or release took place. Keep #407 open.
