# Mobile first-sound evidence, 30 December 2026

[W08](W08.md) · [Capture procedure](../../../how-to/measure-first-sound.md)

Tested `1b1a8de9cb535a53f7301adab6259b5c862eb044` from tested `dev`
`e2aff1e5573e7fc6b1cc99636daf7864ab0d092c`. QA client and local
reporter only. The original CLI rejected the client’s own continuity field.
On a 375 × 812 viewport, stacked setup notices also intercepted taps intended
for the track. Inline state and an opt-in player marker resolve those two
failures. An ambiguous switch cannot assign a confirmation to another track.

- `npm run test:first-sound-readiness` passed 19 cases. The new reader
  accepts bounded earlier and current v6 exports. Per-profile checks separate
  Product Desktop, iOS, Android and the web gateway.
- `npm run test:unit -- --maxWorkers=3` passed 1,552 Web tests. Formatting,
  lint, Web build and `build:product-devnet:frozen` passed with existing
  bundle-size warnings.
- Chromium ran the 52 scenarios in `audio-startup`, `continuous-player`,
  `mobile-host-playback` and `playback-exits`. All passed, including repeated
  solo swipes after a Room. The narrow viewport round trip also passed three
  consecutive traced runs. It plays generated media, taps the marker and
  gives the downloaded JSON to the CLI. This proves integration, without
  claiming a human heard the fixture or that it was a deployed track.
- Offline backlog, links and whitespace checks passed. Trial merges against
  #569 through #574 were clean.

Keep #88 and #287 open. Installed devices and normal browsers still need human
observations on the exact build, service revisions, access paths and network.
No customer data, deployment or device approval in this run.
