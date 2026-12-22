# Studio 0.1.106 prepared audio recovery rollout — 22 December 2026

The owner approved coordinated delivery of merged #554 from dev
`9b171132ecc2c4c64b8a6de93eadd66b106492df` and the bounded musical quota
addition. The 0.1.106 custody, two API replicas, hosted Web and Product clients now
serve the exact source. The failed registered-artist draft remains intact.
[The preceding diagnosis](studio-prepared-audio-capacity-2026-12-22.md) explains
why the initial allowance was inadequate. [#523](../../studio-publication-capacity.md)
remains open for actual artist/device acceptance.

## Candidate and finalized quota

The merged tree `04c3d6bec1935960da4b562e03f0ad61e8f77589` matches the green
PR head `0ffc5de337f5b3575d4b7e7dde32cc8c12cc0ab4`. All required PR checks
passed. The [merged unsigned Product validation](https://github.com/knzeng-e/dotify/actions/runs/50968627060)
passed. The merged quality gates and resource envelope were still running at
the server activation checkpoint. Local merged API typecheck/build,
normal Web production and frozen Product builds, production environment smoke,
six DevNet endpoints and live Host Remote Config alignment passed. The owner
approved the bounded Product pool envelope of 22 operations and 12,000,000 bytes.

The owner separately approved an addition of 100 operations and 20,000,000
bytes to musical account `5DnPdzxJWgfFuh1VYzpvz2TzU8BhPzfGKSzsDhGEkhvXEdca`
from the documented public Products Devnet authorizer `//Eve`. The runtime
metadata at finalized block 2,180,404 confirmed that an unexpired
`authorize_account` grant adds quota and preserves usage and expiration.
The exact extrinsic finalized at Bulletin block 2,180,414
(`0x91f3cc8735de6d39fa37b60c5f6561e6136eb9b458477ffd4c767560d1bafeaa`),
transaction `0xd3f2acc99cbc893b6c732e64ecf80836029cacd8f12fff25b475ff940746671d`.
Independent `AccountAuthorized` and system success events match the recipient
and amounts. The CLI returned a nonzero status after inclusion. Independent
finalized checks established success and no second extrinsic was submitted.
The authorizer debit matched the exact addition.

| Musical writer | Before | After |
| --- | ---: | ---: |
| Available operations | 3,050 | 3,150 |
| Available store bytes | 670,000,000 | 690,000,000 |
| Available renewal bytes | 670,000,000 | 690,000,000 |
| Expiration block | 2,257,960 | 2,257,960 |
| Nonce | 2470 | 2470 |

## Custody and Web activation

Fly build-only pushed the image tagged `product-0106-9b171132`, resolving to
`registry.fly.io/dotify-api@sha256:4305d4e8253bd675cbbdbd114436835ad6b2399e42aba4168c9e5e885f29bf14`.
The previous image remains `registry.fly.io/dotify-api@sha256:2d70b9c75a22665cfb8c4a440af8c1ed62391f44569c8756aeb13d9ec3a8ffd8`.
The dependency lock and Node base are unchanged. Existing dependency audit
findings remain tracked in the [0.1.105 rollout](studio-0.1.105-server-rollout-2026-12-22.md).

The same v6 profile, original claim and encrypted prepared graph were
independently checked before maintenance. Fly snapshot
`vs_lAApRB17VDV1i9emJ848j6DL` of volume `vol_r1jegd60k7y92o3r` completed at
04:06:42 UTC. No active writer, inventory or pending intent was present.
Custody `e82d13d0c61238` was stopped, replaced in place and restarted. The
private prepared identity digest, graph counts, queue job and scope/owner
binding matched before and after restart. Profile digest
`4b2fcd44c38981d7097835e900f5a01473acaf59829ae8fd583a9062418ef529`
and v1 admission digest
`7608fe05b075b2b805aa333f9ec459ba0a3c99380c981ba59c2b13ec63d1d520`
remain unchanged. The new code upgrades the ledger only after an admitted
larger graph passes the finalized quota check. The failed draft has not yet
been retried and no storage intent or musical transaction has been produced.

Both edges `801939c6315568` and `890e31c60749e8` were updated sequentially with
peer readiness. All three machines report the new commit and readiness 200.
Stable configuration fingerprints, mount, keys and retained obligations match
before/after. Encoder and signaling were retained. Public catalogue records
match the 0.1.105 checkpoint with one release and two artists, fresh at lag two.

Using the deployed compiled service, a read-only projection of the retained
audio graph and finalized quota at block 2,180,473 passed both the prepared
reservation check and an additional base-release check. The proposed existing
claim requires 3,041 operations, 25,660,771 store bytes and 684,346,123 renewal
bytes, including the prior 2,707-operation / 658,685,352-byte reserve. Adding
one additional base allowance requires 3,117 operations and 685,722,379 renewal
bytes, within the authorized quota. No ledger change was made by this projection.

The existing Netlify site `muzinga` received the exact normal production build
([deploy 6b29f833aa57e652995aed4e](https://app.netlify.com/projects/muzinga/deploys/6b29f833aa57e652995aed4e)).
All 27 public files match the local artifact (3,485,817 bytes), including the
source marker, and the SPA fallback matches the index. The earlier
[0.1.105 deployment](https://app.netlify.com/projects/muzinga/deploys/6b29c890468b3842af918b7f)
remains available for rollback.

## Product publication

The prior 0.1.105 CAR was fetched and verified against its retained SHA-256
`cfeb3fc72472fdd46abab50c116b2ff3b91561801133292064c81123d195fd35`.
The unsigned merged 0.1.106 simulation estimated 10 operations and 1,976,006
incremental bytes, or 22 operations and 11,143,544 bytes for a full store with
root and icon. The separately authorized public Product pool had 33 remaining
operations and 17,186,465 store bytes at preflight. Both names still point to
the previous reviewed Product artifact at the signer preflight.

The owner supplied the DotNS signer through a masked local prompt and one-use
private FIFO. The signer matched both finalized owner records and the exact
prior storage CID. The Product pool was rechecked at block 2,180,588 before
signing. The signer process exited and the prompt script and FIFO were removed.
The already-finalized icon was reused. The two storage phases and DotNS writes
finalized successfully.

| Write | Transaction hash |
| --- | --- |
| Bulletin phase A | `0x6b909bce3d87760e0e949b228e1c434a161bc7c6fe1c008e8eccadec95eda130` |
| Bulletin phase B and root | `0x5ef3a6e35e988713d4185b9091a1d3192062ed0da80ffa0947a8e935db6ab5f7` |
| Root name contenthash | `0x224f067390f6cf22bc5379a9428ce460b4e3e2a2544bdd4edc99d5d2fa9a633f` |
| App name atomic contenthash/executable record | `0xb8f45ee8c752733903865e9162776516803c8f7718c44b0053ffd26ebcd92860` |

At finalized Bulletin block 2,180,610
(`0xa402a0c58f16ec665ec3f6cadc735d9e71d6a9a4175eb87f3eb140cfef3ef401`),
the Product pool nonce advanced from 5614 to 5624. Its remaining quota decreased
from 33 to 23 operations and from 17,186,465 to 15,210,459 store bytes. The
observed delta of **10 operations / 1,976,006 bytes** matches the incremental
estimate. Renewal bytes and expiration remain unchanged. The musical writer
remains at nonce 2470 with 3,150 operations and 690,000,000 bytes available.

The independent Product readback at finalized Asset Hub block 17,342,384
(`0xf42ce835d3db950ef0dfdb7f6880447ae7b6aa66ec16168393bf6c36afa14574`)
found both names resolving to the same storage CID and executable version
`[0,1,106]`. All 21 outer blocks and 112 CAR blocks were verified and all 79
local files matched the public artifact, with the exact source SHA and tracked
icon bytes. The readback completed at 04:25:56 UTC.

| Artifact | Verified identity |
| --- | --- |
| Storage CID | `bafybeie3rpgpgreme5g2qodtnjznv7dnyqnqszzbtjumjws2tzeib7ibse` |
| Site directory CID | `bafybeidx32dwu562na6b2cqj2rlzisxrgw7mtzzk2zy6ju4zkbhninddyu` |
| Icon CID | `bafk2bzaceb5a24aw46nbagjxrbygn5vw5r4m5hncqwoyf3lcxz2pehhwljc4k` |
| CAR size | 11,114,356 bytes |
| CAR SHA-256 | `f012ccf325660940a8cf66b991d759467b50020b8ef9c463112eb3035e17a34a` |
| Rollback artifact | [Product 0.1.105](studio-0.1.105-server-rollout-2026-12-22.md) |

## Artist and device acceptance

The owner should confirm the displayed 0.1.106 version and Host runtime,
resume exactly the existing draft with its original owner, approve the release
in their artist wallet, and verify catalogue visibility and audible solo/Room
playback on a named device. A second verified owner still needs a real
publication. No artist wallet registration was performed during this
coordinated rollout. The above quota and preserved-state snapshots describe
the activation, before the artist's actual retry.
