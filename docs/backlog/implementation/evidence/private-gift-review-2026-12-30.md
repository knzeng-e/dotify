# Private gift review, 30 December 2026

[Candidate 2968a729](https://github.com/knzeng-e/dotify/commit/2968a7298ba9d0d247a4a1c039cd07c7f2e915fa) · #408 · [Design and limits](../../../design/private-gift-review.md)

In `contracts/evm`, `npm run test:editions` passed TypeScript and 33 local
Hardhat tests with disposable SQLite files and test wallets. Seventeen
cases cover the reader and gift service. They check the original running
order, matching batch positions, a replaced block and independent read,
accept and receipt signatures. The transfer carried the remaining count
and a spent ticket to the next owner. The new holder supplied personal
proof only for the protected recording. A stricter registry policy and
unavailable recording were enforced at delivery too.

Two database connections raced a last download against acceptance. Exactly
one won. A reopened connection refused usage within the accepted window,
including a continuation, both recharge paths and a concert admission.
A later movement enabled the new holder. Delayed former-holder evidence
failed. Using four and recharging back to four invalidated the old review.

The same suite on a disposable integration of `a6461e07`, #585
(`f093984f`), #587 (`a1c89879`) and `2968a729` passed 54 cases, including
the original file commitment and test treasury. The 137 ordinary contract
tests and formatting passed. No feature branch was merged by this check.
This evidence covers local execution only. No public asset was issued,
stored or transferred.

## Check history before giving a copy

[Candidate b3fb2cf3](https://github.com/knzeng-e/dotify/commit/b3fb2cf37a555ab690ba4e3c5ef71b6c5298e3a1)
passed the same command with 45 cases. See
[the recovery procedure](../../../design/private-gift-review.md#restore-a-rehearsal-ledger)
for the trust boundary.

Two connections tried to spend the last use of one recording. Exactly
one succeeded. After a concert admission and a local contract transfer,
restoring the primary from before that fourth dispatch failed. Restoring
only the older witness also failed. The current pair reopened successfully.
The recipient could still use a different recording on that album. The
first recording and the spent ticket stayed exhausted.

A failed witness write erased the staged synthetic bytes. The retry
counted once. Failed admission and extension checks left the ticket,
credit, usage and artist proceeds unchanged. A retry of the same paid
extension across restart did not debit again. Both existing connections
refused a selectively deleted row. Raw and unbound files could not create
replacement tables.

The same suite passed 73 cases on a local integration at `c741c221`
including #585 (`2f464f6e`), #587 (`133f11df`) and `b3fb2cf3`.
These results cover a cooperative single writer boundary and a separately
retained witness. They cannot establish production recovery or durability
when both files are lost together.
