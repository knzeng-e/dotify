# Product CASH work-tip feasibility

## Merchant lookup unavailable on iOS, 2026-12-21

The [0.1.104 delivery and physical observation](implementation/evidence/product-0.1.104-rollout-2026-12-21.md#physical-host-observation-21-december)
records a recognized payment-status lookup and `unsupported` merchant purse
lookup on Polkadot App 0.10.0 (25), iOS / Runtime 0.31.0. The copied app
details bind the observation to 0.1.104 and published source `b5f6d36f`. Merchant cheque, clearing and subscription support remain
unqualified on this Host. Keep CASH settlement disabled; requalify merchant
lookup after a relevant Host/SDK change or on another supported physical Host.
A separate direct gift still needs recipient-confirming consent and independent
receipt proof before any funded rehearsal.

## Merchant Host lookup candidate, 2026-12-19

After #546 and #547 merged in tested `357cf62f`, the next
[merchant compatibility check](../operations/product-devnet-deployment.md#merchant-cash-compatibility-check)
qualifies one read of the CoinPayment interface on the named Host. Its V1
codec and typed result, cancellation and privacy boundaries have deterministic
coverage. It leaves merchant cheque, clearing, refund, units and recipient
delivery unqualified until observed on the shipped Host. No funded operation
follows from this read.

## Product payment direction, 11 December 2026

CASH is the intended default for listener payments in a Product Host once the
specific flow is qualified. A conventional browser outside a Product Host can
offer native PAS or DOT when the artist enables that option. An unavailable
CASH flow should show its condition and point to a compatible Host.

For the first funded rehearsal, qualify a direct gift to one consenting test
recipient. The iPhone owner reported the unused-reference result on the
0.1.96 rollout path. Preserve the observed app and runtime versions in the
funded trial record. The [direct gift rehearsal](../operations/product-devnet-deployment.md#direct-cash-rehearsal)
defines the build, private file and recovery steps. The operator must identify
the unit shown at Host confirmation and confirm the recipient's actual receipt.
A split and a paid listening grant each need their own settlement evidence.
[Paid listening qualification](product-cash-access-settlement.md)

## Privacy and installed-Host qualification, 10 December 2026

The source candidate exposes a read-only check in **About Dotify → Technical
details → CASH compatibility** on a reported 0.31.x Product Host. Start it
explicitly. It subscribes to the status of a newly generated, unused payment
reference and unsubscribes on reply, timeout or closing the dialog. Record the
build, Host software and displayed outcome. A typed unknown-reference response
qualifies only this lookup. A delivered payment, integer units, beneficiary
receipts and durable recovery still require a separately authorized rehearsal.
The [rights and privacy research](../research/artist-rights-and-product-privacy-2026-12-10.md)
defines the disclosure checks for that rehearsal. For the native public payment
path, the [contribution design](../design/native-contributions.md#room-trust)
documents opt-in Room announcements.

## New iPhone qualification target, 2026-11-20

The [owner's screenshots](implementation/evidence/product-host-ios-031-2026-11-20.md)
show Polkadot App 0.10.0 (23) with Runtime 0.31.0 configured and a native CASH
screen. #85 / #483 now resumes qualification on that target, following the
[device procedure](../how-to/qualify-product-host-031.md), with current dev's
audit/payment fixes integrated. Actual `system.info`, identity/signing, native
receipt/recovery and matched-generation media results remain unaccepted.
Screenshots do not establish Dotify CASH support or units. #406 remains Next
research and #408 Later research; no payment or service delivery occurs here.

Issue #406 · P2 · Product SDK · Next · Research. Workflow: Project 5.

The owner reopens bounded CASH research on 2026-11-08, after publication/listening
reliability. This supersedes the October scheduling deferral for this new scope;
the September W16 result remains dated evidence, not a claim about newer Hosts.
Coordinate #85 compatibility and #229 native contribution policy; do not reopen
or duplicate their delivered adapter and native PAS work.

## Coordinated SDK candidate, 2026-11-17

The [current-family migration](../design/product-sdk-045-migration.md) now prepares
SDK 0.45/Host SDK 0.34/TrUAPI 0.31 together. Legacy info decoding is corrected;
transaction V2 requires an accepted 0.31.x Host. Its CASH declaration inspector
recognizes caller-ID recovery, but actual support, units, durable status and
artist-policy settlement keep work tips no-go. Nothing is deployed or funded.

## SDK/Host update investigation, 2026-11-17

The [upgrade decision](../design/product-sdk-host-upgrade-decision-2026-11-17.md)
holds the default 0.45 upgrade: the owner confirms iPhone TrUAPI 0.26, while the
verified Desktop 0.9.4 archive bundles 0.29 and SDK 0.45 uses 0.31. Published-codec
checks reproduce the old-info response failure; builds alone do not establish
compatibility. The independent laboratory adds 14 checks without changing app
pins. Actual Host support, amount units and artist-policy settlement still block
CASH; #85 owns the next target-specific migration.

## Reassessment candidate, 2026-11-13

The [dated decision](../design/product-cash-tip-decision-2026-11-13.md) and
[offline tests](implementation/evidence/cash-tip-feasibility-2026-11-13.md) identify
a coherent published SDK 0.40.0 / Host SDK 0.29.0 / TrUAPI 0.26.0
candidate with caller-id/partial-status support, absent from Dotify's pinned pair.
Static Desktop archives contain differing API declarations; their wrapper labels
do not identify the active payment backend. Work tips remain no-go pending shipped-Host/unit evidence
and artist-policy settlement. CoinPayment references exist in the API; support
must be proved rather than inferred from codec availability. #85 owns the next
compatibility decision; no payment or dependency upgrade is enabled here.

## Deliverable and gates

- Pin shipped Host/SDK pairs, actual protocol/API and supported surfaces. Current
  observations: iPhone 0.10.0 (20) / Runtime 0.26.0, while Dotify pins SDK 0.39.0 /
  TrUAPI 0.25.0. Existing connection/playback works; this does not prove payments.
  Installed Desktop and ordinary Web need separate capability decisions. A newer
  npm version is not proof that the installed distribution implements it.
- Verify CASH asset/network and integer amount units from authoritative sources.
  [Current money guidance](https://developers.polkadot.com/apps/architecture/money/)
  places CASH behind Host Coinage services, separate from native PAS fees. It
  supplies architectural context, not the named Host's executable integer unit
  contract. Bind current authoritative payment/unit evidence before implementing CASH.
- Compare a direct gift with a work tip. A direct transfer cannot silently replace
  collaborator/beneficiary splits, optional host share or verified room attribution.
  Choose an honest supported boundary or record the missing external mechanism.
- Test explicit approval, exact recipient/work binding, stable durable payment IDs,
  duplicate/AlreadyExists, restart recovery, partial/failed/unknown results and
  authoritative receipt reconciliation. Unknown means recover, never repay.
- Deliver a dated go/no-go decision and offline runnable tests. If viable, prepare
  a disabled-by-default adapter and bounded funded rehearsal proposal with exact
  recipient, asset, spend cap and reconciliation/rollback. No live money action is
  authorized by this research ticket; no automatic SDK migration or service rollout.

A Completed callback never grants access. PAS purchases/contributions remain
unchanged. [CASH access settlement](product-cash-access-settlement.md) is separate.
Historical evidence: [W16](implementation/evidence/W16.md) and
[the original settlement decision](../design/product-cash-settlement-decision.md).
