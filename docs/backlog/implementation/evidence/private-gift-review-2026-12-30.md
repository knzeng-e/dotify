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
