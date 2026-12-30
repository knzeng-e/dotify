# A private review before giving someone a copy

Camille wants to give Ari an album. Camille has already used three of four
downloads on the first recording and the concert admission. Ari needs to
know both facts before agreeing. The artist still chooses the inclusions
and the proof required for each recording. A holder can give the same
copy again, including when every download is spent.

This [local edition experiment](artist-editions-2026-12-30.md) studies a
gift between two test wallets. It runs only on Hardhat 31337. The browser
rehearsal has its own fictional wallets and makes no call to this service.

## A decision by each person

1. **Offer.** The sender selects a copy and one recipient. The unsigned
   invitation contains public ownership facts and a random challenge. It
   reveals no usage. The holder signs a five-minute invitation allowing
   that recipient to see the balances and used admissions. The service
   checks the holder again. Neither this step nor reading the offer pauses
   use. The sender can cancel and the recipient can decline.
2. **Read.** The named recipient signs a one-use request. They see each
   recording in order, inclusions, remaining downloads, availability
   reported by the registry, current proof requirements and any supplied
   holder offers. The preview never asks either person for their proof.
   A separate eligibility check happens at delivery. An album copy
   covers an included subscription recording without a monthly payment.
3. **Choose.** Acceptance signs the exact terms, valid until the earlier
   of the invitation expiry and one minute after the review request.
   A new read supersedes an older review. One use, a recharge back to
   the same number, a redeemed ticket, a different recording or revised
   proof conditions all require a new decision. An accepted offer briefly
   pauses official file requests, extensions and single-use admissions
   for that ownership version. Standing offers do not consume a use.
4. **Transfer.** Only a separate wallet transaction moves the copy. The
   recipient signs a distinct request naming the transaction to check
   the private result once within the same window. Require a successful,
   canonical movement after acceptance, from that holder to this
   recipient, one unit at the matching event position, and ownership
   at exactly the next version. A different offer, a return trip or a
   replaced acceptance block invalidates that evidence.
5. **Afterwards.** Restoring the previous holder's wallet cannot open a
   stale range. The new holder can use remaining downloads immediately.
   A change after transfer and before observation is reported as a
   difference. An expired review only releases the pause. Confirm the
   current owner independently after an interruption. Neither a timeout
   nor a missing receipt establishes that the wallet transfer failed.

## Trust and limits

The [reader](../../contracts/evm/experiments/editions/localHandoff.ts)
reconstructs the ordered list, including excluded recordings, from a
successful publication and matches the contract's edition commitment.
It uses this build's contract ABI. With file commitments it verifies
the original's digest and size for each included recording. An excluded
title retains its place and listening policy with a zero commitment.
It needs no downloadable original. Any file details from another sale
stay out of this review. A trusted test registry supplies availability,
the current tier and the required file facts. The stricter of that tier and
the edition floor applies. Only the authenticated file path consults
personal proof. Active listings cannot guarantee retrievable bytes.

The [private service](../../contracts/evm/experiments/editions/privateHandoff.ts)
uses a single trusted clock and one SQLite writer boundary shared by
[delivery and admissions](../../contracts/evm/experiments/editions/copyLedger.ts).
It verifies signatures and observes the chain outside the lock. It then
compares terms, lifetime counts and ownership under the lock before
accepting. A later owner supersedes the pause. A delayed older read cannot
overwrite a newer recorded version. A lower time is refused. Multiple
instances with independent files or unsynchronized clocks are unsafe.

The local gift journal keeps commitments, short-lived challenges,
expiry, acceptance block and movement references. It prunes expired
invitations on a later operation. Usage, spent admissions, the clock and
version fences persist separately. Derived copy identifiers are linkable.
The wallet movement and account relationships are public. Keep all test
data disposable. No balance, proof, download claim or private offer goes
into the transaction.

An operator can temporarily delay the service. They cannot transfer the
copy. Direct transfers, including legitimate operator transfers, can always
occur outside this review. A matching movement alone cannot establish
that this interface caused it. No payment, resale, refund, irreversible
deletion of a saved file, public-chain finality or real grant follows from
these tests. Live use needs independently trusted identity, finality,
retention and authenticated recovery for the shared ledger.

## Restore a rehearsal ledger

Each copy has a history. An older backup may show a spare download after
the fourth one was used. The next holder should never inherit that mistake.

[Ledger custody](../../contracts/evm/experiments/editions/ledgerCustody.ts)
is isolated to the local Hardhat exercise. It introduces no hosted database,
deployment setting or public route.

1. For a **new disposable exercise only**, call `provisionLedger` with two
   new sibling directories on one private local filesystem. Keep the returned
   paths and random identifier under operator control, outside the backup. A
   missing binding, missing file or failed provision requires review. Never
   provision a replacement for a known collection.
2. Use `reopenLedger(binding)` for every durable connection. All processes
   must share the same history, witness, registered contract and trusted clock.
   The returned handle is private to the service. Raw SQLite handles cannot
   authorize use. The isolated `memoryFixture` helper is for unit tests only.
3. Before taking a copy or restoring it, stop all users of both files, close
   all handles and check for journals. Let SQLite finish any crash recovery
   with the original pair first. Copy just the closed primary file into private
   storage. Keep the second directory outside the restore set. For the
   rehearsal, replace the primary at its original path, owned by the operator
   with mode 0600 under its original 0700 directory. Never replace an open file.
4. Reopen with the original binding. When the check fails, stop delivery,
   receipt processing and admissions together. Recover the exact current
   primary from independent records or leave the exercise unavailable.
   Restoring the companion from the same backup defeats the check.

Both files participate in one [SQLite transaction](https://www.sqlite.org/lang_attach.html)
using a disk-backed main database, DELETE journals and EXTRA synchronization.
A writer first checks the binding, revision and logical digest under
`BEGIN IMMEDIATE`. The digest covers persistent tables, their contents and
schema. A change commits a fresh random revision in both files and updates
the witness digest. An unchanged schema check leaves a valid snapshot valid.
A failed commit discards the result and erases staged plaintext. The gift
clock and expiry cleanup commit before a reversible offer decision.

Only opaque commitments and a revision go in the witness. It still reveals
that activity occurred. The primary contains sensitive, linkable history.
Both files must remain private. The full scan is deliberately limited to
small fixtures. This detects a stale restore of either file, accidental row
loss and missing tables under cooperating writers. It cannot detect a joint
rollback, a compromised operator or an independently provisioned authority.
A live service still needs a single shared source of truth, independently
authenticated recovery and a scalable transaction journal.
