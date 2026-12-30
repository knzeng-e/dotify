# Artist editions, transfers and downloads

30 December 2026 · Local product and contract experiments. [Try the rehearsal](../reference/artist-month.md#make-and-pass-on-an-album) or [review local evidence](../backlog/implementation/evidence/artist-editions-2026-12-30.md). No live entitlement, sale, deployment, ticket or benefit is issued. This work runs alongside the production requirements in [#408](../backlog/product-cash-access-settlement.md). Existing [paid listening](../reference/paid-release-access.md) remains unchanged.

## Decide what travels with the music

An artist can include a recording in a monthly selection, an album, a sale or several of these. Seeing a title on the sleeve does not confer access. The artist must identify what a buyer receives. Show the complete running order, the purchase mask, any proof requirements, overlap with existing purchases and the total before confirmation. Do not silently discount or charge for separately held tracks.

| Listener’s position | Listening while active | File from Dotify | Holder offers |
| --- | --- | --- | --- |
| Monthly subscriber alone | Included tracks for the paid period | None | None through the month |
| Current holder of an included track, including a subscription track | Independent of the subscription | Up to four per copy and recording | As offered |
| Holder of an included track requiring proof | With the required personal verification | With the holder’s own current evidence and a remaining slot | Independent of download balance |
| Verified person without a copy | Free listening when the artist enables it | None | None through verification |
| Track on the album but excluded from the purchase | Its own listening rules | None through this album | No separate track certificate |
| Holder at zero downloads | Same listening rules | Wait for an optional paid extension | Still eligible |
| Previous holder | Only through independent rights | None through the transferred copy | None through that copy |
| Room guest | Live moment only | None | None through the Room |

The issuer defines what the certificate grants. Dotify never treats holding it as ownership of the recording copyright, control of the artist runtime, a royalty share, permission to redistribute files or a settled subscription. Each artist sets a monthly amount. The listener chooses artists and confirms each renewal. Simulated listening credit can be reserved, returned, spent on a selected month, a purchase or an extension. Merely funding a purse does not cause a purchase.

## One edition, distinct copies

The recording is the stable reference to a version of a track. The edition fixes the artist, runtime, manifest, ordered recording references, inclusion decisions and proof conditions. A separately sold track has its own edition. Changing a price changes the quote, not the identity of an otherwise unchanged recording. Never replace a purchased master or lower its download condition by editing metadata. Pause a conflicting offer and review a new edition.

An album sale issues one copy. Possession covers the included recordings together. It does not mint a second, independently transferable set of singles. A buyer who already holds one of the singles has two distinct sources of rights and therefore two counters for that recording. Transferring the album preserves that separate single. A subscriber who buys the album keeps the month through its end.

The local [ERC-1155](https://eips.ethereum.org/EIPS/eip-1155) experiment uses the [OpenZeppelin implementation](https://docs.openzeppelin.com/contracts/5.x/api/token/erc1155). A unique token ID is minted once with supply one per final test order. A quantity of interchangeable tokens for the same album cannot by itself distinguish a fresh copy from an exhausted one. ERC-721 plus an edition registry could also represent this model. ERC-1155 fits a shared artist catalog with batch transfers. Its standard events publicly expose wallet movements. Keep monthly listening, proof presentation, balances of downloads and perk use out of those events.

[ArtistCopies.sol](../../contracts/evm/experiments/editions/contracts/ArtistCopies.sol) runs only on the local chain. Its settlement fixture is an explicit test authority. It does not validate real orders. The artist can close sales. Issued copies remain distinct. Inclusion and holder checks alone never authorize a file. The contract stores a required tier, and every real ownership change increments a version, including operator and batch calls. This invalidates interrupted sessions even if a copy later returns to its first holder. Approved operators can move a token. They do not inherit download or proof rights.

## Four downloads across all transfers

A copy can circulate without a transfer cap. If Alice uses three downloads of track A and none of track B, Ari receives one for A and four for B. Ari uses the last A and sends the album to Lou. Lou receives zero for A and four for B. Lou can still listen and receive eligible offers. No change of device, month, owner, approval or wallet signature replenishes that allowance.

The [private delivery experiment](../../contracts/evm/experiments/editions/privateDelivery.ts) keys consumption by network, contract, copy ID and recording. It exercises these steps with a local reader and SQLite.

1. Authenticate the requester separately. Read ownership, inclusion, transfer version, current availability and evidence for the same holder at a single pinned block. Production requires independently verified finality and freshness. A client cannot supply a trusted clock, account balance or accepted receipt.
2. When proof is required, require the correct context and subject. Accept only the supported Lite or Full policy. Refuse missing evidence, unknown statuses and stale or foreign evidence before allocating a slot. The proof never travels with the item and is checked again on continuation. The ledger does not store a personhood alias. Matching a wallet with its public transfers may still reveal relationships.
3. Reserve the first sequential range atomically before handing any protected bytes to an authorized stream. A duplicate full read, rewind or gap is refused. Continuations for the same request, holder and ownership version can advance for 15 minutes without another debit. Two competing final-slot requests can win at most once. The test models a reservation, not delivery confirmation. A failure after reservation needs reconciliation. A real service needs verified progress, interruption recovery, backup, a shared transactional ledger and a support process for disputed debits.
4. An optional extension restores four uses for **one exhausted recording on one copy**. Show its price and recipient first. An active unfinished session needs resolution first. Match purpose, asset, units, recipient, paying holder, copy, track, ownership version and exhausted cycle to the reviewed order and independent final receipt. Reject stale or repeated payments. Append the extension without erasing usage or minting a new token. If ownership changes during payment, suspend the credit and reconcile or refund. Never charge the next holder automatically.

The UI and the contract are separate rehearsals. The browser only saves a synthetic test tone. It checks source availability before consuming a simulated use. The private laboratory returns byte ranges only, without serving media. A new browser tab, editable local state or local test receipt is never payment or ownership evidence.

## Protect the listener and artist

* **Proof before payment.** Show the condition next to each affected title. When an artist requires a verified person, use Full. [Lite attests an account](https://developers.polkadot.com/apps/architecture/identity/). Accepting Lite or Full is a separate, less restrictive choice. Offer a check before purchase or an explicit acknowledgment for a gift or deferred verification. Do not imply immediate access without proof. A failed proof leaves the balance intact. The [network guide](https://developers.polkadot.com/apps/concepts/networks/) describes operator-dependent Full availability. The [enrollment guide](https://developers.polkadot.com/apps/using-the-app/username-and-personhood/) describes invitation vouchers. Keep the [supported reader policy](../reference/personhood-status-policy.md) and [real Host verification](../backlog/implementation/W17-human-free-evidence.md) as release gates.
* **Transfer transparency.** Show remaining downloads and conditions per track before the handoff. A future marketplace needs an authenticated, short-lived balance quote visible to the recipient, protection against spending between quote and acceptance, and settlement reconciliation. Direct wallet transfers outside Dotify cannot guarantee an in-app preview.
* **Holder offers.** An artist can show an offer to current holders even with zero downloads. A reusable preferred price can follow ownership for as long as the artist honors it. A concert admission or one-time discount needs its own consumption record per event, offer and copy, including all transfers. A personal lifetime reward would need a separate explicit rule. Do not promise it by default. Verify eligibility on use with narrowly scoped, short-lived evidence. A screenshot is insufficient. The local interface demonstrates offer display only.
* **File limits.** A transfer can end future service access. It cannot revoke saved files. A delivered decryption key or a full-quality playback asset also limits enforcement. Treat the four slots as a promise about official deliveries. Keep downloadable originals separate from playback derivatives if the artist needs a meaningful distinction. No copy-prevention claim.
* **Storage.** A storage allowance pays for persistence. It is independent of a listener’s credit and the counter. Budget the protected graph, artwork, album manifest, distribution, recovery and key continuity separately. Identify the retention term and the withdrawal, replacement and refund policy before sale. Neither a token nor unused downloads can restore an expired block or lost key. Do not sell indefinite delivery on a finite grant.

## Before any live sale

Keep the production listening and publishing work first. Confirm the authoritative registry and immutable recording IDs, withdraw and replace behavior, authorization of offline transfers, recipient disclosure and access to masters. Prove final settlement and royalty splits per recording, refund responsibility after failed issuance, ownership changes during orders, recovery after ledger loss, revocation on every protected request, and native Host and Web support. Complete an independent contract, key-service and privacy review. Transferable holdings must remain an explicit choice in a product where listening can remain private.
