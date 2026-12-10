# Muzinga: Dotify's open music catalog

**Status:** Design proposal, 7 December 2026. Not implemented or deployed as Muzinga.

Dotify is where people listen together. Muzinga is the part of Dotify that lets music travel beyond it: artists approve a public record once; a label, media outlet, or other player can discover and reuse that record without adopting Dotify or Polkadot. The shared object is the **catalog record**, not the audio.

## Architecture and trust boundaries

| Layer | Responsibility |
| --- | --- |
| Artist runtime on Asset Hub | Reuse Dotify's existing artist authority model. Resolve a stable catalog ID to the current metadata CID and publication status. Only the artist or an explicitly authorized delegate can update that pointer. Confirm whether the existing release reference can accommodate this without a contract change before introducing new state. |
| Bulletin Chain | Store a small versioned public JSON manifest and read it back by CID. The CID identifies exact bytes; the artist runtime identifies the currently approved version. A sponsored writer can pay for bytes but does not get editorial authority. |
| Open web | Index finalized runtime state, verify the manifest bytes, and serve a stable lightweight record page, Schema.org JSON-LD, and an incremental feed. Reusers do not need a wallet or chain node. The index is replaceable; it must not silently decide which version is authoritative. |

Reuse the existing [artist authority model](../reference/runtime-artist-authority.md), [Bulletin publication flow](../adr/0043-bulletin-artist-publication.md) and [storage research](../research/polkadot-storage-and-artist-publication-2026-12-06.md). The web index should retain enough network and origin information for independent verification: chain identity, artist runtime, finalized block and manifest CID. For the pilot, verify finalized inclusion and a cold read before marking publication complete. Monitor storage renewals separately from writer authorization and keep an independently verified backup; [Bulletin retention is time-bound](https://developers.polkadot.com/reference/apps/infrastructure/bulletin-chain/).

## Catalog model

- **Work:** A composition, with an ISWC if known.
- **Recording:** A specific performance or recording, with an ISRC if known. This is the first public record type to ship.
- **Release:** A single, album or reissue that groups recordings. A recording can appear on multiple releases.

Use stable Muzinga IDs independently of external identifiers. Missing identifiers are permitted; they must never be invented. Include the title, alternate titles, performed languages, contributors and roles, and authorized listening links. Preserve authorship and attribution across imports without claiming legal ownership. The public web representation can map to [Schema.org MusicRecording](https://schema.org/MusicRecording); add a [DDEX](https://kb.ddex.net/about-ddex-standards/ddex-standards/) adapter if a real integration needs it, rather than making DDEX the internal schema.

The Studio should preview precisely what will become public. Keep audio bytes, access keys, contracts, private contacts and listener data outside the public catalog. A metadata reuse license does not grant audio rights. “Published by” identifies the authority that approved a record, not a guarantee of rights or uncontested credits.

## Update and withdrawal

A correction writes a new manifest and updates the onchain pointer, preserving the public ID and URL. Publish corrections and withdrawals in the public feed so importers can update their local copies. Withdrawn records should not appear in active discovery; the feed should expose a minimal withdrawal event rather than republishing the old metadata. Do not promise deletion from third-party copies. The feed should support both a full initial sync and a resumable cursor for incremental changes.

## Pilot acceptance

1. Use test titles to publish a recording through Studio, then read the approved CID and recover the same bytes from an independent reader.
2. Have a separate service ingest the public metadata without a wallet, chain node or manual re-entry. Confirm it can link back to authorized listening without receiving audio files or keys.
3. Correct one credit: the external copy updates, the public record ID remains stable, and the CID changes. Withdraw another test record and confirm the importer removes it from active discovery.
4. Verify that a storage writer without editorial authority cannot advance a record, and that the index can be restored and replayed from finalized state and verified backups.

A possible first Gabonese pilot is a small catalog with Zorbam Produxions. Treat this as a candidate, not an announced partnership or committed porteur. Use real titles only after the people responsible confirm the works and the permitted scope for the demo and publication. Keep the existing Dotify prototype and any proposed Muzinga extension distinct in funding materials.

**Out of scope for v0:** a new chain, token or NFT; global rights adjudication; public audio redistribution; and a full distributor integration. Success is one record published once, found elsewhere, and correctable at the source.
