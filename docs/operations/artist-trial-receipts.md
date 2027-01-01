# Verify a disposable artist's Bulletin receipts

Use this operator check for [the Studio storage trial](https://github.com/knzeng-e/dotify/pull/569) only. It can attribute the first recurring charge to an artist and distinguish it from the cycle paid at registration. It cannot authorize spending, check production songs or qualify a listening device. Keep the [catalog and Product inventory](bulletin-conservation.md) separate.

## Decide the observation window

Before admitting a trial, independently check the registered artist runtime, its owner, the native Product account, consent and the approved grant. Use a dedicated test artist with no other account activity or quota changes during the observation. Keep deployment and custody accounts out of the trial. A reviewer's policy binds the native account to the expected owner and trial, and the archive supplies the transactions. The CLI trusts the reviewer to check the registry and consent.

Use a separate private operations directory (owned `0700`). Keep the review policy and each Studio **Inspect without signing** JSON export in separate owned regular files (`0600`, no links). Preserve the matching app commit, Host version, approvals, finalized heights and independent cold read results alongside them. Never put this data in source control or an issue. The export can link the artist, device session and transactions.

The policy has the following shape. Replace every placeholder, including the two illustrative block heights. Bind `after` to a finalized height before the first transaction and `through` to the last approved inspection height. Keep the same identity across all five checks. Do not copy identity fields from a journal under review.

```json
{
  "schema": "dotify.trial-audit.v1",
  "id": "<32 lowercase hex digits>",
  "account": "<approved prefix-42 native SS58 account>",
  "owner": "<lowercase 0x artist H160>",
  "runtime": "<lowercase 0x artist runtime>",
  "after": 100,
  "through": 100000,
  "checkpoint": "registered"
}
```

Two generated directories share one placeholder. The verifier regenerates all five blocks (306 bytes total) from the reviewed ID. Use a fresh ID. The measured trial needs a live account and enough reserve for the approved uploads, prepayment, subsequent charge and cleanup. An admission cut-off cannot cancel a registration. Choose a window that allows two full cycles and time to stop before the third. Arrange supervision through cleanup.

| Checkpoint | When to capture a fresh inspection | Signed actions so far | Active registrations |
| --- | --- | ---: | ---: |
| `registered` | Both directories are present. All five registrations are prepaid. Read all blocks on the Host. | 10 | 5 |
| `prepaid-delivered` | After the last first cycle, before the next charge. Leave both directories active. | 10 | 5 |
| `recurring-charged` | After all five second cycles have each debited the registered artist once | 10 | 5 |
| `first-retired` | Retire the first directory. Wait for a later finalized block after both exclusive registrations have stopped. | 12 | 3 |
| `closed` | End the test. Wait for a later finalized block after the shared and two remaining registrations have stopped. | 15 | 0 |

Save each export before advancing the Studio. A pending action or an unreconciled confirmation prevents acceptance. If a trial must stop early, follow the Studio cleanup procedure immediately. A missing checkpoint is preferable to an unapproved charge. Previously stored bytes can remain accessible after stopping renewal.

After a [missing reply](artist-renewals.md#recover-a-missing-test-receipt),
verify the receipt on the original device before exporting. Copy the
complete private inspection record from a fresh check. The Studio keeps
the retention period for wallet review. The strict v1 export leaves it out
because the operator reads it independently. If an older client exported
an unexpected field, preserve the original and inspect again with a
compatible build. Never edit an export to make it pass.

## Run one check

From `services/api` install the locked dependencies and run `npm run build`. The offline command reads only the two local files.

```sh
npm run --silent bulletin:trial:audit -- --offline /PRIVATE/review.json /PRIVATE/inspection.json
```

Exit 2 and `shape-only` mean the journal shape, identities, graph and receipt ordering agree. This result is deliberately inconclusive. Use the second command only with approval to disclose account and storage queries to the named trusted archive. The endpoint must support historical headers, bodies, state and runtime calls, including both sides of each measured transition. Supply a credential-free WSS URL. A public gateway serving a file cannot supply this evidence.

```sh
npm run --silent bulletin:trial:audit -- --verify /PRIVATE/review.json /PRIVATE/inspection.json wss://REVIEWED_ARCHIVE
```

Exit 0 and `archive-observed` cover only the selected checkpoint. Store the report privately with its source files. Exit 1 indicates an incomplete review. Check for pruned state, an unavailable provider, a changed runtime, concurrent operations, a missed cycle, a changed payer or a failed renewal. Preserve records, check registrations and remaining budget independently, and resolve outstanding duties. Never repeat a signed operation based on this check. There are no writes, automatic retries, application settings or persistent client credentials.

## What is trusted

The operator selects a trusted canonical archive. This is RPC readback, without local consensus or signature verification. The checker verifies finalized height, canonical height-to-hash links, parent links, chain identity and one runtime code hash across sampled states. It pins the DevNet descriptor in [the public metadata fixture](../../research/bulletin-prototype/fixtures/bulletin-devnet-2005005-v15.scale) to spec 2005005 and SHA-256 `44a55ecc123ceb96aa3074e62ac1a8d2a18427c424c0506b1532cae6819014a4`. It was read at finalized block `0xb6a1f8888afb6b130ccb0ab4134a57e04cb1a13115859377973029acda98d28b`. A runtime change needs a separate review.

Each direct signed call must match the sender, nonce, action, content and its successful dispatch. Event positions, content metadata, owners and authorization counters must agree before and after each transition. A review requires one isolated transaction per height for this account, continuous grant counters at the sampled boundaries, and a final comparison of all five registrations, positions, eligibility and remaining quota. The CLI caps RPC calls at 950, each at ten seconds, with a three-minute total deadline.

The pinned [expiry sweep](https://github.com/paritytech/polkadot-bulletin-chain/blob/e0190de902b41b820844ec530ec21f5af04d1f11/pallets/transaction-storage/src/lib.rs#L282-L321) runs at storage height plus retention plus one. The Studio uses a conservative one-block margin. [Activation](https://github.com/paritytech/polkadot-bulletin-chain/blob/e0190de902b41b820844ec530ec21f5af04d1f11/pallets/data-renewal/src/extension.rs#L164-L202) charges one operation and the renewal bytes. The [first scheduled delivery](https://github.com/paritytech/polkadot-bulletin-chain/blob/e0190de902b41b820844ec530ec21f5af04d1f11/pallets/data-renewal/src/lib.rs#L491-L558) consumes the prepaid flag. The second scheduled delivery charges again. The test stops before a third cycle. These observations cannot establish future availability, an annual entitlement, uninterrupted state between samples or an independent backup.
