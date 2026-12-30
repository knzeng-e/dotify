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

The [local renewal review](../reference/artist-month.md) separates the end of each title’s inclusion from the end of the artist subscription. Moving a title to sale leaves the current paid period intact. A renewal covers the new selection. A catalog withdrawal stops playback. A holder can keep listening after a month ends when the copy still authorizes the recording and any required verification is current.

## One edition, distinct copies

The recording is the stable reference to a version of a track. The edition fixes the artist, runtime, manifest, ordered recording references, inclusion decisions and proof conditions. A separately sold track has its own edition. Changing a price changes the quote, not the identity of an otherwise unchanged recording. Never replace a purchased master or lower its download condition by editing metadata. Pause a conflicting offer and review a new edition.

An album sale issues one copy. Possession covers the included recordings together. It does not mint a second, independently transferable set of singles. A buyer who already holds one of the singles has two distinct sources of rights and therefore two counters for that recording. Transferring the album preserves that separate single. A subscriber who buys the album keeps the month through its end.

The local [ERC-1155](https://eips.ethereum.org/EIPS/eip-1155) experiment uses the [OpenZeppelin implementation](https://docs.openzeppelin.com/contracts/5.x/api/token/erc1155). A unique token ID is minted once with supply one per final test order. A quantity of interchangeable tokens for the same album cannot by itself distinguish a fresh copy from an exhausted one. ERC-721 plus an edition registry could also represent this model. ERC-1155 fits a shared artist catalog with batch transfers. Its standard events publicly expose wallet movements. Keep monthly listening, proof presentation, balances of downloads and perk use out of those events.

[ArtistCopies.sol](../../contracts/evm/experiments/editions/contracts/ArtistCopies.sol) runs only on the local chain. Its settlement fixture is an explicit test authority. It does not validate real orders. The artist can close sales. Issued copies remain distinct. Inclusion and holder checks alone never authorize a file. The contract stores a required tier, and every real ownership change increments a version, including operator and batch calls. This invalidates interrupted sessions even if a copy later returns to its first holder. Approved operators can move a token. They do not inherit download or proof rights.

## From a signed price to one copy

The [local order book](../../contracts/evm/experiments/editions/privateOrders.ts) has a narrower trust boundary than a public payment service. It runs on test network 31337 with fictional DEMO units. The [reader](../../contracts/evm/experiments/editions/localReader.ts) pins contract calls to a local block. Its configured registry, treasury deposits, proof observations and finality are fixtures. None is a way to accept a Host payment.

1. The test treasury observes a matching deposit once. The artist signs [terms](../../contracts/evm/experiments/editions/orderTerms.ts) with the receiving treasury, purpose, exact units, recipients and allocation per recording. Both signatures include the treasury address. A second ledger with another treasury cannot use either approval, even with access to the same artist registry. Each treasury still requires one authoritative journal across all its workers. The buyer signs a specific order, including any proof conditions. A new artist offer requires a new review. The ledger rejects duplicate funding, conflicting orders and shares that do not add up.
2. A monthly selection grants listening for a calendar interval anchored in UTC. A tip grants nothing. Neither issues a copy. A purchase holds credit in a pending order. Only its first reservation can request issuance. Until reconciliation, those units are unavailable for further spending or beneficiary earnings.
3. If the process stops, read the contract outcome for that commitment. Original issuance to the intended purchaser settles the exact copy, even if they have since given it away. An irreversible test cancellation releases the held credit once. A missing result leaves it held. Do not retry issuance, refund on timeout or use today's holder to infer yesterday's buyer.
4. An extension commits the debit and the counter change together. Beneficiary entries are amounts due in the exercise. Production still needs an independent final payment reader, authorized refund and payout paths, and recovery across service replicas.

This design keeps private listening out of the token transfer log. It introduces a trusted custodian of the test balance and a trusted issuer. A live service needs an explicit decision about that authority, audits of held funds, disputes, and how to resume on a different device. Direct artist payment would limit custody and require a separate means of recovering a finalized payment after failed issuance.

## A choice for each listener

In the [browser rehearsal](../reference/artist-month.md#make-and-pass-on-an-album)
the sender chooses the recipient explicitly and can withdraw the offer.
Only the recipient's selected test wallet can accept. An offer leaves the
current holder in control. A fresh review binds the copy number, ownership
version, inclusion, lifetime use and recharge counts, current recording
conditions and artist benefits. Sheet dismissal leaves the offer open.
On acceptance the rehearsal records one receipt per participant. The
recipient sees **Received** in the collection and player. A transfer has
no purchase price and does not create, extend or refund a subscription.

## Four downloads across all transfers

A copy can circulate without a transfer cap. If Alice uses three downloads of track A and none of track B, Ari receives one for A and four for B. Ari uses the last A and sends the album to Lou. Lou receives zero for A and four for B. Lou can still listen and receive eligible offers. No change of device, month, owner, approval or wallet signature replenishes that allowance.

The [private delivery experiment](../../contracts/evm/experiments/editions/privateDelivery.ts) keys consumption by network, contract, copy ID and recording. It exercises these steps with a local reader and SQLite.

1. Authenticate the requester separately. Read ownership, inclusion, transfer version, current availability and evidence for the same holder at a single pinned block. Production requires independently verified finality and freshness. A client cannot supply a trusted clock, account balance or accepted receipt.
2. When proof is required, require the correct context and subject. Accept only the supported Lite or Full policy. Refuse missing evidence, unknown statuses and stale or foreign evidence before allocating a slot. The proof never travels with the item and is checked again on continuation. The ledger does not store a personhood alias. Matching a wallet with its public transfers may still reveal relationships.
3. Reserve the first sequential range atomically before handing any protected bytes to an authorized stream. A duplicate full read, rewind or gap is refused. Continuations for the same request, holder and ownership version can advance for 15 minutes without another debit. Two competing final-slot requests can win at most once. The test models a reservation, not delivery confirmation. A failure after reservation needs reconciliation. A real service needs verified progress, interruption recovery, backup, a shared transactional ledger and a support process for disputed debits.
4. An optional extension restores four uses for **one exhausted recording on one copy**. Show its price and recipient first. An active unfinished session needs resolution first. Match purpose, asset, units, recipient, paying holder, copy, track, ownership version and exhausted cycle to the reviewed order and independent final receipt. Reject stale or repeated payments. Append the extension without erasing usage or minting a new token. If ownership changes during payment, suspend the credit and reconcile or refund. Never charge the next holder automatically.

### The file the artist offered

The local V2 agreement binds a recording to its file before the buyer spends
anything. At edition creation the contract records a commitment scoped to the
contract, recording, SHA-256 digest and byte length. It stores the ordered list
of purchased recordings and their listening routes separately from the whole
album. A recording outside the sale contributes no commitment. A new master
needs a new recording ID. Changing the edition name cannot rewrite a file.

The issuer and buyer both sign the included files, exact terms and allocations.
The [local reader](../../contracts/evm/experiments/editions/localReader.ts)
checks the selected recordings in order, holds a snapshot of the active offer
and rechecks the approved revision after reading the files. A revision remains
available until the artist withdraws it from the test registry. The adapter
must retire old terms explicitly. Reopening an order after a change requires
a new review. A month or tip contains no file commitment.

The same file commitment is required for delivery and extensions. An old copy
cannot silently switch to a replacement file on its first download. The more
restrictive of the edition and current proof conditions applies on each read.
Recording hashes can reveal a match with a file someone already knows.
The rehearsal proves agreement about bytes, with no assurance of ownership
of the music or its long-term availability. Start the new experiment with
fresh local contracts, signatures and ledgers. Existing test data has no
automatic migration.

The [local delivery adapter](../../contracts/evm/experiments/editions/masterDelivery.ts) seals generated bytes in independently authenticated segments. The holder signs the recording digest, size, copy, version and a commitment to a separate session secret. Start within two minutes. Each continuation checks the secret, signature, current rights and next offset. The adapter opens the segment inside the ledger transaction. Unavailable or corrupt ciphertext rolls back that step. A lost response after commit can still cost a slot. The adapter returns private bytes without handing the key to the caller. It has no public route.

The browser separately saves a synthetic test tone. It checks source availability before consuming a simulated use. Editable tab state and test receipts have no authority over the local contract or the live service.

## Protect the listener and artist

* **Proof before payment.** Show the condition next to each affected title. When an artist requires a verified person, use Full. [Lite attests an account](https://developers.polkadot.com/apps/architecture/identity/). Accepting Lite or Full is a separate, less restrictive choice. Offer a check before purchase or an explicit acknowledgment for a gift or deferred verification. Do not imply immediate access without proof. A failed proof leaves the balance intact. The [network guide](https://developers.polkadot.com/apps/concepts/networks/) describes operator-dependent Full availability. The [enrollment guide](https://developers.polkadot.com/apps/using-the-app/username-and-personhood/) describes invitation vouchers. Keep the [supported reader policy](../reference/personhood-status-policy.md) and [real Host verification](../backlog/implementation/W17-human-free-evidence.md) as release gates.
* **Transfer transparency.** Show remaining downloads and conditions per track before the handoff. A future marketplace needs an authenticated, short-lived balance quote visible to the recipient, protection against spending between quote and acceptance, and settlement reconciliation. Direct wallet transfers outside Dotify cannot guarantee an in-app preview.
* **Holder offers.** At zero downloads, a reusable preferred price can still follow a copy for as long as the artist honors it. A single admission stays spent after transfer or a text change. A different event needs a new campaign. The [local verifier](../../contracts/evm/experiments/editions/holderBenefits.ts) checks a signed, venue-bound challenge within sixty seconds, rechecks ownership, then consumes the challenge and any single admission together. Verification uses neither personal evidence nor download history. All desks for an event would need a shared authority. An offer for the lifetime of a particular person would require separate consent and rules.
* **File limits.** A transfer can end future service access. It cannot revoke saved files. A delivered decryption key or a full-quality playback asset also limits enforcement. Treat the four slots as a promise about official deliveries. Keep downloadable originals separate from playback derivatives if the artist needs a meaningful distinction. No copy-prevention claim.
* **Storage.** A storage allowance pays for persistence. It is independent of a listener’s credit and the counter. Budget the protected graph, artwork, album manifest, distribution, recovery and key continuity separately. Identify the retention term and the withdrawal, replacement and refund policy before sale. Neither a token nor unused downloads can restore an expired block or lost key. Do not sell indefinite delivery on a finite grant.

## Before any live sale

Keep the production listening and publishing work first. Confirm the authoritative registry and immutable recording IDs, withdraw and replace behavior, authorization of offline transfers, recipient disclosure and access to masters. Prove final settlement and royalty splits per recording, refund responsibility after failed issuance, ownership changes during orders, recovery after ledger loss, revocation on every protected request, and native Host and Web support. Complete an independent contract, key-service and privacy review. Transferable holdings must remain an explicit choice in a product where listening can remain private.
