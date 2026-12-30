# Should Dotify store encrypted audio with Capacity?

**30 December 2026 · [#524](../backlog/capacity-media-feasibility.md) · Keep Bulletin for the pilot.** A second store could help when a provider disappears. The local comparison confirms that Dotify can check a replacement copy before passing audio to listeners. It does not establish an independent public replica, funding, a supported Host reader or lower latency. No change to distribution, royalty or playback policy follows from this research.

[See the browser results and reproduction steps](../backlog/implementation/evidence/compact-and-capacity-2026-12-30.md).

## What the public implementation supports

Reviewed Parity commit [`c69cec17`](https://github.com/paritytech/web3-storage/blob/c69cec177c0fb5cbc682a54ae1226d54c6f38012/README.md), which still identifies Capacity as an unaudited prototype. The [network list](https://github.com/paritytech/web3-storage/blob/c69cec177c0fb5cbc682a54ae1226d54c6f38012/user-interfaces/shared/network-config/src/networks.ts) supplies local and PreviewNet endpoints. Its Paseo and Polkadot entries are empty. This review did not provision an agreement or test those endpoints.

Check the deployed protocol version before building a client. At this revision, the [Rust HTTP types](https://github.com/paritytech/web3-storage/blob/c69cec177c0fb5cbc682a54ae1226d54c6f38012/crates/providers/http/src/types.rs) and [client calls](https://github.com/paritytech/web3-storage/blob/c69cec177c0fb5cbc682a54ae1226d54c6f38012/clients/storage/src/storage_user.rs) include an expected hash on chunk upload. A commit request supplies a bucket and a list of roots. The [design notes](https://github.com/paritytech/web3-storage/blob/c69cec177c0fb5cbc682a54ae1226d54c6f38012/docs/design/scalable-web3-storage-implementation.md) describe different request fields, including a base commitment. Pinned code and a test vector are essential before paying a provider. The model tests only the per-chunk data representation. It cannot certify provider signatures, checkpoints, append order or responses to challenges.

## Keep the audio portable

1. Encode once. Build the [standard and compact graphs](../reference/bulletin-compact-delivery.md) from the same authenticated objects. Keep the encrypted original for recovery. Never include it in playback reads.
2. Treat each compact block as a single chunk under the [current primitive](https://github.com/paritytech/web3-storage/blob/c69cec177c0fb5cbc682a54ae1226d54c6f38012/crates/primitives/storage/src/lib.rs). The fixture preserves both identifiers, the original CID and the provider chunk hash. A real portable mapping would need independent authentication against a fixed release, durable custody, an exact agreement identifier and a successor who can verify a whole replica.
3. For each read, reject malformed bytes, a mismatched provider hash or a mismatch with the original CID. Keep the existing catalogue, authorization, manifest and content-key checks authoritative. A successful provider read cannot grant listening or downloading. A direct third-party request can reveal network information and requested content references. Prefer an explicitly reviewed relay with no account, Room or proof data sent to providers.
4. Exercise a complete verified copy on a second store. The [fixture](../../services/api/src/scripts/storageComparison.fixture.ts) drops the primary, corrupts a reply, reconstructs the primary and refuses an expired or missing pair. It models loss of service after expiry. It cannot promise deletion of previously delivered data. Rehearsal providers share a process and are never evidence of independent operations.

## Price the obligation

The [agreement calculation](https://github.com/paritytech/web3-storage/blob/c69cec177c0fb5cbc682a54ae1226d54c6f38012/crates/pallets/storage-provider/src/impls/agreements.rs) uses the agreed maximum bytes, the per-byte per-block rate and duration in blocks. Request rates, minimum allocations, sync prices, block duration, agreement limits, checkpoint requirements, funding and renewal conditions separately for each provider. A quote must show deposits and transaction fees separately. A replica requires its own agreement and synchronization evidence. Do not equate provider balances with a Bulletin allowance.

For a concrete sensitivity check, hold a 3,852,426-byte test graph from 1 January 2027 UTC for six or twelve calendar months. Assume a six-second clock and a fourteen-day retention window for illustration. Use actual finalized parameters, prepaid windows and shared-content ownership for real admission. The [Bulletin renewal guide](https://developers.polkadot.com/reference/apps/infrastructure/bulletin-chain/renewal/) explains the recurring obligation. Count one initial store and one charge per later window for each unique block in this example.

| Term | Compact Bulletin, 31 blocks | Standard Bulletin, 40 blocks | Capacity byte-blocks per provider at exact size |
| --- | ---: | ---: | ---: |
| 181 days | 403 operations, 50,081,538 bytes | 520 operations, 50,088,532 bytes | 10,040,963,126,400 |
| 365 days | 837 operations, 104,015,502 bytes | 1,080 operations, 104,030,028 bytes | 20,248,351,056,000 |

Multiply each provider's byte-blocks by its quoted rate and sum the holds. This is audio only. A real plan includes cover and metadata costs plus the separate release and renewal approvals. No market rate, production budget, permanent preservation or unattended right to spend is implied.

## Reopening criteria

A later bounded trial would need an assigned test network, two independently controlled providers, a fixed synthetic release, a reviewed signer, maximum bytes, approvals, expiry, allowed transactions, spend ceiling and a stop date. First validate current protocol, price and trust boundaries. Then verify receipts and full recovery without the first provider. Measure cold Web, native Host and Room output against a matched [Bulletin publication](../backlog/bulletin-publication-admission.md). Require a demonstrated reliability or user benefit after funding, renewal, metadata privacy and recovery costs. Retain the original protected path until those checks pass. This document authorizes no transaction.
