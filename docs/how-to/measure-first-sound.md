# Measure the first sound in Dotify

Use a clean QA build with the existing readiness panel enabled. Only a
consenting tester should record a sample. The marker appears during a
deliberately started test, in the same tab, after leaving **You**. It does
not appear in normal listening. Check [system artwork](check-system-artwork.md)
and [protected playback](../operations/bulletin-protected-playback-acceptance.md)
separately.

## Before listening

1. Record the deployed client commit, configuration digest, API and signaling
   revisions, and the generation under test in the private run record. Verify
   the actual build, device, browser, network and host version independently.
   On Product check both the app version and the published executable CID.
   Use authorized test recordings. No publication or purchase is required.
2. In **You → Production readiness → First-sound evidence**, bind the build
   and, for Product, its CID. Choose Desktop, the web gateway, Product iOS,
   Product Android or the actual standalone browser. For installed mobile
   Product, select phone or tablet, the matching OS and Product webview.
   Supply the numeric Host version. Browser emulation cannot stand in for
   the installed app.
3. Bind the profile and select the flow, cache and scenario. For ordinary
   playback collect four or more distinct attempts per profile and cell.
   Use cold and warm runs for Free and previously authorized tracks. Use
   warm runs for next-track changes. Label unknown cache state separately
   and repeat with a controlled start before counting a run.

## Capture

Choose **Start sample**, go to Music and play once. Tap **I hear it** when
you actually hear the track. Time runs from playback intent until your tap,
including human reaction time. The app requires the matching media start.
A newer selection prevents a late confirmation from crediting the prior
track. Cancel and restart if interrupted or after a reload. Record genuine
failures, including slow authorization, deliberate denial, gateway recovery,
corrupt segments and navigation interruption in the appropriate scenarios.
Use controlled test services for injected faults.

Return to **You** and copy or download the JSON before changing profile or
candidate. The set stays on this device and holds up to 120 samples. Export
once per set to avoid duplicating IDs. Reset between sets. If storage is
unavailable, no sample can be recorded. Never post raw player snapshots,
gateway logs, wallet details or recordings with a result.

## Check the files

From `web`, supply one or more v6 files from the same commit.

```sh
npm run smoke:first-sound -- --expected-commit "$REVIEWED_SHA" \
  --evidence-json "$WEB_RUN" --evidence-json "$PRODUCT_RUN" \
  --md-out "$PRIVATE_DIR/first-sound.md" --json-out "$PRIVATE_DIR/first-sound.json"
```

Read each profile's sample count, failures and 75th percentile. The existing
targets are below 1.5 s for Free, 2 s for authorized protected playback and
700 ms for warm transitions. A fast aggregate cannot qualify a slow device.
`--strict` fails if any matrix gate is missing or failed. A local subset
leaves other surfaces explicitly untested.

The optional continuity block covers the current instrumentation window.
Exports may overlap. The report lists each separately, including playing
and waiting duration, waiting share and up to 40 recent transition timings
summarized as a count and p75. Where the reader observed the first segment's
AAC rate, the report lists it. Other starts have no inferred bitrate.
Browser playback counters alone cannot prove audible output, a correct
lock screen or guest continuity. Confirm those on each device, including
an interruption, lock and prolonged session with a second listener.
