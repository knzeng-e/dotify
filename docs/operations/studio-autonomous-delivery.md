# Prepare the autonomous Studio delivery

## Registered-artist admission activated on 8 December 2026

Product 0.1.95 and the three server machines now use the Studio admission
flow from source `bc259265da076c5e0086d5f9a34c03a418f26933`. Custody and
both key-serving API replicas run the tested image
`registry.fly.io/dotify-api@sha256:2aeca2faf3a8586692d256ca712512dae0f658ef3de70eb4fa16720f76e93284`.
The machine updates applied staged key management settings. The new key
version is v6 and earlier versions remain available to read existing releases.

The custody snapshot completed before the image change. The profile now uses
`/data/contributions/bulletin-development-20261208` and has digest
`4b2fcd44c38981d7097835e900f5a01473acaf59829ae8fd583a9062418ef529`.
The registered-artist policy verifies ownership through the configured
directory on Paseo Asset Hub and has two shared release places. The queue
started empty, with the verified writer nonce 2470.

At finalized Bulletin block 1,990,209, the account still had nonce 2470
and 2,988 operations after maintenance. The retained reserve is 2,707
operations and 658,685,352 bytes. The two-release trial caps new storage at
76 operations and 2,752,512 bytes, with another 76 operations and 2,752,512
bytes reserved for renewal. Renewals have their own byte counter.

Custody, both API replicas and public readiness passed. Adang Fobe remained
visible and its explicit release identity received a free playback key through
the public API. Two previously unlisted artists still need to publish and play
their releases on the shipped clients. [#523](../backlog/studio-publication-capacity.md)
tracks budget isolation, quota recovery and retry of the same draft.

## Artist admission activated on 5 December 2026

Product 0.1.94 from `8785da34` reached the Studio with a newly registered artist
space. The live publisher still listed only the earlier artist, so Studio
stopped at audio admission before measuring quota. At finalized Paseo Asset Hub
block 16,643,330, the configured directory and the runtime both confirmed that
`0x8d0aac111b152ff2d549d7bff5ad04c5ae5df4c0` owns
`0x51cd1fd92883b4712d604a3fb07298b7f56aa463`.

The [fresh publisher initializer](bulletin-fresh-development.md) created an
empty queue and bound both reviewed artists to a new content-key domain. The
publisher is now active under `/data/contributions/bulletin-development-20261205`.
Its profile digest is
`0f4a972986be6de2d2c53a98ec42bf7e4d65d4aa3866201019b8f9e0a990b036`.
The global capacity remains one release, and the previous read keys remain
installed. Bulletin nonce 2,213 was observed at finalized block 1,946,700
before activation. The configured renewal reserve is 2,429 operations and
626,388,797 bytes.

Custody verified the new profile binding, canonical owner and a read-only
admission check. Both public API replicas read v5, and public readiness passed.
The maintenance did not submit any storage or chain transaction. Upload
capacity for the artist's actual files, wallet approval, catalogue readback
and playback still require the artist's retry on the device.

## Earlier coordinated delivery candidate from 27 November 2026

This candidate follows merged #513, #514 and #515 from dev `5d775035`.
It prepares Product 0.1.92 and matching Web, API, custody and signaling
configuration for the artist-created runtime. Hosted activation is pending.

## Generation bindings

| Component | Candidate |
| --- | --- |
| Chain | Paseo Asset Hub, 420420417, 10 native decimals |
| Factory | `0xe2199c16ea32402dd2bdc3730afba49ad5cd83f5` |
| Directory | `0x8af1531278831fe92689558f7b6cae92fc682ca4` |
| Artist runtime | `0xc87da778ac7aeedf0c13e13e26d9c5248f0cf22a` |
| Shared namespace | `dotify-dev-20261127` |
| Custody publisher root | `/data/contributions/bulletin-development-20261127` |
| Contribution receipts | `/data/contributions/fresh-20261127/receipts.json` |
| Product | `dotify-test01.dot`, 0.1.92 |

The Fly profiles in this branch target these bindings. Deploy them together
after provisioning. Use the [managed namespace reset](shared-api-state.md#reset-a-managed-development-namespace)
for PostgreSQL and the [fresh publisher initializer](bulletin-fresh-development.md)
for the new content-key domain. Verify every retired key version before
selecting a new one. Install the new key mapping on custody and both key-serving
edges through private secret input.

## Read-only checkpoint on 27 November 2026

The public API pair still names the earlier factory/directory and namespace
`dotify`. Custody is stopped with its earlier profile. Encoder and signaling
are running. These observations describe the existing deployment.

At finalized Bulletin block 1,833,545, the publishing account
`5DnPdzxJWgfFuh1VYzpvz2TzU8BhPzfGKSzsDhGEkhvXEdca` has nonce 2179 and
2,438 operations plus 634,388,480 bytes for each storage counter. Its grant
expires at block 2,035,040. The earlier obligation floor is 2,397
operations and 613,172,038 bytes. Recheck both figures before signing.
This grant targets application publication. A release attempt with a larger
shortfall can exercise the Studio's refill and retry flow.

The Product bootstrap captures one artist and zero releases at finalized
Paseo Asset Hub block 16,304,827. The block hash is
`0x7ad373513d35f14320c6a391f85cf0a58fd18558a591e99cffc0e95acab3f9f2`.
The normal catalog indexer and HTTP route generated the snapshot locally
from the fresh directory, independently of hosted activation.

## Activation order

1. Verify CI for the reviewed release commit. Prepare the private key-bound
   publisher, independent session credentials and empty receipt path. Record
   the profile digest and the finalized account nonce and grant.
2. Review the resulting service maintenance and application publication budget,
   including the exact Product artifact and DotNS calls.
3. Quiesce old API writers. Take the provider snapshot and execute the atomic
   managed namespace cutover. Verify namespace visibility with the runtime role.
4. Install the new key/profile settings and start exactly one custody writer,
   then matching edges and signaling. Remove the old standalone public-asset
   policy setting. Verify readiness, private forwarding and current directory.
5. Compare the newly running API catalogue with the Product bootstrap. Confirm
   the new runtime is listed and there are no releases. If the payload changes
   the intended bootstrap, regenerate it and recalculate the publication budget.
6. Publish and read back the complete client bytes and DotNS records. Check
   ordinary upload, refill feedback and same-draft retry, artist wallet approval,
   catalogue visibility, listening and a shared Room on the named devices.
