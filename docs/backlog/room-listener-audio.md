# Mobile-host Room startup and listening continuity

## Changing tracks while opening a Room

For [#395](https://github.com/knzeng-e/dotify/issues/395), include a change
from the system media controls during startup. Before the creation request
leaves this device, changing the track cancels the pending opening and keeps
playback solo. Once sent, the opening owns a single visit. A new selection
needs permission to share in that Room even if the room code has yet to
arrive. Leaving or replacing the visit invalidates the pending result, including
when a later Room has the same code. A temporarily disconnected host can
resume the same visit.

Only a ready, unencrypted local source outside the pilot can go straight to
capture. Protected and policy-managed sources take the Room access path
even when their solo audio is already loaded. A paused track keeps its
position when sharing is allowed. A failed or timed-out change clears the
retired stream and credits.

On Web and Product, switch from a public recording to an authorized protected
one during admission. Check both orders of the Room confirmation and access
response. Confirm the selected track advances, the guest hears it and the
credits match. Deny a second selection and confirm the guest stops hearing the
old source, clears the previous credits and waits in the same Room. A later
allowed title should restore sound without a new invitation.

The [local browser scenario](../../web/e2e/room-creation.spec.ts) holds the
Room acknowledgement or the simulated key. Its playback clock and outgoing
title cannot establish audibility on another device. Keep device evidence
separate from the earlier startup checks below.

## Bounded Bulletin repeat check accepted, 2026-11-17

[The Eskapade baseline and repeat](implementation/evidence/bulletin-room-baseline-2026-11-17.md)
complete media preparation in 1.807 s then 0.842 s on delivered 0.1.88 / iOS Host
0.10.0 (20). Already-set Pause survives both handoffs; the owner confirms guest/
lock sound and visible artwork on both. The first journey includes owner-confirmed
track-end listening; the second report covers about 79 s of background boundary
observations. The bounded same-release reopening check passes. The
[subsequent #388 solo/Room change check](implementation/evidence/bulletin-track-change-artwork-2026-11-17.md)
also passes, with owner-confirmed guest sound and about 30 s of Room background
boundary observations. Broader #395/pilot criteria stay open. No extra unchanged
exercise or latency patch is selected from these positive results; cold/Host-cache
state and all-network reliability are not established.

The [17 November owner decision](implementation/listening-and-publication-readiness.md#bulletin-only-readiness-scope-2026-11-17)
limits active readiness work to Bulletin-backed releases. Ordinary IPFS startup
is excluded; the dated Adang Fobe reports below remain historical evidence.

## IPFS API cache delivered, 2026-11-16

[Both public API replicas](implementation/evidence/api-cache-rollout-2026-11-16.md)
now serve frozen `72e28eba` after #477. Exact registry/image/source, preserved
configuration and final health/readiness checks pass after sequential updates;
no rollback or other service change occurs. Clients stay 0.1.88. The subsequent
phone reports preserve a 60.178-s initial timeout, a 41.562-s same-context retry
and a later 29.114-s success. The retry reuses 60 client-side objects, which do
not prove API cache hits. Owner Pause/guest checks are OK; pre-response waits and
reliable first starts remain unresolved. Hosted memory and repeated/full-track
acceptance remain open under #395;
artwork stays separate under #388. The current catalogue confirms Adang Fobe is
the older IPFS path while the four other active releases use Bulletin. Next
measure an existing accessible Bulletin release; #477 and the Adang reports do
not establish Bulletin performance. Earlier entries retain their dated scope.

## IPFS rendition-cache correction candidate, 2026-11-16

[The bounded server cache correction](implementation/evidence/ipfs-rendition-cache-replay-2026-11-16.md)
keeps a 73-object small rendition reusable within the existing 16-MiB payload
cap by allowing 128 entries instead of 64. A controlled replay goes from 73
additional upstream reads to zero; cold first-pass work is unchanged. Current
catalogue admission, ciphertext/key boundaries and two-cold-read limit remain.
The public catalogue confirms Adang Fobe uses this reader, but does not identify
the phone's server cache state or establish a measured speedup. Review, full CI
and matching API delivery/hosted acceptance remain; clients stay 0.1.88 and
#395/#388 stay open.

## Transport-phase diagnostic delivered, 2026-11-15

[Web/Product 0.1.88](implementation/evidence/product-0.1.88-rollout-2026-11-15.md)
delivers #475 from frozen `4cbdb4f4`, based on tested dev `bbfaae56`. Complete
artifact/Web/retention/finalized-DotNS and unchanged custody/history checks pass.
The owner confirms one matching Wi-Fi opening (~34 s; trace 34.857 s), Pause,
guest/lock sound and artwork. Relay admission and pre-response HTTP work dominate;
no HTTP failure is observed. Network/server causes remain unseparated. A separate
27-s opening closes after inactivity before the protocol finishes and has no
matched report. No speedup or artwork correction is claimed; #395/#388 stay open
for latency/repeated listening and reliable artwork.

## Local transport-phase diagnostic candidate, 2026-11-15

[The read-phase diagnostic](implementation/evidence/room-read-phase-timings-2026-11-15.md)
separates settled relay, native, HTTP-header and body work in the existing local
support report. Unit, synthetic AAC/browser and build checks pass; transport
limits, access and playback behavior remain. This is not a speedup or deployment.
Web/Product stay 0.1.87. Review and matching delivery precede a phone phase
observation; #395 latency and #388 missing artwork remain open.

## Complete-read scheduling delivered, 2026-11-15

[Web/Product 0.1.87](implementation/evidence/product-0.1.87-rollout-2026-11-15.md)
delivers #473 from frozen `1d3ce028`, based on tested dev `54beb926`. Completed
reads free workers while earlier fragments wait; final assembly stays ordered
with unchanged access, concurrency and media limits. Independent delivery and
unchanged custody/history checks pass. The owner confirms one first opening
(~36 s; matching trace 36.955 s), respected Pause and audible guests through
phone lock. Preparation remains slow; different cache counts from 0.1.86 do not
establish a speedup or regression. The lock-screen cover is absent in this run
and stays open under #388. #395 stays open for latency/repeated listening.
Earlier checkpoints retain their historical scope.

## Complete-read scheduling candidate, 2026-11-15

[The bounded collector correction](implementation/evidence/room-preparation-read-scheduling-2026-11-15.md)
lets completed reads free a worker while an earlier fragment waits, then assembles
all authenticated parts in order. Controlled relay and real synthetic AAC checks
pass without more concurrency or a longer deadline. This is not deployed or a
measured phone speedup. Review and matching delivery/latency acceptance remain;
Web/Product stay 0.1.86 and #395 stays open.

## Queued-read correction delivered, 2026-11-14

[Web/Product 0.1.86](implementation/evidence/product-0.1.86-rollout-2026-11-14.md)
delivers #471 from frozen `61f4a452`, based on tested dev `fd56e16d`.
Exact-source CI, complete application/Web/retention/DotNS checks and unchanged
custody restart/history pass. Waiting Room reads can reuse ciphertext completed
by solo. The owner confirms one first opening (~29 s), respected Pause and audible
guests/short-lock behavior on iPhone 0.10.0 (20). The matching trace measures
33.153 s, with 16 cached / 57 HTTP objects; read work dominates. Repeated startup
and latency acceptance remain open; the earlier 99% failure is not diagnosed.
#395 stays open. Earlier checkpoints retain their historical scope.

## Queued-read reuse candidate, 2026-11-14

[The bounded client correction](implementation/evidence/queued-room-ciphertext-reuse-2026-11-14.md)
reproduces a Room request downloading ciphertext that solo completed while the
request waited for a relay slot. Rechecking the existing cache after admission
removes that duplicate without changing access, media deadlines, memory or
concurrency limits. Local unit, real synthetic AAC/browser and Web/Product build
checks pass. This is a request-count improvement, not a diagnosis of the missing
99% failure trace or physical startup acceptance. Matching delivery remains ahead.

## Free-track correction delivered, 2026-11-14

[Web/Product 0.1.85](implementation/evidence/product-0.1.85-rollout-2026-11-14.md) delivers #469 from frozen `02ae5b31`,
based on tested merged dev `26e3b595`. Exact-source CI, complete byte/retention/
finalized-DotNS readback and unchanged custody health/history pass. Managed
read-ahead, solo relay priority, bounded ciphertext reuse and clearer timeout
reporting are deployed. On Polkadot app 0.10.0 (20), the owner reports continuous
solo, but the first Room opening times out after about one minute at displayed
99%. A quick retry succeeds with Pause and guest/short-lock audio OK. Keep the
first failure separate from retry continuity. The received report completes in
2.14 seconds with no timeout; the owner confirms it is from another listen/session,
so it does not explain the first failure or measure its immediate retry.
Next: identify and reduce the remaining preparation bottleneck. #395 stays open. Earlier entries retain their dated scope.

## Free-track loading failure, 2026-11-14

The owner reports repeated solo stalls and unsuccessful Room preparation on
0.1.84 after the server update. The matched report shows successful free access
and slow segment delivery, not a wallet requirement. The
[diagnosis and client correction candidate](implementation/evidence/free-room-loading-2026-11-14.md)
keep the media deadline and authorization boundaries. Matching reviewed delivery
and cold/warm physical acceptance remain required; #395 stays open.

## Matching client delivery, 2026-11-14

[Web/Product 0.1.84](implementation/evidence/product-0.1.84-rollout-2026-11-14.md) delivers the explicit-Pause
correction with independent artifact/readback and unchanged custody checks.
The owner confirms Pause through preparation/unlock, audible resume at position
and guests during the requested short phone lock on Polkadot app 0.10.0 (20).
Broader continuity and startup latency remain open. Earlier entries retain their dated candidate state.

The owner has deferred the real recovery rehearsal until after the selected
product-readiness work. Follow [the product-first execution order](implementation/listening-and-publication-readiness.md#product-work-first):
#395 follows publication-latency engineering, without waiting for every deferred
#407 operational gate to close. Activation safety and physical listening remain
separate acceptance requirements; earlier dated entries retain their scope.

## Explicit Pause follow-up, 2026-11-13

The owner confirms 0.1.83 solo audio/control continuity during Room preparation
and audible Web/Desktop guests under the requested short phone lock. Pause does
not remain authoritative at Room opening; a second report describes intermittent
resume on unlock after native Pause. The [bounded correction](implementation/evidence/explicit-pause-authority-2026-11-13.md)
keeps current-track intent, records native pauses and rejects unsolicited play.
It is a code candidate, not a rollout or proof of the physical Host cause.
Repeated phone Pause/Room/lock acceptance and extended listening remain open.
Artwork is still unaccepted and tracked in #388; real recovery remains deferred.

## Solo-to-Room continuity candidate, 2026-11-13

The [separate preparation lifetime](../adr/0059-preserve-solo-during-room-preparation.md)
keeps the current mobile solo source usable while preparing its authenticated
Room-compatible replacement. Handoff captures the live position and respects a
Pause during the wait; cancellation or a stale result cannot create a Room.
Authorization and the total 60-second media budget remain. This improves the
waiting experience, not measured download latency. Matching delivery, repeated
full-length/locked-phone and audible guest acceptance remain open. Real independent
recovery is deferred at the owner's request; it does not block this product slice.
[Local validation](implementation/evidence/room-preparation-continuity-2026-11-13.md) records the exact source and test scope. Earlier dated checkpoints below retain their original scope.

## Offline measurement candidate, 2026-11-12

While #407 real recovery awaits destination coordination, a separate client
candidate prepares the [matched Room-start measurement](../how-to/measure-room-startup.md).
Export-local attempt numbers correlate selection, retries and native readiness;
read/authentication aggregates and compatibility assembly boundaries distinguish
where preparation time goes. About now offers explicit support copy after success
as well as failure, without automatic transmission. No latency improvement,
deployment or physical background acceptance is claimed. #407 remains the release
gate; #395 stays Next / In Progress pending comparable real-device reports and
a measured correction. See the [commit-bound local evidence](implementation/evidence/room-startup-diagnostics-2026-11-12.md).

## Native capture test correction, 2026-11-13

The [test-only follow-up](implementation/evidence/native-capture-fixture-2026-11-13.md)
aligns the synthetic capture tone with the encoder's 48-kHz sample rate and awaits
autoplay before the setup Pause. Independent loopback controls narrow the earlier
WebKit zero-RMS concern to a local fixture/interoperability limitation. Playback
code, output thresholds and frequency assertions stay unchanged. This does not
diagnose physical phone silence or artwork failures; matching delivery and actual
native/background listening remain acceptance gates.

## Current remaining scope, 2026-11-09

Guest sound is restored on the owner-tested path. #395 remains Next for
measured startup improvement and broader continuity, after #407. The approximately
55-second Adang Fobe start is one observation, not a latency budget or a repeated
benchmark. Use the [selected plan](implementation/listening-and-publication-readiness.md)
for phase reports and comparable repeated phone-host/Web/Desktop acceptance.
Do not restart the already delivered capture implementation from the old incident.

## Next implementation gate, 2026-11-08

The owner reports delivered 0.1.80 starts Adang Fobe without retry in approximately
55 seconds and guests hear sound. One approximate observation does not identify
the slow phase. After the new publication blocker #407, follow the
[measurement and execution plan](implementation/listening-and-publication-readiness.md):
local success/failure phase reports, comparable repeated starts, then a measured
correction. Keep #395 open; do not expand deadlines or claim all background paths.

Issue #395 · P1 · Production spine · Next · Work.

## Matching relay correction delivered, 2026-11-07

[Web/Product 0.1.80](implementation/evidence/product-0.1.80-rollout-2026-11-07.md) now deliver #404 with green exact-source/merged-dev CI and independent complete dependency/Web/DotNS readback. The owner confirms one matching 0.1.80 Adang Fobe Room preparation without retry in approximately 55 seconds and audible Web/Desktop guests. This accepts the reported successful path; startup latency remains too long and broader lifecycle stays open. The owner separately confirms 0.1.79 account connection and short-release sound on iPhone 0.10.0 (20), Runtime 0.26.0; the scoped used-domain comparison supports retaining the current SDK. Keep #395 open and copy the local support report if startup fails. No service or musical asset is changed.

## Relay-capacity follow-up candidate, 2026-11-07

The owner confirms 0.1.79 pause/resume, fresh close/reopen and Room → solo, but
Room startup still needs retries. The [client correction](implementation/evidence/room-preparation-relay-2026-11-07.md) addresses a reproduced four-read/two-download relay mismatch and makes bounded local audio diagnostics available at the failure. This is not a native phone diagnosis or deployment; keep startup acceptance open.

## Owner startup and short-lock acceptance, 2026-11-06

In the requested 0.1.78 Adang Fobe test, the owner confirms preparation without
retry and audible sound at host and guests during phone lock. The protocol asked
for Web/Desktop guests and 10–15 seconds locked; actual duration, app version,
network and per-guest results are not restated. This is positive physical evidence
for that startup/short-lock path, not full-song or extended background acceptance.
Explicit interruption recovery and artwork are not reported in this reply. See
[the dated record](implementation/evidence/product-0.1.78-rollout-2026-11-06.md#owner-startup-and-short-lock-acceptance--2026-11-06).

## Matching lifecycle delivery, 2026-11-06

[Web/Product 0.1.78](implementation/evidence/product-0.1.78-rollout-2026-11-06.md) deliver merged #400. Source CI and independent delivery/complete canonical application retention pass. The owner confirms preparation without retry and host/guest sound through the requested short phone-lock test. Extended background/cold-start and explicit recovery under an actual interruption remain separate checks. The bounded one-off app dependency renewals do not activate general conservation. Keep #395 open; the previous foreground result is not background acceptance.

## Matching delivery, 2026-11-06

[Web/Product 0.1.77](implementation/evidence/product-0.1.77-rollout-2026-11-06.md) deliver merged #399: bounded four-object reads, verified preparation progress and a complete AAC index. Source CI and independent delivery checks pass. The owner confirms eventual full-length phone-host sound at both guest types, but startup remains slow with intermittent errors/retries, and locking the phone silences host and guests until unlock. Keep #395 open for reliable startup and lifecycle/background delivery. Earlier dated results below retain their original scope.

The owner reports that a mobile host hears local music but Desktop/Web guests
receive silence, including with the phone unlocked and app foregrounded. Hosting
from Web/Desktop works for receivers on all three surfaces. This is not yet
attributed to 0.1.75 or to Bulletin. Successful peer negotiation is insufficient
proof of audible delivery.

Trace real source capture, normalization and WebRTC sender energy before changing
receiver behavior. Add deterministic received-energy tests rather than relying
on live tracks alone. Preserve host-only source/key access, pause/mute ownership,
source retirement and fail-closed access interruption. Never request microphone
permission as an incidental music-capture workaround.

Physical mobile Host to Web/Desktop acceptance remains required after matching
rollout. No service restart, musical upload, signing or allowance is authorized
by this implementation ticket.

## Full-length preparation follow-up, 2026-11-05

The owner confirms 0.1.76 reaches Web/Desktop guests on the eight-second release,
but **Adang Fobe** (4 min 43) plays solo and stalls when opening a mobile-hosted
Room, eventually showing audio-unavailable. [The bounded preparation correction](implementation/evidence/room-full-length-preparation-2026-11-05.md)
addresses serial complete-rendition reads under the existing 60-second startup
budget. Keep #395 open for matching full-length and lifecycle acceptance; the
short excerpt does not certify those paths. No musical upload or deployment is
included in this follow-up.

## Candidate design

### Recognizable guest sound on Linux WebKit

The W35 Room check uses the repository's synthetic fixture. After pause and
resume the guest must hear the known tone and exceed RMS 0.01 in the same
decoded frame. Received packets and high energy alone can also describe
noise. Run `npx playwright test --config playwright.compact.config.ts --grep
"compact compatibility AAC reaches"` from `web` with the W35 fixtures
generated by `services/api/src/scripts/streamingFixture.test.ts`.

On Linux WebKit, keep only the outgoing Web Audio destination in mono.
Use the same destination for the silent placeholder, normalized output and
fallback capture. The listener on the host keeps the original playback mix.
A downmix can lose stereo separation and cancel out-of-phase material.
This is a compatibility measure for a specific browser family. The
[Web Audio producer](https://github.com/WebKit/WebKit/blob/d8fa5ad85d476be6d60c96ace769a2c9293bc2a8/Source/WebCore/Modules/webaudio/MediaStreamAudioSourceGStreamer.cpp)
and [RTC sender](https://github.com/WebKit/WebKit/blob/d8fa5ad85d476be6d60c96ace769a2c9293bc2a8/Source/WebCore/platform/mediastream/libwebrtc/gstreamer/RealtimeOutgoingAudioSourceLibWebRTC.cpp)
in the [pinned engine](https://github.com/microsoft/playwright/blob/v1.61.1/browser_patches/webkit/UPSTREAM_CONFIG.sh)
suggest a channel layout issue. Recheck the guest tone and stereo output
on browser upgrades before removing the adaptation. A passing loopback
check still leaves physical speaker and real Product Host acceptance open.

### Managed AAC capture

Managed-only AAC readers now prepare the authenticated 96 kb/s compatibility
Blob **when explicitly opening a room or selecting the room's next track**.
Solo playback remains progressive; standard MediaSource readers keep their
existing room path. A currently playing managed source must be prepared again
before becoming a host, preserving its current position through the existing
audio-continuation mechanism; standby identity includes capture intent so a solo
managed element cannot be adopted accidentally. First room preparation requests
`room_host` key purpose, even before a signaling emitter exists. Successful unlock restoration retains room
capture intent instead of reverting to managed streaming.

This targets [WebKit #266922](https://bugs.webkit.org/show_bug.cgi?id=266922):
MediaSource can play natively without delivering samples through
MediaElementAudioSourceNode. It is a diagnosis consistent with the owner report,
not yet a measured root cause on that phone. No microphone, new relay, clear
public URL, archive/master read or guest key request is introduced.

The compatibility reader authenticates the same manifest, identity, gain and
every segment before exposing a local URL. Existing cancellation, source
retirement, wallet/access invalidation and the 40 MiB clear-buffer cap apply.
The tradeoff is waiting for the full 96 kb/s rendition before mobile hosting,
with bounded extra memory; it does not promise progressive start for that path.

## Evidence and remaining acceptance

Local: 1,088 unit tests, frontend build/lint; authenticated AAC parsing and denial
checks on Chromium/WebKit, plus WebKit managed-only AAC Blob → normalization →
real WebRTC received-energy measurement. Chromium exercises real normalized
media in two room contexts, pause/local mute and source retirement. The AAC
managed test targets WebKit; simulating a nonexistent managed capability in
Chromium is not a supported acceptance target. PCM-only WebKit probes did not
provide a reliable signal and are not claimed as mobile AAC evidence.

After matching rollout: mobile host **foreground/unlocked first**, Web/Desktop
guests, existing protected release, explicit start, pause/resume, next, guest
local mute and disconnect. Then test background separately. Require sound at the
guest, not merely connected peers or advancing clocks. #395 remains open until
that acceptance; deployment/signing is separate from code review.

Review follow-up: a real media-clock regression verifies same-track re-preparation
retains position, while opening a different track still starts normally.


## Physical foreground result, 2026-11-05

After [Web/Product 0.1.76 delivery](implementation/evidence/product-0.1.76-rollout-2026-11-05.md),
the owner confirms **“Web : oui, Desktop : oui.”** for the requested foreground
phone-host test with the existing eight-second release. Both guest types hear
the music. The app version was not restated. This accepts that reported path;
physical pause/resume/Next, guest mute/disconnect/recovery and background hosting
remain separate checks. Keep #395 open for that remaining lifecycle acceptance.

## Full-length foreground result and background failure, 2026-11-06

The owner reports eventual sound with **Adang Fobe** on two tests and confirms
Web/Desktop guests hear it. Startup still takes a long time after Room opening,
sometimes shows audio-slow/unavailable, and required repeated retries. Locking
the phone silences both host and guests; unlocking restores sound. Background
clock advancement is reported, not independently measured. See the
[matching delivery feedback](implementation/evidence/product-0.1.77-rollout-2026-11-06.md#owner-full-length-feedback-2026-11-06).

Next diagnosis must separate authenticated download, local media readiness and
capture/context activation. Record per-attempt timings and context/session state,
media/context clocks and outgoing energy across lock/unlock. Do not infer
readiness from Room visibility or connected peers, treat foreground success as
background acceptance, or weaken access/deadlines to hide failure. #395 stays open.

## Startup and device-interruption candidate, 2026-11-06

The owner confirms eventual full-length foreground Web/Desktop sound in 0.1.77,
but long delays/errors/retries persist, and phone lock silences host and guests.
The [next client slice](implementation/evidence/room-host-lifecycle-2026-11-06.md)
refuses room creation after failed/superseded preparation, distinguishes complete
compatibility preparation in timing evidence, requests native playback policy
where supported, and pauses at position with explicit recovery if the shared
output is interrupted. A bounded local context/media-clock snapshot supports
native diagnosis. It does not promise uninterrupted locked hosting or identify
every slow request; #395 stays open for matching rollout/device evidence.


## Close/reopen continuity candidate, 2026-11-07

The owner confirms 0.1.78 preparation succeeds without retry and host/guests remain audible during a short phone lock. A separate report concerns silent advancing playback after closing the player, chiefly on phone. The candidate retires dismissed output and removes cross-visit checkpoints; confirmed host Room exit can retain the same local source and pause state. Physical close/reopen acceptance remains open; the prior lock observation does not prove this new path.
See [design and validation](implementation/evidence/listening-session-continuity-2026-11-07.md). No deployment is part of this change.


## Matching delivery, 2026-11-07

[Web/Product and signaling 0.1.79](implementation/evidence/product-0.1.79-rollout-2026-11-07.md) now deliver the reviewed candidate from `c656992c`, with both source CIs and independent readback green. Room exit/source-lifecycle and multiline chat behavior, plus the simplified system badge, still require matching physical phone acceptance. The deployment record preserves exact bounded writes, one-off retention, service restart and rollback boundaries; this issue remains open.


## 0.1.79 phone lifecycle acceptance and startup follow-up, 2026-11-07

The owner confirms audible pause/resume, close/reopen at the beginning, and
confirmed host Room → solo continuity in the requested Adang Fobe protocol.
However, Room startup required two or three attempts with audio-slow errors.
A follow-up screenshot shows 0:00 / 0:00 and the same failure in solo after an
attempted Room; direct solo startup failure is not established. Preserve these
partial successes and keep startup reliability open. See the [delivery feedback](implementation/evidence/product-0.1.79-rollout-2026-11-07.md#owner-feedback--2026-11-07).
