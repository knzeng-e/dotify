# W13 Pilot Release Plan

This is the reversible release package for W13, the first coherent Dotify pilot
gate. It does not declare the pilot shipped. It records what can be released,
how to verify it, how to roll it back, and what evidence must exist before a
small consented community is counted as served.

## Release Candidate

Review [#158](https://github.com/knzeng-e/dotify/issues/158) against a clean
candidate on tested `dev`. Select the delivery and compatible fallback from
[the current sequence](../backlog/implementation/listening-and-publication-readiness.md#storage-roles-and-verification).
At the 30 December review the last documented delivery was
[0.1.112](../backlog/implementation/evidence/product-0.1.112-rollout-2026-12-28.md).
That record distinguishes the storage and site roots. Read the actual
executable identifier and version back from the deployed profile. A branch
with newer code still needs its own delivery and observations.

Run the ordinary review before collecting any participant data.

```bash
cd web
npm run smoke:pilot-release
```

This prints the expected SHA, app version and three file digests. It reads
only the local checkout and any explicitly supplied files. A clean local
report without live evidence returns zero and displays **hold**. See
[the two decisions](#gono-go-record) before treating any result as ready.

## Environment And Config Diff

Compare the public [Product profile](../../web/.env.product-devnet) with
the [deployment configuration](deployment-configuration.md) and the actual
running services. Record the deployed API, private custody and signaling
commits separately. Verify explicit allowed origins, readiness, TURN
and the current discovery protocol. Keep the custody volume and shared
database. Check the Web deployment and Product client independently.
Never introduce unrestricted upload keys, content secrets or a wildcard
origin into a public profile.

## Contracts And Product Bundle

Use [deployments.json](../../deployments.json) for the factory, directory,
initializer and seven modules. The readiness check requires ten distinct
nonzero addresses and ten native decimals. Verify installed selectors,
CDM addresses, Host permissions, Product version and the DotNS read-back
against the reviewed environment. Review the current packages and CLI via
[the lockfile](../../web/package-lock.json) and
[the Product deployment procedure](product-devnet-deployment.md).

Check the complete [startup snapshot](../../web/fixtures/product-devnet-catalog.json)
and the active runtime catalogue. The snapshot is a floor for the count,
and can miss later publications. Compare the inventory by identity during
the conservation review. A gateway response alone cannot establish
retention. Reuse an existing qualifying payment receipt when appropriate.
Never spend funds to fill an empty report field.

## Rollback

Keep the compatible client artifacts identified in the candidate's delivery
record. The recovery point for 0.1.112 is
[0.1.111](../backlog/implementation/evidence/product-0.1.111-rollout-2026-12-27.md)
with room discovery v5. Recheck compatibility for each new candidate.
The rehearsal belongs in a separately authorized safe environment.

1. Bind the candidate and compatible rollback to exact SHA, CID, appVersion,
   Host profile and retained CAR/config. Do not rebuild a historical artifact
   and call it byte-identical. Client rollback precedes any API rollback.
2. Retain the latest keys, catalog, receipts, revocations, session epoch and
   permanent nonce reservations. Never overwrite later writes with a pre-reset
   snapshot. Keep current-format key custody, the shared database and the one private
   custody writer. Do not revert to a local-state API after shared writes.
3. Follow the [Product publication procedure](product-devnet-deployment.md),
   including Host-profile preflight, local signer and guarded root/app updates.
   Verify finalized contenthashes, executable manifest/appVersion and public
   artifact bytes. Keep the signer local and remove it after publication.
4. Check existing entitlement/key delivery and walletless room sound without
   another payment. Then restore the exact candidate artifact and repeat those
   checks, including any consented Host-cache reset actually needed.
5. Record old/new identities, finalized references, preserved custody/state,
   session interruption and actual results in candidate-bound W13 evidence.

An artifact rollback/readback is not a physical payment/audio acceptance claim.
Do not infer a completed rehearsal or pilot from static readiness checks.

## Monitoring

Before and during the pilot, use these surfaces:

| Surface | Check |
| --- | --- |
| API health | `GET https://dotify-api.fly.dev/health` and `/health/ready` |
| Catalog | `GET https://dotify-api.fly.dev/api/catalog` with block lag and item count |
| TURN | Join/open a room, request a signaling capability, then call `GET https://dotify-api.fly.dev/api/turn/grant` with that bearer proof; an anonymous request must return `401` |
| Signaling | `GET https://dotify-signal.fly.dev/health` and `/status` |
| Product static gates | `npm run smoke:product-journey` |
| Pilot release gate | `npm run smoke:pilot-release` |
| Audio startup QA | [Measure first sound](../how-to/measure-first-sound.md) on the exact build and device. Keep the v6 report private and distinguish a listener's confirmation from media counters. |
| Room quality QA | `window.__DOTIFY_ROOM_QUALITY__.snapshot()` |
| Product CDM QA | Debug panel exported Product CDM host smoke JSON |
| Product room QA | Debug panel exported Product room smoke JSON, derived from host telemetry plus explicit guest-device observations |

Redact logs before sharing. Never store content keys, session tokens, raw
signatures, private keys, IP addresses, exact locations, or wallet-linked
listening history as pilot evidence.

## Supported Surfaces

| Surface | W13 release claim |
| --- | --- |
| Standalone desktop browser | Candidate for pilot after local and hosted smoke |
| Standalone mobile browser | Candidate for pilot after real-device Free/playback/room smoke |
| Product Desktop | Requires exact installed Host/build signing, current-format playback, room and recovery evidence. Historical CDM observations do not certify 0.1.63 or later candidates. |
| Product Web gateway | Public artifact verification exists for 0.1.63; candidate-bound audible access, signing and room acceptance remains separate. |
| Product mobile | Requires physical in-app permission/location, signing, WebRTC audio, background/reopen and form checks on the selected Host build. Browser viewport/Host fixtures are insufficient. |

Unsupported surfaces must stay visible in the readiness report rather than being
inferred from Chromium or static Product builds.

## Pilot Protocol

The owner's October 17 amendment caps the consented pilot at **42 participants
across several continents**. The earlier 3 artists / 5 hosts / 20 listeners
proposal is superseded. The owner chooses the role mix, recruits and obtains
consent; agents do not send unsolicited invitations. Retain aggregate region
and outcome counts only. W13 targets at least 20 observed supported-device
joins, with actual success and uncertainty reported against the 95% target.

Pilot tasks:

1. Artist publishes a Free or Classic release.
2. Host starts a room from a supported surface.
3. Listener joins from a shared link or QR code without connecting a wallet.
4. Host or listener recovers after refresh, network interruption, or reconnect.
5. Artist or listener inspects payment split/control facts.
6. Listener completes a support action where supported.

Do not contact participants, send invitations, or claim acceptance without
explicit owner authorization.

## Data Collection

Collect aggregate facts only:

| Metric | Shape |
| --- | --- |
| Time to first sound | Median/p95 seconds by supported surface |
| Join success | Successful supported-device joins over observed attempts |
| Recovery time | Median seconds to audible recovery |
| Support completion | Count completed and failed, with failure categories |
| Understanding | Aggregate yes/no counts for artist control and value flow |

### Participant record

Collect one aggregate per exact candidate. Keep one count of distinct
consenting participants in `participants.unique`. A person can fill several
roles. Include at least one artist, one host and one listener. Count every person once by continent. Keep no roster here. Exclude
contact data, raw feedback, wallet IDs, device identifiers, precise locations
and any cross-tabulation that singles out a person. Keep this file private.
Record only the maximum number of people affected at the same time by key
delivery or join failures. At two or more, pause the run, review the incident
and follow the compatible recovery procedure with the owner.

This synthetic example illustrates a hold. Replace its candidate identifiers
with the actual capture and use observed counts. A successful support task
requires at least one completed action. Count each person once per question.
Mark a task true only when observed. Use `#` followed by an issue number
or one of the [supported categories](../../web/scripts/lib/pilot-sample.mjs)
for each prioritized fix. Use aggregate failure categories only. Their sum
must account for all failures in the corresponding group.

```json
{
  "schemaVersion": 3,
  "candidate": {
    "gitSha": "1234567890abcdef1234567890abcdef12345678",
    "productAppVersion": "[0, 1, 18]",
    "runtimeAdapterKind": "product-cdm",
    "productChain": "devnet",
    "deployedCid": "bafybeigdyrzt5sfp7udm7hu76uh7y26nf3ooqb5x4nqyd7bkhzbr6f5o4e",
    "capturedAt": "2026-09-13T12:00:00.000Z"
  },
  "participants": { "unique": 20, "artists": 2, "hosts": 3, "listeners": 20, "regions": { "africa": 12, "europe": 8 } },
  "concurrentFailures": { "affected": 1 },
  "tasks": { "publish": true, "startRoom": true, "joinFromLinkOrQr": true, "recoverAfterInterruption": true, "inspectSplit": true, "supportArtist": true },
  "outcomeMetrics": {
    "timeToFirstSoundSeconds": { "median": 1.8, "p95": 3.4, "sampleSize": 20 },
    "recoveryTimeSeconds": { "median": 4.2, "sampleSize": 7 },
    "supportCompletion": { "completed": 8, "failed": 1, "failureCategories": { "userCanceled": 1 } },
    "understanding": { "artistControlYes": 18, "artistControlNo": 2, "valueFlowYes": 17, "valueFlowNo": 3 }
  },
  "joinAttempts": { "observed": 20, "successful": 19, "relayed": 6, "failureCategories": { "timeout": 1 } },
  "privacy": { "consentCaptured": true, "aggregateOnly": true, "continuousLocationCollected": false, "walletLinkedListeningHistoryCollected": false, "rawInterviewResponsesStored": false },
  "goNoGo": { "decision": "hold", "prioritizedFixes": ["first-sound", "#85", "support"] }
}
```

Schema 2 lacks unique participant and stop-rule evidence. Recollect missing
aggregates with the owner. Never infer them by adding roles.

### Entry review

Prepare a separate private entry record after inspecting the running
candidate. Use lowercase SHA-256 digests over original bytes. This table
lists every field. The [test fixture](../../web/scripts/pilot-release-readiness.test.mjs)
demonstrates the structure with invented observations.

| Field | Source |
| --- | --- |
| `schemaVersion`, `candidateSha`, `releaseCid`, `capturedAt` | Version 1, full commit, published executable CID, review time in UTC ISO format ending in Z |
| `deploymentsDigest`, `profileDigest`, `catalogDigest` | SHA-256 of the deployed contracts file, Product profile and startup catalogue, checked against the selected local files |
| `webBuildDigest`, `productBuildDigest` | Distinct build configuration digests embedded in each delivered client. Compare with the controlled build records and first-sound exports |
| `services` | Object with full deployed `apiSha`, `custodySha`, `signalSha` and numeric `signalProtocol` 5 |
| `coverage` | Integer counts for `activeTracks`, `retainedTracks`, `scheduledTracks`, `recoveredTracks`, `nativeArtists` and `unresolvedIncidents` |
| `reviews` | Distinct digests for the seven private reports listed below. Keep the reports off GitHub |

Review the active titles against each file, renewal payer and current
registration. Require full retention and scheduled renewal, at least one
independently recovered track, two native artists and no unresolved
incidents. Keep each reviewed file bound to this exact candidate.

- `turnAndOrigins` covers the service origin checks, client address handling, TURN and room deployment topology.
- `artistPublication` covers two registered artists, their quota decisions and successful publication.
- `artistControl` covers ownership, catalogue inclusion and runtime authority.
- `recoveryAndKeyDenial` covers independent encrypted recovery, allowed key delivery and refusal for an unauthorized account.
- `nativeSplitAndTip` covers the finalized native payment, split read-back, entitlement and artist support.
- `coldSoloAndRoom` covers human-confirmed audio on separate physical devices, recovery after interruption and the supported Host builds.
- `conservation` covers all active graphs and grant monitoring through a renewal boundary.

A digest identifies a report. A reviewer still needs to read it, verify
its origin and confirm the count and conclusion. This command makes no
network calls and cannot authenticate an operator's claims.

## Go/No-Go Record

Run the entry check with a fresh export from each supported profile.
Use a private directory containing only the first-sound JSON files for this
run. Check that the environment seen at capture agrees with the selected
device and that the actual track matches the Free or protected profile.
Guest playback measures a different path. Keep the reports outside the
repository. Only `--first-sound-json` can repeat.

The [Product journey](product-devnet-deployment.md) needs the payment/key
and single-guest Room checks from one executable on the same supported Host
surface and version. Run a second complete pair separately if testing both.
Supply a separate schema 1 rollback record with the
original and restored CID read-backs, four distinct finalized transactions,
catalogue, key, playback and zero-new-payment checks. The
[example in the tests](../../web/scripts/pilot-release-readiness.test.mjs)
names every field. The restored track count must match the pre-rollback
count and cover at least the larger of the startup and active catalogues.
A smaller rehearsal cannot validate recovery of the whole candidate.

```bash
(
set --
for report in "$REVIEW"/sound/*.json; do
  set -- "$@" --first-sound-json "$report"
done
npm run smoke:pilot-release -- \
  --pilot-release-cid "$RELEASE_CID" \
  --product-smoke-json "$REVIEW/host.json" \
  --room-json "$REVIEW/room.json" \
  --rollback-json "$REVIEW/rollback.json" \
  --entry-json "$REVIEW/entry.json" \
  "$@" \
  --require-entry
)
```

1. **Before invitations**, `--require-entry` checks the candidate, rollback,
   operator review and the full device, profile and controlled failure
   matrix. Include every first-sound file. If complete, the owner can
   review recruitment. No command sends invitations.
2. **After the pilot**, repeat the same command with `--pilot-json
   "$REVIEW/cohort.json"` and `--require-go` in place of `--require-entry`.
   Require the same deployment, valid aggregate record, observed tasks,
   three distinct priorities and an explicit `go`. `hold`, `no-go` and
   `pause` never qualify. Any change to the candidate requires new evidence.

Exit 1 indicates an error or failed check. Exit 2 means the requested
decision is still withheld. Exit 0 in ordinary mode can include incomplete
evidence. Read the explicit decision. The join target is at least 95% of
at least 20 attempts. The Wilson 95% interval describes uncertainty under
independent attempts. Repeated joins from the same participant may be
correlated. Keep the counts and failures visible. This pilot target does
not establish a service guarantee.
