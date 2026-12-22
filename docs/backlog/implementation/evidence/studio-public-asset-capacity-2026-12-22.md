# Studio public-asset capacity — 22 December 2026

## Observed on Product Devnet and Web

The owner reported a cover-stage publication failure after the coordinated
0.1.106 delivery of commit `9b171132ecc2c4c64b8a6de93eadd66b106492df`.
The deployed custody image was `registry.fly.io/dotify-api@sha256:4305d4e8253bd675cbbdbd114436835ad6b2399e42aba4168c9e5e885f29bf14`.
The existing v6 profile and v4 release claim remained bound to their journals.

| Observation                                |                Result |
| ------------------------------------------ | --------------------: |
| Finalized audio blocks                     |            151 of 151 |
| Finalized audio graph bytes                |            24,284,515 |
| Pending intents                            |                     0 |
| Attempted audio stores                     |                   151 |
| Writer nonce before / after audio recovery |           2470 / 2621 |
| Cover and metadata claims                  |                     0 |
| Independent audio dependency verification  | 151 blocks, 15,890 ms |

Custody reported `UPLOAD_STORAGE_FAILED` at the cover stage. The original
JPEG provided by the artist was measured locally with the matching responsive
cover generator and graph builder. Its dimensions are 2048 by 2048 pixels;
the original is 507,933 bytes and the complete generated graph contains
631,528 bytes in ten blocks. The previous allowance is 262,144 bytes and ten
operations. The fixed graph builder reproduced the byte-cap rejection. The
actual hosted encoder may produce slightly different variant sizes. The cover
source and identifying graph references stay with the artist and private
custody. The diagnosis submitted no musical writes.

## Candidate 0.1.107

The [registered-artist reservation rules](../../../operations/bulletin-fresh-development.md#select-artist-admission)
apply the measured graph model to validated cover and metadata files. The
existing v4 ledger remains readable and becomes v5 only on an enlarged public
part reservation. The graph measurement is produced inside custody before
admission; the immutable claim is bound to the exact root, count and bytes.
Finalized quota checks include the other parts and prior renewal reserve.
An insufficient grant leaves a new public part unclaimed and allows the
same-file retry. Existing ready audio needs only its actual renewal reserve.
Listed and single-pilot admission retain their configured fixed limits.

The synthetic publication test exercises an oversized real responsive cover
following an enlarged ready audio graph, insufficient renewal capacity,
byte-identical ledger preservation, refill, completion, replay without extra
stores, rejection of a substituted cover and metadata completion. Extension
coverage exercises preservation of enlarged reservations and archived ledgers
across later exact release grants. These tests are local candidate evidence.

## Capacity checkpoint and acceptance

At finalized block 2181013, the musical writer had 2,999 operations,
665,715,485 store bytes and 690,000,000 renewal bytes. For the measured cover,
the candidate reserves 12 stores and 1,680,104 bytes including its replacement
envelope. Including the ready audio, the remaining metadata base, prior renewal
floor and a further base release would require 2,966 operations and 686,091,763
renewal bytes before accounting for any later activity. This checkpoint has
headroom for the measured cover. Recheck the actual finalized grant and the
host-measured graph at admission.

The matched custody, API, Web and Product 0.1.107 rollout remains pending.
After delivery, resume the existing draft with the original selected files,
confirm cover and metadata storage, approve in the artist wallet, and verify
catalogue visibility and audible playback. The two-artist acceptance criteria
in [#523](../../studio-publication-capacity.md#acceptance) remain open.
