# Let registered artists publish and recover capacity in Studio

[Issue #523](https://github.com/knzeng-e/dotify/issues/523)

## Outcome

Any artist who controls a registered Dotify space can publish without asking an operator to add an address or release to a list. A usable storage grant and a per-draft reservation determine when preparation can start.

## Scope

- Build on canonical admission in #522. Check the actual writer, network and finalized Bulletin counters, then reserve bytes and transactions atomically for the draft, with per-artist bounds and headroom for existing renewal obligations.
- Keep artist approval on the artist's runtime. Start with a bounded shared writer on Products Devnet. Detect separately a writer shortfall, a declined or unavailable Host permission, and a temporary status failure.
- Preserve the draft, verify finalized grant/readback and reconcile previous writes before retry. Offer a network-specific grant action only where the actual writer can use it. A refill for a shared service belongs to the service, and an operator-handled refill remains a pilot limitation.
- Document the production authorizer, signer and sponsorship constraints before promising a self-service purchase. Keep an artist-owned writer as a candidate pending the exact Host write/read and retention checks. Pricing, a paid badge and recurring charges are outside this work.

## Acceptance

- Two previously unlisted artists start concurrently. One exhausts an independently enforced budget, regains capacity through the supported route and resumes the same draft without duplicate writes or charges. The other can finish.
- Compare a granted and an unavailable/exhausted writer grant with a finalized read. Confirm that wallet-free listeners can still play a previously published fixture during the fixture's retention window when the grant expires.
- Record deployed environment and signer, grant source, artist approval and catalogue readback. Distinguish a local rehearsal from verified self-service.

## Artist allowance candidate — 2026-12-19

The [registered-artist profile](../operations/bulletin-fresh-development.md#select-artist-admission)
can bound complete release claims per verified owner as well as globally.
The reservation is durable across restart and shared by all runtimes of that
owner. Synthetic publication exercises two unlisted owners: the first reaches
its allowance, the second completes audio, cover and metadata, and the first
can retry its existing claim. Studio displays the artist-specific exhaustion
and keeps its draft. An approved allowance extension for an existing profile,
actual writer grant recovery, live artist approval and device playback remain
open. The deployed v6 profile is unchanged.

Related work includes [live latency](bulletin-publication-admission.md), [catalogue retention](implementation/W33-media-edge-cache.md), [Host qualification](polkadot-product-readiness-and-killer-dapp-roadmap.md) and [fresh-generation acceptance](fresh-testnet-streaming-cutover.md). See the [Polkadot storage review](../research/polkadot-storage-and-artist-publication-2026-12-06.md) for grant sources and the two independent expiry clocks.
