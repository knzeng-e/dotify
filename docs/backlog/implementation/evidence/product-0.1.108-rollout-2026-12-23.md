# Lagon on Web and Product 0.1.108

Delivery verified on December 23, 2026 for
[source 84ec843c](https://github.com/knzeng-e/dotify/commit/84ec843cc975cf491cca7db5da1c108e0af3d32c),
prepared in [#560](https://github.com/knzeng-e/dotify/pull/560).
The release includes the listening and access changes in
[#558](https://github.com/knzeng-e/dotify/pull/558) and the Lagon experience in
[#559](https://github.com/knzeng-e/dotify/pull/559).

## What people can try

Open [Music](https://muzinga.netlify.app), save a song from the player or
while listening together and return to the conversation. The corresponding
Product is available at `dotify-test01.dot` on Products DevNet.
The [two-browser demonstration](lagon-le-fil-2026-12-22.md) describes the
listening path rehearsed before delivery.

## What was checked

| Target | Independent readback |
| --- | --- |
| Web | All 27 published files matched the build. The direct navigation fallback served the app. |
| Product | The DotNS read at finalized Asset Hub block 17,383,479 resolved the published package. All 79 served files matched the local files, including 78 checked against the frozen build. Verification covered 112 CAR blocks and 21 outer blocks. Readback completed at 03:43 UTC. |
| Services | The post-delivery check reported the API ready, the Web origin allowed and signaling available. |

The owner subsequently reported trying the release on iPhone, Web and
Desktop. This is qualitative feedback. It leaves device-specific payment,
playback and recovery checks in the [pilot plan](../../../operations/pilot-release-plan.md) open.

The [Studio, wallet, gestures and live invitation review](lagon-studio-and-rooms-2026-12-23.md)
covers a later candidate. Its room previews and signaling changes were outside
this delivery.
