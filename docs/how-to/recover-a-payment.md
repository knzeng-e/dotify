# Check a pending payment

A wallet approval, a submitted transaction, finality and a verified Dotify
receipt are different steps. A slow or unavailable read does not prove that
money was sent, received or lost. Keep the original reference and check that
attempt before starting another.

## Gifts and tips

If a Room tip stops at **Checking the Room tip**, review the split again
after the connection returns. If the split changed, check who receives what
before confirming. A notice saying no payment was sent applies to that
review only. Once the wallet opens, check its activity first.

If the host switches tracks during confirmation, reopen the tip on the
original track with the same account. The next song has its own receipts.
An unconfirmed chat post is separate from the payment. Do not send a
second tip to make a message appear.

1. Reopen the same gift or track-tip action with the account used for the
   original attempt. If sign-in interrupted the form, its draft resumes with
   the connected identity and a fresh quote before approval.
2. Use **Check status again** when offered. This reads the existing attempt;
   it does not request a new payment signature or resubmit it.
3. Open **Technical details** for the contribution reference, transaction link
   and the uncertainty reported by the previous check.
4. If a native Product transaction has a hash but no usable block reference,
   follow **View transaction**. Enter the explorer's block number in
   **Check receipt block** when offered. This is only a location hint: Dotify
   still verifies the finalized transaction and matching receipt.

After submission, the application runs bounded status checks, pauses them while
the page is hidden, and stops after six retries to limit shared RPC load. Closing
the sheet does not cancel a transaction. Reopening it or using the status action
can resume checks; after a reload, use the same account and contribution action.

**Checking payment status** can mean there is no usable transaction reference.
**Checking contribution receipt** can mean finality is known but the matching
contract event has not been verified. Neither label means failure. A successful
contribution requires a matching finalized receipt, not elapsed time alone.

Product native contributions verify the transaction's contract events from its
canonical finalized block. An Ethereum log lookup alone does not establish a
native `Revive.call` payment. Gifts and tips are voluntary contributions; they
do not buy listening access.

## Classic listening access

In the [Studio and live rooms candidate](../backlog/lagon.md#studio-and-live-room-review),
open the wallet you paid with and select **Your collection**. This view
only lists payments Dotify can currently match to a release. An empty
collection is inconclusive. Keep the original payment reference.

Select the title to inspect its options. **Payment recorded** with **Access
not verified** means Dotify found a payment but could not confirm listening
access. Open the player and choose **Check access again**. This checks the
track without requesting another payment. Playback can resume if the check
succeeds. If access stays closed, keep the receipt and contact the operator
before considering another payment.

Reopen the original release with the original payer account. Follow the offered
access/status check. A confirmed transaction does not by itself open the audio:
the current runtime must confirm paid access and permission to play that release.
Inactive releases or changed access rules can still prevent playback.

**Payment confirmed** and **Playback unavailable** can appear together.
The payment went through, but the player could not start the track. Keep the
amount and proof shown on the receipt. Close it and use **Try again** in the
player with the same account. This requests playback and checks access again
without sending a second payment. If you already had access before this
attempt, Dotify tells you that it sent no payment.

If a new Product confirmation expires before a signed transaction reaches
Dotify, the receipt says **Confirmation request expired** and offers
**Try payment again**. A late response to that old request is blocked from
submission. Trying again is an explicit action, and Dotify checks access again
before requesting a fresh approval; it never resends automatically.

An ordinary transaction timeout is different: if a signature was already
returned, submission was observed, or the previous attempt predates this
protection, Dotify keeps **Check access again**. No transaction reference and
no paid access visible yet do not prove that a payment cannot still complete.
A status check must not claim inclusion without a confirmed reference. Keep
unknown older references for reconciliation rather than clearing app storage.

Classic payment references are scoped to the network/adapter, account, artist
runtime and track. The browser records an intent before requesting approval.
An uncertain attempt remains recoverable without asking for another payment;
see [access policy](../explanation/access-control-model.md) and
[royalty settlement](../explanation/royalty-settlement.md).

## Keep the recovery context

- Use the same deployment origin, account and network. Browser storage is
  origin-specific; another app origin, RPC scope or device may not see the journal.
- Preserve the reference before clearing browser data. The journal contains
  recovery metadata, not signing keys, content keys or a granted entitlement.
- Avoid concurrent contribution attempts across tabs when Web Locks are
  unavailable. Storage failures block new payment attempts instead of silently
  discarding recovery information.
- A build or a browser fixture does not validate native signing, fees or actual
  settlement. Operators must retain candidate-bound physical Host evidence.

If reads remain unavailable, keep the pending reference for diagnosis rather
than interpreting a timeout as failure. For operator checks, use the
[deployment runbook](../operations/deployment-configuration.md) and
[native contribution design](../design/native-contributions.md).
