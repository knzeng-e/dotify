# Two recording writers and one shared cover, 30 December 2026

[Candidate 66924448](https://github.com/knzeng-e/dotify/commit/6692444887f5c4b6106f14389b949eb823cf197f) · #523 · #288 · [Rehearsal](../../../operations/artist-funded-recordings.md)

## Local results

On Node 22 the locked API installation, type check and build passed.
All 757 API tests and six separate recording journeys passed. The fixture
used disposable signers, generated noise, three encrypted streams and an
archive. The signer verified each call against the pinned DevNet runtime.
Local substitutes supplied the directory, Host interface, finalized
blocks, grants, dispatch and retrieval.

- One recording had 33 distinct parts. It took **66 signed calls** to
  store them and prepay the first recurring cycles. The lost reply
  produced no repeat submission. The second artist finished independently
  during a shortage. Refilling the first artist's allowance let that
  artist finish on the original prepared bytes.
- Two recordings from one artist shared eight cover parts. The combined
  portfolio had 58 distinct parts. The prepaid window consumed no second
  debit. The following simulated window charged the union once. Removing
  the first title kept the shared registration until the second retired.
- Altered bytes, an invalid signature, changed terms, a lost registration
  and a stale grant blocked progression. The archive reader checked
  network, runtime, canonical position and inclusion. A partial withdrawal
  waited for previously prepaid work before the artist could stop it.

## When terms or registrations change

[Follow-up 91b56ae1](https://github.com/knzeng-e/dotify/commit/91b56ae1c64ad7ac53baa53a4d7301512f68fab5) passed type checking, build, 757 API tests and nine separate recording journeys.
Three added journeys cover a delayed or declined wallet decision, an interval
change after review and retirement during a sibling outage. A grant can be
unchanged while a shorter interval requires more renewals. A fresh review
was required. The simulated archive showed that both missing and expired
blocks may still have registrations. A withdrawal skipped a block only
after separately observing the absence of its registration at the same head.
An unresolved broadcast remained pending.

## Decision

Keep the normal Studio writer. The call count above is specific to this
fixture. It would be unreasonable to ask an artist to approve every
operation individually. Count real prompts and qualify a bounded approval
mechanism before considering a rollout. No Host, PCF or network permission
was requested. No live storage, public catalog update, offline renewal,
device acceptance or disaster recovery was demonstrated.
