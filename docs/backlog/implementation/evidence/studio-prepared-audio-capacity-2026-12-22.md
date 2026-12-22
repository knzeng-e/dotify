# Recover a full registered-artist audio draft — 22 December 2026

The owner attempted a Studio release on deployed 0.1.105. The client reported
`PUBLICATION_NOT_ADMITTED` at the audio saving step. Source-bound API version
and custody metadata inspection confirmed that the prepared draft belongs to
the existing v6 registered-artist audio claim. The owner, canonical scope,
key version and deterministic job identity match. Its original owner already
has the historical base claim. No second claim, inventory, pending intent,
active writer or storage transaction was created. The queue retains the failed
job, its encrypted source and prepared output after one attempt.

At 01:21 UTC the scoped read-only custody inspection constructed the encrypted
graph in memory, exporting only aggregate sizes. It accessed no source
plaintext, signer, content key or unpublished identity outside custody.

| Item | Observed value |
| --- | ---: |
| Input bytes | 17,045,850 |
| Prepared graph bytes | 24,284,515 |
| Prepared graph operations | 151 |
| Existing audio byte allowance | 1,048,576 |
| Existing audio operation allowance | 24 |

The refusal was the graph's per-part capacity check before a storage session,
although this was already an admitted release. The old client treated the
persisted reason as permanent. The authorized repair is to recover this full
graph with its existing claim and same encrypted draft.

## Candidate behavior

The registered-artist base audio reservation begins before encoding. The
keeper of the sole writer has the exact authenticated graph after preparation.
When it exceeds the base, an atomic admission check computes the new quota
requirement across the existing claim and every other reserved part, including
prior renewals. It persists the measured root, byte and operation counts in
ledger v4 only when current finalized authorization covers the proposal. Each
budget dimension is at least its prior base. Failed quota checks produce the
normal typed refill request without changing the claim or sending a transaction.
The writer uses the resulting allowance and validates the graph and any
inventory against the immutable reservation, including across restart.

Existing claim and extension history stay intact. The optional draft budget
is not another artist slot. The existing exact-release extension can preserve
v4 and the recovery inspector reads the same effective budget. Old v1-v3
ledgers are accepted without a format rewrite until a larger reservation is
needed. Listed and single-pilot profiles keep their original fixed caps. The
matched 0.1.106 client exposes one explicit retry of legacy registered-artist
admission failures, preserving the local and server draft; the backend still
checks scope, owner and current authority. No signing bypass is introduced.

## Finalized quota calculation

At finalized Bulletin block 2,178,792 the musical writer still had nonce 2470,
3,050 remaining operations and 670,000,000 bytes for store and renewal,
expiration 2,257,960. The reserve for earlier content remains 2,707 operations
and 658,685,352 renewal bytes. The recovered audio together with its existing
cover and metadata budgets needs 165 operations and 24,612,195 bytes for each
of store and renewal. Keeping room for the second 38-operation/1,376,256-byte
base release gives a minimum of 3,113 operations and 684,673,803 renewal bytes.
With the two replacement attempts reserved for both storage and renewal, the
candidate envelope is 3,117 operations and 685,722,379 renewal bytes.
The proposed bounded complement is 100 operations and 20,000,000 bytes, reaching
3,150 operations and 690,000,000 bytes at the observed counters. Read finalized
state before activation. A grant covers capacity, and storage remains subject
to the immutable graph and writer's live checks.

The [profile reference](../../../operations/bulletin-fresh-development.md#select-artist-admission)
explains the general rule and [Studio recovery](../../../operations/bulletin-artist-publication.md#resume-after-a-capacity-stop)
explains the explicit retry. The repair candidate is not yet deployed and the
actual saved draft has not been retried. The user must verify matched clients,
resume the original draft with its owner, approve the release in their wallet,
confirm catalogue visibility and audible playback. #523 remains open.
