# Artist renewal receipt replay, 30 December 2026

[W33 / #288](../W33-media-edge-cache.md) · `feat/artist-renewal-receipts` · tested code `3735e87ecd4a34a2cd497687f19250df04058811` from `e2aff1e5573e7fc6b1cc99636daf7864ab0d092c`.

From `services/api` on Node 22.13.1, the locked install, `npm run typecheck`, `npm run build`, `npm test` (726 passed) and `npm run test:trial-receipts` (26 passed) succeeded. The offline backlog check, changed-document links and anchors and `git diff --check` passed. The two graph builders produced the same ordered five CIDs and 306 bytes for the same disposable ID.

The generated archive used the public DevNet v15 metadata and synthetic events, zeroed signatures and counters. It confirmed the five [review checkpoints](../../../operations/artist-trial-receipts.md), including two automated cycles, one paid at registration, five later charges and the 5 → 3 → 0 registration count. Missing dispatch success, changed fork or code, incorrect body, nonce, payer, charge or capacity, another account operation, a missed cycle and early cancellation all prevented acceptance. Local files, redacted output, offline exit status and cancellation were exercised.

No operator record, signed submission, live archive query, grant, deployment or device acceptance was involved. #288 remains open for the authorized monitored trial and independent retrieval, the live catalog and Product dependencies, and recovery and playback after account expiry.
