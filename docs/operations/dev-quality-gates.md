# Dev Quality Gates

Dotify uses the `Dev Quality Gates` workflow to make `dev` a tested integration
branch before each implementation sequence starts.

## Workflow behavior

The workflow runs on:

- every pull request targeting `dev`;
- every push to `dev`;
- manual `workflow_dispatch` runs.

It does not use repository secrets and should remain safe for fork pull
requests. Live Product host, real-wallet, device, deployment, and fund-moving
checks stay outside this workflow as explicit release evidence.

## Required checks

Branch protection for `dev` requires these check names:

- `W01 / Workflow syntax`
- `W01 / Repository hygiene`
- `W01 / Web checks`
- `W01 / Signaling tests`
- `W01 / API tests and typecheck`
- `W01 / EVM contracts and ABI drift`
- `W01 / Product DevNet build`
- `W01 / Playwright core flows`

Do not require the legacy path-filtered `main` / `master` workflows for `dev`
branch protection. A path-filtered workflow can be skipped on documentation-only
changes and leave a required check pending. The W01 workflow intentionally has
no path filters so documentation-only PRs still produce the same required check
set.

## Coverage

- Repository hygiene validates backlog metadata offline and whitespace.
- Workflow syntax runs pinned `actionlint` over all GitHub Actions workflow
  files. This validates Actions-specific keys and expressions, not only generic
  YAML syntax.
- Web checks run formatting, lint, unit tests, production-env smoke, and the
  ordinary Vite build.
- Signaling checks run the Socket.IO signaling test suite, build the actual
  `web/Dockerfile.signal` production image and check non-root startup plus health
  in a disposable container with no external network or published port. This
  catches install-time lifecycle/COPY failures that source tests cannot detect.
- API checks run typecheck and the Fastify service test suite.
- EVM checks run Solidity formatting, compile, tests, ABI generation, and a
  generated-binding drift guard that fails on tracked or untracked output
  changes under `web/src/generated/contracts`.
- Product DevNet checks regenerate the bootstrap catalog in strict mode from
  `web/fixtures/product-devnet-catalog.json`, build the Product package without
  relying on the live catalog API, and fail if the generated bootstrap changes
  unexpectedly.
- Playwright checks run deterministic browser flows against local Vite and
  local signaling services from `web/playwright.config.ts`.

## Integrating several approved changes

A merge into `dev` makes independent branches fall behind. Updating each
branch creates a new revision for CI. Ref-level cancellation stops superseded
runs on the same PR. It cannot combine work across different PRs.

For one end-to-end change with several reviewed parts, agree on the scope
before starting the final checks. Start one branch at the latest tested
`dev`. Record each source PR and full head SHA, resolve its review threads and
include every head in the integration history. A later branch may already
contain an earlier one. Check each inclusion with
`git merge-base --is-ancestor <source-sha> HEAD` and inspect the combined
diff. Revisit the list if a source changes, or if `dev` advances.

Run the tests for the combined behavior, including the path-specific jobs,
and publish one review guide with links back to the component decisions.
Update the integration branch alone if required. Leave the source branches
available for discussion. A merge commit preserves their ancestry. Decide
which original PRs are superseded only after verifying the result on `dev`.
Keep independent changes separate when they need different approval or
rollback decisions.

## Parallel browser checks

`W01 / Playwright core flows` keeps its required name. The synthetic audio
producer runs alongside the API tests. Once the fixture is ready, six
isolated jobs can run alongside W35. Each has its own Vite and signaling
ports on its runner.

| W01 job | What it exercises | Browsers |
| --- | --- | --- |
| `core-1` through `core-4` | One [Playwright shard](https://playwright.dev/docs/test-sharding) each, with the original file order within each shard | Chromium |
| `studio` | Hosted uploads, draft recovery, artist and listener, storage choices, Nearby and encrypted continuity | Chromium |
| `listening` | Playback, artwork, Product identity, Host qualification and sign-out | WebKit and Chromium |

The API tests remain required. The final browser check runs
[even when a prerequisite fails](https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/collaborating-on-repositories-with-code-quality-features/troubleshooting-required-status-checks).
It accepts only a successful fixture and successful browser matrix. Sibling
jobs finish if a shard fails. Open the failed job first. Its diagnostic
artifact, when present, is `playwright-failures-<suite>-<attempt>` for seven
days. Audio continuity uses the same results directory as the other Studio
checks. Treat test traces as private to the review.

Reproduce a shard from `web` with `npm run test:e2e -- --shard=1/4`, replacing
the index as needed. Run groups sequentially on a single machine to avoid
binding the same ports. After changing the split, compare the sorted case
lists from `--list --reporter=list` for the whole suite and the concatenated
shards, retaining duplicates. The profile-specific commands and environment
are in the [workflow](../../.github/workflows/dev-quality-gates.yml).
Parallelism trades repeated runner setup for shorter waits. Actual elapsed
time depends on runner availability and the slowest suite.

## Browser font isolation

The [interface styles](../../web/src/styles/lagon-identity.css) load Manrope
and Playfair Display from the repository. Local media, Socket.IO, WebRTC
and the audio assertions remain active. Keep the 30-second core test default
and zero automatic retries. Physical-device typography remains a release check.

## Codec prerequisites

The API codec tests, fixture generator, offline Bulletin prototype and
browser jobs use **Ubuntu 24.04**. The prototype and browser jobs call
[`use-ubuntu-mirror.sh`](../../scripts/ci/use-ubuntu-mirror.sh) on their
disposable runners. It copies the runner's signed Ubuntu source into an APT
source directory dedicated to the job. Preconfigured vendor feeds cannot block
installation of the Ubuntu packages needed by Playwright and PulseAudio.
The runner's Ubuntu suites, components, signing keys and repository signature
checks still apply.

The official HTTPS Ubuntu archive is preferred, with Ubuntu's security archive
as a fallback. [APT mirror transport](https://manpages.ubuntu.com/manpages/noble/man1/apt-transport-mirror.1.html)
tries the next endpoint when a file cannot be acquired.

The API tests and fixture generator use [`ensure-ffmpeg.sh`](../../scripts/ci/ensure-ffmpeg.sh)
to download the pinned x64 Linux FFmpeg release and verify its SHA-256 digest
before putting its binaries on the job's path.

APT acquisition uses IPv4, two retries and 20-second HTTP/HTTPS timeouts.
A continuous slow transfer can outlast the idle timeout. In both Dev Quality
Gates browser jobs, allow up to 30 minutes for the signed Ubuntu packages.
The locked [Playwright CLI](https://playwright.dev/docs/browsers#install-system-dependencies)
refreshes APT and installs dependencies for the engines in each group.
W35 retains Chromium, WebKit and Firefox. PulseAudio
uses that same package index. The engine download and headless audio startup
then have seven minutes each. Each FFmpeg setup has a separate five-minute budget
to download and extract the pinned release.

When setup fails, inspect the failed step before repeating the job. APT logs
show the package sizes and progress. Engine downloads use Playwright's own
distribution. Audio startup must report the virtual output. Each prerequisite
must succeed before playback tests can run. A setup failure provides no
evidence about the player.

## Compact AAC acceptance

Contributors can reproduce the local codec/transport gate without a wallet,
storage account, production key or live Bulletin endpoint. It is part of
`W35 / Adaptive streaming in three engines`, after the existing streaming and
Room-output suites. Use Node 22, FFmpeg with AAC encoding, and the lock-matched
Web and API dependencies. From the repository root:

```sh
npm ci --prefix services/api
npm ci --prefix web
cd services/api
DOTIFY_TEST_FFMPEG="$(command -v ffmpeg)" node --import tsx src/scripts/streamingFixture.test.ts ../../web/.data/streaming-fixture.json ../../web/.data/compact-streaming-fixture.json
cd ../../web
npx playwright install chromium webkit firefox
npx tsc --noEmit -p tsconfig.compact.json
npx playwright test --config playwright.compact.config.ts
```

W35 also runs [the offline Product request check](artist-funded-recordings.md#check-a-recording-request-against-the-product-sdk)
after installing both workspaces. It compares signed extensions, call
bytes and the resulting envelope with the recording writer for one
reviewed action. It cannot certify device limits or consent.

The first artifact retains the existing archive-free browser contract. The second
contains complete standard/compact graphs of that same public synthetic audio;
only its playback subset enters the Host browser fixture. Missing artifacts,
decoding failures, absent audio signal and unexpected external HTTP traffic
fail the gate. In CI, the independent fixture job generates both files. Among browser
jobs only W35 installs API dependencies to run its loopback fixture. Ordinary
Web/Product builds keep their existing dependency boundary.

The test servers bind only `127.0.0.1`: Vite Web `5293`, media API `5294`, Vite
Host mode `5295`. Run this configuration serially, without another process on
these ports. Its SDK responses and retained-key resolver are injected public
synthetic data, not the real Host bridge or key-delivery service. Fixture
scripts end in `.test.ts` or `.fixture.ts`. The production API build excludes both.
Do not publish the fixture server or copy these local settings into Fly/Netlify.

On macOS, the Chromium and WebKit guest audio checks in the streaming and
compact suites also use a [local STUN responder](../../web/e2e/fixtures/loopback-ice.ts).
It binds a temporary UDP port on `127.0.0.1` so the two peers on the same
machine can discover a route when host candidates fail. Audio still passes
through the browsers. The test measures the received signal and closes the
socket at teardown. Other platforms use the original host candidates alone.

Before interpreting a compact signal failure, inspect `sampleCapture()` in the
Playwright trace. Each poll pairs the normalized source, capture track, media
position and downstream probe in one browser call. A tone at the source with a
silent probe directs attention to capture. Silence at both points leaves the
cause open. A positive check requires the downstream probe to be running and
to detect the tone.
The control disables the live capture track, requires the source tone to
continue while the running probe loses it, then restores capture and requires
the tone again. Both cold pages require exactly one explicit load with a
source before Play. These observations use the generated tone only.

For a storage comparison failure, open `storage-first-play.json` in the
failed test’s results when the page is still available at teardown. It
keeps the first frame, the first frame with the source tone, the final
frame and the number of frames checked. Inspect the media and probe clocks
alongside the capture track and output events. Zero frames means the test
never sampled first playback. The same ten-second window and downstream
tone check apply to replica reads. Playback by the Room guest is measured
separately after the local tone is confirmed.

In the standard → compact → standard check, each selection uses a different
audio element. On replacement the previous capture track must end and the
normalization context must close. Inspect the selection step and `sourceOutput`
for the matching attach and retire events. Each new selection must decrypt
its own first segment and deliver the downstream tone. The fixture waits for
context closure to isolate the readings. It does not measure overlap, handoff
latency or adoption of a preloaded element in the live player.

The WebKit compatibility Room case first requires measured source PCM after an
explicit Play gesture and pauses the source before connecting the loopback
guest. This avoids starting every WebKit audio/RTC consumer against an unprimed
source. Chromium and Firefox retain their cold-capture path; pre-playing Firefox
before attaching RTC shifts its reported final duration. Every engine must
preserve Pause and media position during negotiation, then produce measured
source and guest signal after explicit Play. Both RMS thresholds and the strict
authenticated end-of-track check remain required; a moving clock or RTC counters
alone cannot pass the case.

The matrix's four intentional exclusions concern native HTTP-congestion cases
and WebKit progressive capture energy. PCM decoding at all three qualities and
compatibility guest-signal checks remain active on every engine/transport.
The [coverage and remaining gates](../reference/bulletin-compact-delivery.md#automated-codec-acceptance)
distinguish cold transport reopening from publication recovery and physical
device acceptance. Failure traces and filtered synthetic codec reports are
retained with the streaming job diagnostics.

### Hear a recovered Bulletin recording

Use the generated fixtures, ports and prerequisites above. From `web/`, run
`npx playwright test --config playwright.storage.config.ts --grep 'standard · recovered'`.
For the offline integrity checks run `npm run test:storage-model` in
`services/api/`.

Before listening on the loopback port, the test server captures the standard
recording, clears its source blocks and reopens every dependency against the
saved manifest checksum. A missing archive-only block also stops startup.
The server removes the temporary archive and checks the scope and playback
inventory against a separate load of the test catalogue. Each browser starts
with fresh readers over the restored bytes. A test reset cannot create an
archive or change its path.

The Web case requires a cold manifest from the local API. The simulated Host
must actually deliver it over its injected reader. Both require the synthetic
440 Hz tone downstream and again at a separate WebRTC receiver. Inspect
`bulletin-restored-listening` for these six cases across three engines.
The storage fixture requests a 48 kHz analysis context at the receiver.
It evaluates the actual sample rate and requires both the expected tone
and RMS above 0.01 in one frame within ten seconds. Every provider case
that reaches guest playback uses this same check. A previous frame cannot
qualify a new one. On failure, `storage-first-play.json` includes the capture after resuming, receiver
state, bounded signal readings and aggregate packet counters. The
strongest frequency bin is diagnostic only. No raw samples are saved.
The 48 provider comparisons still attach `storage-sample` separately.
The `capacity · recovered` case exercises replica recovery.

This rehearsal uses a public test key and a checksum made during capture.
A real recovery also requires [independent archive and key checks](bulletin-track-backup.md),
fresh chain observations and playback on separate devices.

### Listen while the writer's allowance has expired

Run the same storage comparison with `--grep 'standard · retained'`. The
fixture advances a single synthetic account past its authorization deadline.
An upload that was allowed now fails the quota check. Existing playback
blocks remain available in this example. The local key route must still
verify the complete release and the current Free policy. The browser has
no preloaded content key. One anonymous request must unlock the test tone
for the player and its loopback guest. Look for six `bulletin-retained-free`
attachments across Web and simulated Host.

The offline checks also reject a cookie, a bearer token, extra identity
fields, a changed release and a withdrawn Free policy. No real account or
recording is involved. A successful listen says nothing about the next
renewal or the remaining lifetime of a live block.

## Operations

Branch protection was enabled on 2026-09-20 after the backlog reconciliation PR
was opened. It applies to administrators, requires a pull request with every
conversation resolved, requires the eight checks above against an up-to-date
`dev`, and rejects force pushes and branch deletion. The repository currently
has one maintainer, so it requires no approving review; review comments and all
checks still have to resolve before merge.

Rollback is straightforward: remove the required checks from branch protection,
then revert the W01 workflow commit if the workflow itself is the blocker. Do
not disable branch protection as a way to hide baseline failures; record the
failing job and fix it in a scoped PR.

## Generated Bulletin backup transfer

The [generated restore procedure](bulletin-generated-restore-rehearsal.md) covers
the two-runner artifact workflow and local commands. It retains a complete public
fixture checkpoint, removes the source, then authenticates restored standard and
compact playback objects and refuses six inconsistent states per layout.
The API unit suite also checks the producer digest, safe paths, required empty
directories, bounded inputs, symlinks and destination preservation. The shared
fixture extraction keeps the existing 49 prepared-recovery scenarios in place.
The same workflow also builds two pinned historical API revisions with their own
lockfiles. Its [compiled-version comparison](bulletin-generated-restore-rehearsal.md#compare-compiled-historical-versions) checks advanced-journal recovery, stale-plan refusal, authenticated objects
and compatible queue restarts. It does not start the service/container entrypoint.
No generated harness is included in the production API build.

## Generated Bulletin resource envelope

The [resource procedure](bulletin-resource-envelope.md) owns profile limits,
reproduction and interpretation. Its separate workflow builds the existing API
and encoder images, generates 97/900-second inputs and exercises both layouts
inside fresh, bounded containers. It authenticates the archive input and playback
objects, checks cgroup/process observations and refuses OOM or failed ready state.
Only numeric generated reports are retained for seven days. Real hosted load,
service entrypoint and physical first-sound acceptance remain separate.
