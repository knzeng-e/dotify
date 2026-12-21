# Studio artist capacity candidate — 2026-12-21

Issue [#523](https://github.com/knzeng-e/dotify/issues/523). Base `dev`
`b5f6d36fc4e3f9156842948260589fce8760b0b5` has green merged quality gates.
Implementation `881362931d57d2eb5535569840743d1e1c53a866` integrates the
reviewed local 19 December allowance candidate and the quota/extension path.
This record concerns a local implementation. The deployed v6 profile, server
images, artist runtime and storage signer have not been changed.

## Local rehearsal

The registered-artist fixture has two unlisted verified owners. It admits
both drafts concurrently, rejects an additional draft from the first owner
before writing, and lets the second complete audio, cover and metadata. The
operator inspects and applies one exact new-draft extension only with the
writer stopped. After restart the first owner retries that same fingerprint,
completes publication and receives the same job ID on a duplicate retry without
another storage write. The original reservations and nonce marker remain.
A separate fixture lowers the finalized authorization to expired, then enough
for only one whole release. A concurrent claimant receives a typed quota
shortfall before any new claim or encoding. Adding the missing quota lets the
same draft enter the queue. The real transport codec fixture verifies that the
other drafts' operation, storage and renewal budgets are withheld from the
active session.

The legacy profile fixture demonstrates that existing registered claims remain
usable with their original profile digest even when one owner already has more
than one historical release. The default one-release limit affects new base
claims. Separate exact extensions require matching owner and scope. No live
key, wallet, network write or recipient action is used in these rehearsals.

## Public writer checkpoint

At finalized Bulletin block 2,164,030 (`0x67b344169c0e378d3c0ffc1a6791272ffa9d020f0d5502852a757ab238319c26`),
public account `5DnPdzxJWgfFuh1VYzpvz2TzU8BhPzfGKSzsDhGEkhvXEdca`,
identified in the [Studio delivery record](../../../operations/studio-autonomous-delivery.md),
had 200 remaining operations, 104,857,600 remaining bytes for each counter,
and expiration block 2,257,960. Both the finalized runtime API and storage
record agreed. The 8 December deployment record gives a retained floor of
2,707 operations and 658,685,352 bytes before new releases. The public grant
is below that dated floor; the current private profile and actual retained
inventory still need a scoped operator inspection to establish the required
allowance. This observation is for the musical custody writer, distinct from
the 0.1.104 public Product upload pool grant. No renewal or maintenance was
performed.

## Remaining acceptance

Use the [Studio runbook](../../../operations/bulletin-artist-publication.md#resume-after-a-capacity-stop)
on a reviewed matched release of custody, edge APIs and Web/Product clients.
Verify finalized current obligations and writer exclusion before any grant or
maintenance. Exercise two formerly unlisted real artists, their wallet
approvals, independent catalogue readback and wallet-free playback during
retention even if the storage writer's authorization expires. Record the
source, signer and quota source. Operator-assisted allowance extensions and
shared writer refills remain pilot limits. #523 stays open until those live
checks exist.
