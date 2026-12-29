# Bulletin checks for the app and a separate payer

29 December 2026 · [#288](https://github.com/knzeng-e/dotify/issues/288) · [#523](https://github.com/knzeng-e/dotify/issues/523)

Base `15e163ae7eeba34752863cdb92bb67323e8f8613`.
Live reader `800aaf878fd2239562ec4fa05565f66f0896ba62` on
`feat/product-bulletin-roles`. The [role decision](../../../research/bulletin-roles-2026-12-29.md)
and [operator procedure](../../../operations/bulletin-conservation.md#test-a-separate-renewal-account)
describe the scope. Local candidate only. No account changed, no signed
transaction, no media retrieval, no deployment and no scheduled task.

## Why 23 blocks

[Product 0.1.112](product-0.1.112-rollout-2026-12-28.md) packages 79 client
files and the manifest in a content-addressed archive (CAR). It has 114
internal blocks. The conservation inventory counts the **outer** storage
objects below. DotNS points to the app. It is a separate record.

| Required on Bulletin | Number | Combined bytes | Earliest expiry height |
| --- | ---: | ---: | ---: |
| App data chunks containing the archive | 21 | 11,470,319 | 2,445,000 |
| Storage root listing those chunks | 1 | 1,055 | 2,477,621 |
| Separate Product icon | 1 | 21,020 | 2,416,231 |
| **Distinct dependencies** | **23** | **11,492,394** | **2,416,231** |

A full upload would have stored 11,492,394 bytes. The deployment spent
13 operations and 3,578,018 bytes after reuse. The ten reused objects
remain in the inventory. No track, package-manager dependency, wallet
credential or DotNS transaction is included in those 23.

## Same finalized state, three read-only checks

At `wss://bulletin-paseo.tservices.es:8443`, genesis
`0xe101f0fa4627d29a257645e02be86d80378fea1a2bf8fa6a918d150ebc760a59`,
the comparison pinned finalized head **2,280,237**,
`0x3c0998a1ee5052e7538b84040ead4f2ccac4283399c920f9689f4ce00eb47d12`.
The harness passed that same finalized head to
[`checkBulletinRenewal`](../../../../services/api/src/services/bulletinConservationRpc.ts)
for each run. Each requested dependency had a matching position and no
existing registration. Each `can_renew` call evaluated one digest against
the same initial state. No call consumed any budget.

| Declared set | Candidate payer | Eligible individually | Overall |
| --- | --- | ---: | --- |
| Public metadata of *street scriptures*, two blocks, 1,196 bytes | Music writer `5DnPdz…XEdca` | 0/2 | Critical. No current grant returned. |
| Identical metadata | Product pool `5DDa6W…7BJ` | 2/2 | Critical. The existing music reserve still applies. |
| App and icon | Product pool | 23/23 | Critical. The app alone misses the operation reserve by 12. |

The metadata comparison probes an alternative payer without touching audio.
It preserves the original inventory reserve of 3,055 operations and
702,343,363 bytes even for the small subset. This floor covers broader
obligations. It cannot be used to price those two blocks. The test does
not authorize use of the app pool for music.

The Product grant showed **11** remaining operations and 66,754,433 bytes of
renewal headroom. Global renewal headroom was 1,099,485,771,373 bytes.
Both byte checks pass for the app. The 12-operation gap is Dotify’s own
margin for a complete pass. The runtime treats that counter as a priority
signal. No rejection of a twelfth operation was observed or predicted.
The grant expires at **2,365,103**, before the icon. With a 20,000-block
warning interval the report gives **2,345,103**. The reserve shortfall
already calls for review. These heights are historical observations.

## Limits and reproduction

An earlier [catalog observation](https://github.com/knzeng-e/dotify/blob/8fc3582675c7443e0b2cbc9755ea3ca0594ddebd/docs/backlog/implementation/evidence/bulletin-catalog-conservation-2026-12-28.md)
found no positions for the 257 declared *Adang Fobe* dependencies at its
sample. That observation cannot identify the source of a successful
playback or establish irrecoverable loss. No restoration was attempted.
The [delivery report](product-0.1.112-rollout-2026-12-28.md#bulletin)
records the music authorization expiry at 2,257,960.

Use the private inventories from deployment and publication, with the
original floor intact. Run the operator procedure on each at a fresh
finalized hash. Compare payers at one hash before drawing a conclusion.
The endpoint is trusted for finality and metadata. The observed Bulletin
spec version was 2,005,005. The retention and authorization periods both
read 201,600 blocks. Their start heights differ. The 2,097,152-byte
runtime transaction limit does not raise Dotify’s stricter per-block limit.

At `64037f8a80099d135308fd58cc86432aac7321e6`, Node 22.13.1,
`services/api` typecheck, build and all 720 tests passed (237 s).
Coverage includes missing grants, malformed responses, registration,
deduplication, separate budgets and expiry order. In `web`,
`npm run test:product-deploy-environment` passed 147 deployment and
13 reader tests, including the simulated Host response cases for TrUAPI
0.25, 0.26, 0.29 and 0.31. No shipping Host allocated resources.

Next, rehearse a separately authorized synthetic graph with a dedicated
renewal account. Capture finalized receipts, future expiry movement, cold
byte validation, authorized playback and denial. Keep publication,
renewal and recovery evidence distinct.

## Local compatibility checks

At `7d34bf0ffd7128795b7102ffc18ace887bf2e925`, two independent
`git merge-tree --write-tree` checks produced clean trees. Each was tested
in isolation with Node 22.13.1. Neither branch was changed or deployed.

- [#568](https://github.com/knzeng-e/dotify/pull/568) at
  `8fc3582675c7443e0b2cbc9755ea3ca0594ddebd`. API typecheck and build
  passed. The first local archive omitted the shared Bulletin receipt
  fixture. After including `research/bulletin-prototype/fixtures` from the
  same tree, all 32 conservation, catalog and Product inventory tests passed.
- [#567](https://github.com/knzeng-e/dotify/pull/567) at
  `ecebc28e23298ff0d2dfbca6c34adfa2f5d156b2`. Chromium passed all 16
  `continuous-player.spec.ts` cases with synthetic audio. Physical
  device acceptance remains separate.

On the candidate alone, Web lint and format checks passed. The visible
[roadmap](../../../index.html) fit 320, 390 and 1,440 CSS pixel widths
in local Chromium and WebKit with external requests blocked.
