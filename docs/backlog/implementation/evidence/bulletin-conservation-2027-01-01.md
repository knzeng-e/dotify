# Bulletin readiness for the 0.1.112 inventory, 1 January 2027

**Hold.** The music writer had no active grant. All 348 retained music
blocks lacked a registered renewal. Product had a different issue. Its
account could pass the network check on each individual block, but only
seven operations remained against a 23-operation budget. All four commands
returned critical (exit 3). None wrote to the network.

## Operational order

1. Reconcile the music writer’s existing obligations and obtain a fresh,
   authorized renewal plan for *street scriptures* first, then *Wakanda
   Anthem*. Preserve every track in the inventory. No evidence here
   authorizes a different payer or a withdrawal from an artist.
2. Check the separate Product grant **before height 2,365,103**. Losing
   permission to renew and losing a stored block are different events.
   Recheck all versions that must stay available before sizing a grant.
3. For *Adang Fobe*, verify the [independent backup](../../../operations/bulletin-track-backup.md)
   and the [key](../../../operations/bulletin-recovered-key-check.md).
   A missing position cannot be repaired with a renewal. A replacement
   publication needs an artist decision and a plan for existing listeners.

## What was observed

The [December inventories](bulletin-catalog-conservation-2026-12-28.md) were
reused after local checksum verification. The music plan includes nine
sources and 605 unique blocks totalling 71,145,239 expected bytes. No block
is shared between these recordings. The Product plan covers 22 outer
package blocks and the icon. It excludes historical versions.

| Recording | Audio retained | Cover retained | Metadata retained | Earliest expiry height | Blocks left at the inventory check |
| --- | ---: | ---: | ---: | ---: | ---: |
| street scriptures | 151/151 | 10/10 | 2/2 | 2,382,270 | 56,485 |
| Wakanda Anthem | 175/175 | 8/8 | 2/2 | 2,422,425 | 96,640 |
| Adang Fobe | 0/247 | 0/8 | 0/2 | Unknown | Unknown |

All 257 absent positions were reported missing. No read was classified as
unknown. The renewal check skipped those 257 and returned 348 refusals.
The two retained recordings total 43,658,011 bytes for a single pass.
The plan’s older reserve floor of 3,055 operations and 702,343,363 bytes
includes other obligations. Neither figure is a refill request.

Product had 23 of 23 positions retained, no registration and 23 individual
eligibility results. The icon was due at 2,416,231 and the first package
block at 2,445,000. The grant had 39,310 blocks left, 7,985,597 store
bytes and 66,754,433 renewal bytes. One pass over these 23 blocks needs
11,492,394 renewal bytes. The local policy was short **16 operations**
even though the byte checks passed. This calculation excludes future
cycles and concurrent use.

At the [nominal six seconds per block](../../../operations/artist-renewals.md#size-the-rolling-budget),
the Product grant, first *street scriptures* dependency and first *Wakanda
Anthem* dependency were due around 4, 5 and 8 January UTC respectively.
Use finalized heights for decisions. An earlier grant or competing demand
can change what is possible.

## Reproducibility and limits

Ran the [read-only CLI](../../../operations/bulletin-conservation.md)
and its renewal-account check from [`77f6d6ac`](https://github.com/knzeng-e/dotify/tree/77f6d6acce98ed2f607dcedd62fd14fd7afb940a/services/api)
against the public Paseo Bulletin endpoint. Each renewal check used the
respective plan’s original writer. Each command pinned its own finalized
head. Block membership, sizes, retention states and expiry heights agreed
across each pair. The runtime reported a retention period of 201,600 blocks.

| Command scope | Start UTC | Finalized height | Finalized hash |
| --- | --- | ---: | --- |
| Music inventory | 08:04:24 | 2,325,785 | `0xe0d7b85b9d13751b94baf5c8c6977256fff7b826173f592010c5f8cffe1bde5b` |
| Product inventory | 08:05:11 | 2,325,793 | `0xf70034a125c20268b3f20ce989f777853a845405d227626b648d924a4dd25226` |
| Music renewal | 08:05:48 | 2,325,799 | `0x5ce17e493a08bb24b458e046c80a5f2832b13295e469e24a88524c2918e60138` |
| Product renewal | 08:06:07 | 2,325,801 | `0xd99e647bd3c30acc2a13d96c21d4fa6425f8b9c2f1bb62d1b8e70056a884499d` |

Only public metadata was read. No media retrieval, restore, signature,
quota change, registration, deployment or device test. The observations
cannot establish whether a gateway has bytes, a backup works, a future
artist can pay or an off-chain job will run. Keep raw reports private and
repeat the checks before acting. See [renewal decisions](../../../operations/artist-renewals.md)
and the [prior measurement](artist-renewals-2026-12-30.md).
