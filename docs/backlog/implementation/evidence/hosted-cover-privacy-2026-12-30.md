# What leaves Studio with a public cover

30 December 2026 · #87 · source `845286b9131320427aeeb471b646b465aa880000`
on `6e1096a10bfb25fe05cb016b003df00d53af13be`. Local qualification.

The full image in an immutable cover directory used to preserve the input
file, including potential location or device tags. The hosted encoder now
builds all six images from decoded pixels. The full image keeps the canvas
and orientation. It can differ in bytes or color. The [request bounds](../../../reference/request-limits.md#public-covers)
describe the supported formats. Previously distributed files are unchanged.

## Exercises

- From `services/api`, `npm run typecheck`, `npm run build` and `npm test`
  passed with 771 tests. Generated images included orientation and private
  tags, GIF comments, PNG text, extra bytes and panoramas. The tests inspect
  every output, refuse animation and misleading formats, and verify that
  failures release the processing slot. A disconnected request queued before
  submission and an incompatible reservation each stop before a second store.
  The provider receives a neutral cover label.
- From `web`, `npm run test:unit -- --maxWorkers=2` passed 1,617 tests.
  This includes changing accounts and returning to the first one during
  authorization or its renewal, leaving the view and changing the file.
  A stale visit cannot start a new upload or a wallet confirmation. A request
  already accepted by a remote service can still complete. Formatting, lint,
  Web build and frozen Product DevNet build passed.
- The two Chromium suites below passed 44 checks in the default configuration.
  Four require the hosted rehearsal and were run separately. At 375 px in
  French and 1280 px in English, Studio explained when files would be public.
  After the simulated animation refusal, replacing only the cover kept the
  draft, price and credits. The mock observed one audio submission, two cover
  attempts, one metadata submission and one simulated registration. Restoring
  a prepared draft displayed the selected cover at mobile and desktop widths.

```sh
cd web
CI=true npx playwright test e2e/artist-publish.spec.ts e2e/prepared-release.spec.ts --workers=1 --retries=0
VITE_DOTIFY_API_URL=http://127.0.0.1:5329 CI=true npx playwright test e2e/artist-publish.spec.ts e2e/prepared-release.spec.ts --grep 'hosted Studio replaces|prepared release recovery requires' --workers=1 --retries=0
```

## Boundary

The browser uses simulated services. The encoder and queue tests run
independently. No public image was uploaded, no signature requested from a
person and no existing public record changed. Follow the [reservation check](../../../operations/bulletin-public-assets.md#check-cover-reservations-before-changing-the-encoder)
before a change in either direction. A supervised upload on the intended
service, private queue reconciliation, peak memory under its real limit and
physical device readback are still required.
