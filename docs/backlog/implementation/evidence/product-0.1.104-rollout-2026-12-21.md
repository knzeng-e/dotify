# Product 0.1.104 merchant qualification delivery — 2026-12-21

Product 0.1.104 is published on `dotify-test01.dot` from merged `dev`
`b5f6d36fc4e3f9156842948260589fce8760b0b5` ([#549](https://github.com/knzeng-e/dotify/pull/549)).
The standard frozen profile exposes the explicit read-only CoinPayment check
from #548. The iOS Host observation below establishes an unavailable merchant lookup.
Live CASH access/settlement remain open under [#406](../../product-cash-tip-feasibility.md) and
[#408](../../product-cash-access-settlement.md).

## Candidate and validation

- All 13 PR checks passed on `bf3296d1b249f5741034497e0c3cfa07ed3b253e`, whose
  Git tree is identical to the merged commit. The [unsigned release validation
  of that PR head](https://github.com/knzeng-e/dotify/actions/runs/50560116509)
  passed.
- Before signing, the merged commit passed 1,375 unit tests, production
  environment smoke, six live read-only DevNet endpoint checks and the Product
  journey harness (31 pass, 0 fail, 1 blocked, 1 not run). The latter two
  outcomes concern missing live payment and Room evidence. The exact frozen
  build embedded the merged SHA and app version. The pinned `pad` 0.20.0
  environment and live Product Remote Config matched the tracked resolvers.
- The [merged unsigned candidate workflow](https://github.com/knzeng-e/dotify/actions/runs/50695380670)
  was queued, and the [merged dev quality gates](https://github.com/knzeng-e/dotify/actions/runs/50695121310)
  were still running at publication. The owner authorized delivery after the
  local exact-source checks and the evaluated PR tree. No GitHub signing
  authority was used. The merged quality gates and exact-source unsigned
  candidate workflow both subsequently completed successfully.

## Authorized storage and domain publication

The owner approved a single 100-operation / 33,554,432-byte Products Devnet
storage grant for public pool account `//deploy/0`
(`5DDa6Wx3AV7UNCF7rf7dvHuU29Q6scojoQMohpMnCUiQN7BJ`). The existing pool grant
had expired. The [documented shared DevNet authorizer](https://docs.polkadotcommunity.foundation/guides/build-and-publish/#deploying-without-your-own-key)
`//Eve` held an active authorizer entry with sufficient quota. The submitted
authorization finalized at Bulletin block 2,163,503, extrinsic
`0x1181274a800489475173719521d5ba479379c647a2311dd85ba809556328de91`.
The `AccountAuthorized` event, successful system event, exact grant counters and
matching authorizer debit were verified independently. `dotns` 0.8.0 reported
an unsuccessful post-finality check; the grant had applied, so no repeat was
submitted. The actual `pad` 0.20.0 quota reader returned the correct allowance.

| Bulletin allowance | Before publish | After publish |
| --- | ---: | ---: |
| Remaining operations | 100 | 89 |
| Remaining store bytes | 33,554,432 | 30,333,149 |
| Expiration block | 2,365,103 | 2,365,103 |

The 11 operations and 3,221,283 stored bytes match the offline incremental
estimate. The upload reused the existing icon and retained data blocks; all
20 outer blocks were confirmed finalized. The remaining grant was read at
finalized Bulletin block 2,163,635. Storage-account authorization and stored
content retention are separate obligations.

The owner separately approved Product publication and supplied the owner
signer through a masked local prompt and private, one-use FIFO. Its derived
address matched the finalized owner of both names before upload. The signer
process exited successfully; the FIFO and temporary handoff scripts were removed.
The public pool handles storage; the DotNS owner signs the name updates.

| Write | Finalized transaction |
| --- | --- |
| Phase A data | `0x35f789b79a111d73d4e47b97af735d805470772cf1702bdc8e646f7cb2ec1fe3` |
| Phase B and storage root | `0x3e96e6875895e04de6779b7134ddce34fa62d4ec8232d6cfa83aee735db3b41b` |
| Root name contenthash | `0xbbba2155d3605f62b29f2a1da7b4de61a1ab2b7c04552c259ae018a941315add` |
| App name atomic contenthash/executable record | `0xbf9170f3d150308674b9395340e9775b0eacde6e024063722fb9cf501bec2065` |

## Independent public readback

At finalized Paseo Asset Hub block 17,291,646 (`0xd8c6932c0ce8ade22afa08e4413de197feb6e2b682c4c7ee8fe7c590827eca75`),
`dotify-test01.dot` and `app.dotify-test01.dot` resolved to the same storage CID.
The executable record reported `[0,1,104]`. Public gateway retrieval verified
the root and 19 external data blocks, reconstructed the 11,113,684-byte CAR,
validated all 112 inner block hashes and compared all 79 served files against
the local publication build. The delivered JS contains the exact merged SHA;
the icon bytes also match the tracked icon. The check completed at 23:50:15 UTC
on 20 December (00:50 Paris, 21 December).

| Artifact | Identity |
| --- | --- |
| Product storage CID | `bafybeihv67mkeqaqnqfwu2tub6nxoosvmknygz45obu3dicx63y7jrpnqm` |
| Site directory CID | `bafybeicqtpvapp3re3a55ovl44dpl63ybodkpuh4s74wfsqmogi7dmbbfi` |
| Icon CID | `bafk2bzaceb5a24aw46nbagjxrbygn5vw5r4m5hncqwoyf3lcxz2pehhwljc4k` |
| CAR SHA-256 | `046f3c52cbc6809d13d09a79dc74f2facb4e57903e5a891a8070ef7d8a3a3024` |
| Rollback version | `0.1.103`, source `682302c28a7135a9d4e045c447235a18f660bd8f` |
| Rollback storage CID | `bafybeiacw3owaak5z6cwuxjovxlsrdzo66bt52gkg62r7fhgeto6ctrso4` |
| Rollback CAR SHA-256 | `7a8021b571ffab6c49d7e5b27ebc732d473e1d95eda4b3bf7aed40d5aafcd58d` |

Before publication the prior CAR was fetched from the public gateway and
matched its recorded hash. Retain the exact old and new artifacts for any
separately approved rollback. This rollout updates the Product executable and
its name records. The API, signal, artist runtimes and musical media were not
redeployed. The standard profile activates no direct CASH trial.

## Physical Host observation, 21 December

The owner supplied an About Dotify screenshot and copied app details from
Polkadot App 0.10.0 (25), iOS, reporting Host Runtime 0.31.0. The copied report
identifies Dotify Product 0.1.104, clean build
`b5f6d36fc4e3f9156842948260589fce8760b0b5`, matching the deployed source. It
also reports the selected managed progressive AAC path, which identifies the
reader but is not an audible playback observation. The screenshot shows the ordinary payment
status lookup recognized for an unused reference and the merchant check button
available. In the same session, the owner explicitly ran the merchant check
and reported `Merchant purse lookup is unavailable in this Host.` The screenshot
and copied details are retained privately.

The [CoinPayment probe](../../../../web/src/features/productHost/coinPaymentProbe.ts)
maps the displayed sentence to `unsupported`. That classification covers a
missing SDK reader/method or a top-level `Unsupported` response. The displayed
result cannot distinguish these causes. It is separate from the V1
`UserAgentCapabilityUnavailable` result. The ordinary payment-status check is
recognized; the merchant read is unavailable on the observed target.

**No-go for live CASH artist subscriptions and purchases on this Host.** The
[TrUAPI Explorer](https://paritytech.github.io/trinity-user-agents/) documents the
CoinPayment protocol surface. Installed Host support still needs a successful
read on an identified compatible Host. Recheck when there is a relevant Host
or SDK implementation change, or on another supported physical Host. The
separate [direct gift rehearsal](../../../operations/product-devnet-deployment.md#direct-cash-rehearsal)
still requires explicit consent with visible recipient and units, independent
recipient receipt and separate authorization. It cannot certify paid access,
beneficiary splits or subscription settlement. No purse, payment, refund or
entitlement was created during this observation.
