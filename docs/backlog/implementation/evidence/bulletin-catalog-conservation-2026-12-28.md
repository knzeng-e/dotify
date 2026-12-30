# Bulletin conservation check for the 0.1.112 catalog

On 28 December 2026 both checks returned **critical** (exit 3). The
music writer had no active grant and the finalized index lacked every
position for *Adang Fobe*. Product dependencies had positions, but the
shared pool could not renew the whole package in one pass. These are
independent findings. Neither check sent a transaction.

## What was measured

The [operator commands](../../../operations/bulletin-conservation.md) ran
locally on Node 22.13.1 at [`f880a492`](https://github.com/knzeng-e/dotify/commit/f880a49234238a2624afefb0d44385e7058032f4)
against the public Bulletin Paseo endpoint `bulletin-paseo.tservices.es:8443`.
Both used warning and critical windows of 20,000 and 5,000 blocks. The API
build, type checking and 726 tests passed, including 27 inventory and
conservation checks. These commands were not deployed or scheduled.

## Music

The [frozen export](https://github.com/knzeng-e/dotify/blob/15e163ae7eeba34752863cdb92bb67323e8f8613/web/fixtures/product-devnet-catalog.json)
at indexed block 17,607,303 contained three tracks. Only directory and
file indexes were requested. The inventory contained nine sources,
605 unique blocks and 71,145,239 expected bytes. The check pinned all
observations to finalized block **2,277,356**
(`0x1e41b8df58631d51b1b1862e9126eb008d6f0abc129cce5e53be7065dd1eea85`).

| Track | Audio positions | Cover positions | Metadata positions | First dependency expiry | Audio root expiry |
| --- | ---: | ---: | ---: | ---: | ---: |
| street scriptures | 151/151 | 10/10 | 2/2 | 2,382,270 | 2,382,511 |
| Wakanda Anthem | 175/175 | 8/8 | 2/2 | 2,422,425 | 2,422,702 |
| Adang Fobe | 0/247 | 0/8 | 0/2 | Unknown | Unknown |

All 257 missing positions for *Adang Fobe* were explicit empty responses
from `TransactionByContentHash`. No dependency read timed out. The index
blocks themselves could still be retrieved and verified by CID. No audio,
manifest or artwork leaf was requested. This establishes neither loss nor
continued playback. The other two tracks have children due before their roots.

The runtime returned no active authorization. The
[delivery record](product-0.1.112-rollout-2026-12-28.md) documents expiry
at 2,257,960. For this read-only comparison the starting floor of 3,055
operations and 702,343,363 bytes combined the
[earlier reserve](studio-0.1.106-recovery-rollout-2026-12-22.md)
with observed usage of 348 operations and 43,658,011 bytes. This arithmetic
is specific to the check. It cannot replace reconciliation of historical
claims, pending work or the live custody ledger.

## Product

The [0.1.112 readback](product-0.1.112-rollout-2026-12-28.md#verification)
identified the storage root and icon. The local CAR matched its recorded
digest. Each ordered slice matched its link digest and length. The offline
plan matched all 22 outer blocks and the icon. The 114 internal CAR blocks
do not each consume a separate Bulletin operation.

At finalized block **2,277,355**
(`0xb479b131514a112cd248ea18262934db91874e26127f42b063d03293e6240753`)
all 23 positions were retained. The icon was due at 2,416,231, the first
package chunk at 2,445,000 and the storage root at 2,477,621. This scope
alone required 23 operations and 11,492,394 bytes. The pool grant was due
to expire at 2,365,103 with 11 operations, 8,620,114 store bytes and 66,754,433 renewal
bytes remaining. The operation count was the limiting counter.

## Remaining work

Prioritize the independent archive and authentication checks for *Adang Fobe*
before considering a separately approved recovery. Reconcile all retained
versions and writer obligations before any bounded renewal. The selected RPC
is trusted for finalized metadata. No fresh DotNS verification, protected
playback, cold retrieval, key recovery or off-volume restore was performed.
Keep [#288](https://github.com/knzeng-e/dotify/issues/288) open.
