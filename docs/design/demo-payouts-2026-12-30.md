# From a listener’s credit to an artist’s share

30 December 2026 · [#408](../backlog/product-cash-access-settlement.md) and
[#406](https://github.com/knzeng-e/dotify/issues/406). Local research.
No money moves. The exercise uses DEMO units on a disposable Hardhat network.

## A completed stream does not identify a payment

A listener deposits 1,250 units. Another listener requests a return of the
same amount. Which direction did the value move? In the pinned TrUAPI 0.31.0
types, a V1 CoinPayment completion from either stream contains a cleared
quantity and a reference. Both codecs produce exactly the same bytes from
the [same synthetic item](../../contracts/evm/experiments/editions/test/shared-status.json).
It cannot name a beneficiary, prove which order was paid or authorize playback.

The [offline checker](../../web/scripts/product-cash-tip-feasibility.mjs)
interprets already decoded V1 values. It checks unsigned 32-bit quantities,
the shape of references and known errors. It requires positive observations
to include distinct coin keys. This last condition is a local evidence rule.
The checker never verifies a clearing root or infers an exchange rate. It
keeps access, tipping and further payment disabled even for a well-formed
completion. The [TrUAPI protocol](https://developers.polkadot.com/reference/apps/protocol/truapi/payment/)
and [CASH overview](https://developers.polkadot.com/apps/architecture/money/)
provide context. The lockfile and exercised codecs define the test.

## What the local desk can establish

The [order book](../../contracts/evm/experiments/editions/privateOrders.ts)
records a deposit, a credit balance, a committed purchase and allocations.
The [settlement journal](../../contracts/evm/experiments/editions/privateSettlement.ts)
uses the same SQLite transaction boundary. The first reservation alone emits
a command. A repeat observes the existing state.

| Operation | Who can direct it | What is reserved |
| --- | --- | --- |
| Pay a beneficiary | The exact paid allocation fixes the recording, role, recipient, amount and order commitment | That share alone, with no change to gross earnings |
| Cancel an unissued order | The original test contract must record cancellation | Restore the held internal credit once |
| Return unused credit | The listener signs their own destination, amount, treasury, nonce and time window of at most five minutes | The available balance decreases once |

Funding, withdrawals and payouts have separate identities. A listener choosing
a nonce cannot take the ID of an artist’s payout. References and settlement IDs
are consumed **across** these purposes, including valid identifiers found in
a disputed observation attributable to the command. The first owner is retained.
Older deposit references still count after reopening the private ledger.

A separate synthetic observer must match the complete command and confirm
canonical finality. A partial return, inconsistent evidence or loss of finality
holds the amount for review. A recheck first places a previous confirmation
on hold durably. A crash during that read cannot leave a stale confirmation in
the totals. A delayed success cannot override a newer observation. A missing
reply never leads to a second automatic transfer.

Every amount in the audit is an integer. The balance equation is

```text
deposits = spendable credit + pending purchases + shares still due
         + reserved or disputed transfers + confirmed payouts + confirmed returns
```

## Verification and limits

Source `6a90ecf464b4d2001e9834ffaa87a2bcc4cee223` on `b2bba975`.
In `contracts/evm`, `npm run test:editions` passed 31 checks including
15 [settlement cases](../../contracts/evm/experiments/editions/test/settlement.ts).
These exercised separate connections, stale results, failed writes, restarts,
withdrawal consent, conflicting proof identities and balances beyond the
safe JavaScript number range. The 137 ordinary contract tests and formatting
also passed. In `web`, the feasibility, Product CASH settlement and SDK
compatibility commands passed 17, 26 and 52 checks respectively.

The journal links accounts, orders, recordings and receipts. Keep it private.
Its proof index grows with distinct observations. Production would require a
reviewed retention and recovery policy, independent receipt and beneficiary
verification, a responsible operator for contested transfers and working
merchant support on the target Host. No signer, public API, live cheque,
deployment, royalty transfer or listener entitlement is created here. The
browser rehearsal remains independent of this desk.
