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

## A late change at the wallet

[Follow-up b405a5aa](https://github.com/knzeng-e/dotify/commit/b405a5aa6a211f0e220dd2c92144346cd98b4fb0) passed type checking, build, 757 API tests and twelve recording journeys.
A first concurrent run exceeded a ten-second CLI test limit. The isolated
case and the full rerun passed without changing that limit. The final
wallet check rejected a changed finalized head and a wallet switch away
and back. Both stopped before sending and left the draft recoverable.

In the fictional Host, one decision scoped to a recording authorized
the first two signed calls. The reply to the second call was lost.
Repeated checks sent nothing. After 24 hours the receipt matched and
a second decision covered the remaining 64 calls. The 200-operation
reserve stayed unused. Revocation before broadcast stopped the send.
The test exercised a possible consent model. It gives no evidence that
a shipped Host supports such a scope or needs just two prompts.

## Cost across the portfolio

[Follow-up caf569da](https://github.com/knzeng-e/dotify/commit/caf569da8bc4f7fe52353238976a18d87d7d8426) passed API type checking, build, 767 API tests and 53 recording checks on Node 22. The signed rehearsal used generated audio and a deliberately compressed retention period of 1,024 blocks. These amounts test the calculation. A live quote must read that network’s actual period and the account’s portfolio.

| At the first approval on 31 August 2026 | Six months | Twelve months |
| --- | ---: | ---: |
| Review date at same-day completion | 28 February 2027 | 31 August 2027 |
| Immediate signed calls | 66 | 66 |
| Further renewal operations in the forecast | 83,952 | 169,323 |
| Operations required with the 200-operation margin | 84,218 | 169,589 |
| Store bytes | 1,454,699 | 1,454,699 |
| Renewal bytes including the 50,331,648-byte margin | 3,752,540,603 | 7,515,846,916 |

After the missing reply, 14 cycles elapsed on the first 780-byte block. One was prepaid. Thirteen consumed another 10,140 renewal bytes. The archive confirmed inclusion at its original block and the later paid state. The fresh decision covered the remaining 64 calls and one additional predicted renewal, moving the reviews to 1 March and 1 September 2027. No second registration was sent.

Tests also covered a later review for an existing recording, shared blocks with different deadlines, a missing grant, expiry during setup, changes before final readback and a stopped recording. The private observer reported the next debits without signing or changing the plan.

On 163 synthetic positions at distinct heights, bounded archive reads returned the same evidence as individual reads. Request counts fell from 497 to 22 for registered positions and 335 to 11 for absent positions. These are counts against a fixture. Response time and provider payload limits remain unmeasured.

## Decision

Keep the normal Studio writer. The call count above is specific to this
fixture. It would be unreasonable to ask an artist to approve every
operation individually. Count real prompts and qualify a bounded approval
mechanism before considering a rollout. No Host, PCF or network permission
was requested. No live storage, public catalog update, offline renewal,
device acceptance or disaster recovery was demonstrated.
