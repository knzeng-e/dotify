# Studio 0.1.107 public-asset reservation rollout — 22 December 2026

The owner approved coordinated delivery of merged #556 from dev
`d48655155f36f3d77f1493850de5bf6a9e9f3e1e`. The
[public-asset diagnosis](studio-public-asset-capacity-2026-12-22.md) records the
full-length draft's completed audio and the original cover's fixed-budget
refusal. The delivery extends measured admission to cover and metadata. The
artist and device acceptance criteria in [#523](../../studio-publication-capacity.md)
remain open.

## Candidate and finalized quota

The merged tree `2aac3b8d573d8afadfce74c1b3d9fc1d6047a348` matches the green PR
head `43d6b3269e1ce7a49899417ce2d32b77c56da61d`. All 23 applicable PR checks
passed, including the Chromium core suite following its fixture stabilization.
The [merged unsigned Product validation](https://github.com/knzeng-e/dotify/actions/runs/51012505459),
[merged quality gates](https://github.com/knzeng-e/dotify/actions/runs/51012150251),
resource envelope and backup restore passed. Local merged API typecheck/build,
normal Web production and frozen Product builds, production environment smoke,
six DevNet endpoints and live Host Remote Config alignment passed. The owner
approved delivery using the available Product pool grant. The unsigned
simulation of the candidate estimated 10 operations and 1,976,006 incremental
bytes, or 22 operations and 11,143,544 bytes for a full store including the
root and icon.

At finalized Bulletin block 2,183,693 the musical quota had sufficient headroom
for the measured cover and a second base allowance. Both writer authorizations
were live. The grant counters were read without a signer.

| Account         | Remaining operations | Store bytes | Renewal bytes | Nonce | Expiry block |
| --------------- | -------------------: | ----------: | ------------: | ----: | -----------: |
| Musical custody |                2,999 | 665,715,485 |   690,000,000 |  2621 |    2,257,960 |
| Product pool    |                   23 |  15,210,459 |    33,554,432 |  5624 |    2,365,103 |

## Custody and Web activation

Fly build-only pushed the tag `product-0107-d4865515` resolving to
`registry.fly.io/dotify-api@sha256:74bc67a08fcbe0d4b3b24c78ffd669df4a744b9f971c33b0469a53f769f38249`.
The previous image remains
`registry.fly.io/dotify-api@sha256:4305d4e8253bd675cbbdbd114436835ad6b2399e42aba4168c9e5e885f29bf14`.
The volume snapshot `vs_NXXm2MqeY3YqUoz3nGZ2Npnp` of `vol_r1jegd60k7y92o3r`
completed at 09:35:12 UTC. Custody `e82d13d0c61238` was stopped, replaced in
place and restarted. The v6 profile, v4 admission, queue, owner and ready
inventory digests match before and after the image switch. The writer has one
claim, a ready audio graph with 151 confirmed blocks and no pending intents or
active job. Canonical retention checks passed before and after maintenance
in 15,977 ms and 16,260 ms respectively. The nonce remains 2621.

Both edges `801939c6315568` and `890e31c60749e8` were updated sequentially with
peer readiness. All three machines report the new commit and readiness 200.
Their stable configuration fingerprints and volume mapping match before/after.
The existing catalogue contains one release and two artists, matching the prior
records, and is fresh at lag two. Encoder and signaling were retained.

A read-only projection using the deployed compiled service at finalized block
2,183,737 checked the measured 631,528-byte, ten-block cover and a second
base release. The whole currently admitted release including the prior renewal
floor requires 2,890 operations, 1,745,640 store bytes and 684,715,507 renewal
bytes. The additional base-release check passed. The admission remains v4
until the first actual enlarged public part is reserved.

The existing Netlify site `muzinga` received the exact normal production build
([deploy 6b2a45145483166f29b06244](https://app.netlify.com/projects/muzinga/deploys/6b2a45145483166f29b06244)).
All 27 public files match the local artifact (3,485,817 bytes), including the
source marker, and the SPA fallback matches its index. The earlier
[0.1.106 deployment](https://app.netlify.com/projects/muzinga/deploys/6b29f833aa57e652995aed4e)
remains available for rollback.

## Product publication

The existing verified 0.1.106 CAR was used in the unsigned simulation and its
SHA-256 `f012ccf325660940a8cf66b991d759467b50020b8ef9c463112eb3035e17a34a`
matched. Both names remained on the previous artifact before signature. The
owner supplied the signer through a masked local prompt and one-use FIFO; its
address matched both finalized owner records. The Product pool was rechecked
at finalized block 2,183,750. The signer process exited and the prompt and FIFO
were removed after publication. The 21 storage blocks passed finalized readback
and the existing icon was reused.

| Write                                         | Transaction hash                                                     |
| --------------------------------------------- | -------------------------------------------------------------------- |
| Bulletin phase A                              | `0xc894513b8657f3f2166c7c3b178dd019ceabee285c6ef2584f61a1052dd9d410` |
| Bulletin phase B and root                     | `0x85fa932269d3000b504fd2ebcab6ae7adebcaf7afccf30a85cebce32db633584` |
| Root name contenthash                         | `0xfdbdbc097e4ab658719e897a9275de963b668e96df35f9d8eb02733a23309f02` |
| App name atomic contenthash/executable record | `0x92b4ca98c1e919b402884b14848a362c81ff1b2b634b1672bfd388a762579259` |

At finalized Bulletin block 2,183,777
(`0x6f8b956dcd2d9d8e5116c35244848d3813cc78cec0c4090d3705662428afe6fa`),
the Product pool nonce advanced from 5624 to 5634. Its remaining quota decreased
from 23 to 13 operations and from 15,210,459 to 13,234,453 store bytes. The
observed delta of **10 operations / 1,976,006 bytes** matches the incremental
estimate. Renewal bytes and expiration remain unchanged. The musical writer
remains at nonce 2621, with 2,999 operations, 665,715,485 store bytes and
690,000,000 renewal bytes. No quota addition was needed for this delivery.

The independent Product readback at finalized Asset Hub block 17,351,796
(`0x47c8a3ec3e2e60708c8880d84a0b503d774e186906eb73b383abfb2d773be8d6`)
found both names resolving to the same storage CID and executable version
`[0,1,107]`. All 21 outer blocks and 112 CAR blocks were verified and all 79
local files matched the public artifact, with the exact source SHA and tracked
icon bytes. The readback completed at 09:43:18 UTC.

| Artifact           | Verified identity                                                  |
| ------------------ | ------------------------------------------------------------------ |
| Storage CID        | `bafybeihxndy55fdj4xxvwrwr2pkzicc4dksnamdrggty4otvs76gnuabbe`      |
| Site directory CID | `bafybeicx5mlnqnm7d7ldlmycuhg5b2cyo674tfhg3pnbyxommxvvtcgwc4`      |
| Icon CID           | `bafk2bzaceb5a24aw46nbagjxrbygn5vw5r4m5hncqwoyf3lcxz2pehhwljc4k`   |
| CAR size           | 11,114,356 bytes                                                   |
| CAR SHA-256        | `d2c6421df507aa83cd5080fc95f888287b26b0c2bd5a4f881af8558207feb498` |
| Rollback artifact  | [Product 0.1.106](studio-0.1.106-recovery-rollout-2026-12-22.md)   |

## Artist and device acceptance

The owner should confirm the displayed 0.1.107 version and Host runtime,
resume the same draft with original source files, approve the release in their
artist wallet, and verify catalogue visibility and audible solo/Room playback.
A second verified owner still needs a real publication. Once an enlarged public
part reservation is committed, retain v5-compatible custody and recovery code
or suspend publication during rollback. The live checks above are delivery
and preflight evidence for the original draft.
