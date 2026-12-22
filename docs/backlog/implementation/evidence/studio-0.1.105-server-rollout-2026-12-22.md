# Studio 0.1.105 coordinated rollout — 22 December 2026

Web, Product, custody and both API replicas now serve merged dev
`be2bcc43919b2f67b0e5cf5fd2b1b40811f8c9f7` ([#552](https://github.com/knzeng-e/dotify/pull/552)).
The #551 owner-level Studio admission behavior is active server-side. The
coordinated delivery was independently verified under
[#523](../../studio-publication-capacity.md). Real artist/device acceptance remains open.

## Candidate and approved scope

The merged tree `bdb17b46fb6a4a4cb9089f8b0d4b6d1bf471b2e0` matches the PR head
`abe5cf36bf5140061a35ce12241d91ed2465e8dc`; every required PR check passed.
The [merged unsigned Product validation](https://github.com/knzeng-e/dotify/actions/runs/50934420356)
completed successfully, as did the [merged dev quality gates](https://github.com/knzeng-e/dotify/actions/runs/50934067463).
Local merged API typecheck/build, production Web and frozen Product builds,
production-environment and six DevNet endpoint smoke
checks passed, including live Host Remote Config alignment. The owner approved
coordinated maintenance and the client release with a bounded Product pool
upload of up to 22 operations and 12,000,000 bytes.

The API image was built from the clean merged worktree with the tracked
non-root Dockerfile and pinned Node base. Fly build-only pushed the tag
`product-0105-be2bcc43`, resolving to
`registry.fly.io/dotify-api@sha256:2d70b9c75a22665cfb8c4a440af8c1ed62391f44569c8756aeb13d9ec3a8ffd8`.
The previous image remains `registry.fly.io/dotify-api@sha256:2aeca2faf3a8586692d256ca712512dae0f658ef3de70eb4fa16720f76e93284`.
An online npm audit reported three advisories across semver, viem and ws.
The dependency lock, package manifest and Dockerfile are identical to the
previous deployed source `f4eef12d50214937ac45bae209d35cbfbf9ca57d`. The two
underlying denial-of-service advisories are [GHSA-rfgr-cjwv-66j6](https://github.com/advisories/GHSA-rfgr-cjwv-66j6)
and [GHSA-37g9-w4hg-h9qr](https://github.com/advisories/GHSA-37g9-w4hg-h9qr).
Address them in a reviewed dependency update; this rollout preserves the exact
validated source.

## Quota and durable custody

The owner added 2,850 operations and 565,142,400 bytes to the active musical
writer authorization. Independent finalized readback at block 2,177,314
(`0x1ed6bb72219fe40dfa1d0d3e1febc30572264e51cdf7c130b1d6f66e9dd68f67`)
confirmed 3,050 unused operations and 670,000,000 bytes per counter, expiration
2,257,960 and nonce 2470. A further pre-stop read at block 2,178,235 confirmed
these counters and nonce were unchanged. The retained reserve is still
2,707 operations and 658,685,352 renewal bytes.

The existing v6 profile, queue and account binding were validated under UID
1000 using the deployed compiled service. Profile digest
`4b2fcd44c38981d7097835e900f5a01473acaf59829ae8fd583a9062418ef529`
and admission digest `7608fe05b075b2b805aa333f9ec459ba0a3c99380c981ba59c2b13ec63d1d520`
matched before and after the image change. One durable claim, zero extensions,
zero inventories, empty queue, inactive job and no writer lock or pending intent
were observed. No content hash, key, seed or source audio left custody.

Fly snapshot `vs_8YYNGgL1a8aLuoAxZRBgVX1` of existing mounted volume
`vol_r1jegd60k7y92o3r` completed at 00:25:41 UTC. The sole custody machine
`e82d13d0c61238` was stopped, replaced in place and started on the new image.
The same mount and stable configuration fingerprints were retained. Both edge
machines `801939c6315568` and `890e31c60749e8` were updated sequentially after
positive readiness on the peer. All three report the merged commit and
readiness 200. No secret, profile, volume, encoder or signal change was made.
Both public API version and readiness pass. The public catalogue still contains
identical records for one release and two artists, fresh at block lag two.
The custody nonce and admission history remain intact. No musical store,
renewal or exact extension was performed by the deployment.

## Product publication

The prior 0.1.104 public Product CAR was fetched and verified against its
retained SHA-256 `046f3c52cbc6809d13d09a79dc74f2facb4e57903e5a891a8070ef7d8a3a3024`.
The merged 0.1.105 offline simulation estimated 11 operations and 2,315,648
bytes with incremental reuse, 22 operations and 11,143,411 bytes including
all blocks, root and icon without reuse. The distinct public Product pool had
44 operations and 19,502,113 store bytes at block 2,178,287. Both DotNS names
continued to resolve to the 0.1.104 storage CID at the owner preflight.

The owner supplied the DotNS signer through a masked local prompt and one-use
private FIFO. The signer matched both finalized owner records and the exact
prior storage CID. The Product pool was rechecked at block 2,178,420 before
signing. The signer process exited and the FIFO and prompt script were removed.
The icon was already finalized and was reused. The two storage phases and
DotNS writes finalized successfully.

| Write | Transaction hash |
| --- | --- |
| Bulletin phase A | `0x29a2e9236b79b6c359bdd7dc00f82c6b1b5bd7f9012ef0d97db53cbea7508575` |
| Bulletin phase B and root | `0x54096ac2a6316fa2ef9d53179f5f5a238e6efba38ca25658207b50e2943894da` |
| Root name contenthash | `0xde89baac8c749ae142a638b2fe7731556fa710be60af4038026ba7c3f356ec70` |
| App name atomic contenthash/executable record | `0x0aa3ea94a484d7b8524a326f268e23b45f3ceff74df538961567e546aa4c9de5` |

At finalized Bulletin block 2,178,445
(`0x435575d3994b752665e1f0a3ff402327c6a00762c2e823c9660c23a1e5784abd`),
the public pool nonce advanced from 5603 to 5614. Its remaining quota decreased
from 44 to 33 operations and from 19,502,113 to 17,186,465 store bytes. The
observed delta of **11 operations / 2,315,648 bytes** matches the incremental
estimate. Renewal bytes and expiration remain unchanged. The musical writer
remains at nonce 2470 with 3,050 operations and 670,000,000 bytes available.

The independent Product readback at finalized Asset Hub block 17,335,958
(`0x87639366b8e1e4f0abc2244caebc80f7ddf7fcebd2d4384e9d92b82a16005476`)
found both names resolving to the same storage CID and executable version
`[0,1,105]`. All 21 outer blocks and 112 CAR blocks were verified and all 79
local files matched the public artifact, with the exact source SHA and tracked
icon bytes. The readback completed at 00:48:25 UTC.

| Artifact | Verified identity |
| --- | --- |
| Storage CID | `bafybeibceptci66oz3xzsoutaey3jm7dlfp4vvqbd6tooczfzjscn2laei` |
| Site directory CID | `bafybeihyq5fwnzph4i53wx5zjudn6c3ixeaajm7tnowkxhhlrfceby2qoa` |
| Icon CID | `bafk2bzaceb5a24aw46nbagjxrbygn5vw5r4m5hncqwoyf3lcxz2pehhwljc4k` |
| CAR size | 11,114,223 bytes |
| CAR SHA-256 | `cfeb3fc72472fdd46abab50c116b2ff3b91561801133292064c81123d195fd35` |
| Rollback artifact | [Product 0.1.104](product-0.1.104-rollout-2026-12-21.md) |

## Web publication

The owner authenticated the official Netlify CLI. The exact production build
from the merged source was deployed without rebuilding to the existing
`muzinga` site ([deploy 6b29c890468b3842af918b7f](https://app.netlify.com/projects/muzinga/deploys/6b29c890468b3842af918b7f)).
All 27 local files, totaling 3,485,684 bytes, match the public site byte-for-byte.
The source SHA is present in the served JS and the SPA fallback serves the
same index. The earlier public build was
`4cbdb4f4206f91470eb6097ade8f23093f4aa840`, from the retained
[previous Netlify deploy](https://app.netlify.com/projects/muzinga/deploys/6af9abe6a5f45248c33a234e).

## Artist and device acceptance

The standard frozen Product profile is published. Verify the displayed version,
source and Host runtime on physical devices. Reconcile the original reserved
draft and admit a second verified owner to the remaining base slot. Exercise
the exact-draft extension only after scoped approval and confirm on-device
publication, wallet approval, catalogue identity and audible solo/Room playback.
The historical claim stays accounted for if its source files are unavailable.
#523 remains open until the actual journeys pass.
