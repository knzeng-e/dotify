# Native gifts, work tips and direct allocations

## Room credit candidate

An [explicit publishing runtime and recording hash](../explanation/listening-rooms.md#whose-credits-are-these)
replace earlier automatic recovery by hash. Keep #229 open for
[matched delivery checks](../operations/deployment-configuration.md#room-credits-and-tips-229-532)
and live acceptance of the approved policy and receipts.

## Execution alignment, 2026-11-09

Issue #229 stays open in **Next** as supporting acceptance. The [selected execution order](implementation/listening-and-publication-readiness.md) gives #407 publication latency, #395 Room startup and #388 artwork priority. Native PAS contribution implementation and its remaining activation/receipt/policy acceptance are retained. CASH tips are separate research in #406, followed by access settlement #408; no payment or artist-policy action follows from scheduling.

Project 5 owns workflow status. Partial delivery remains In Progress; this phase change neither closes acceptance nor starts a parallel implementation.

## Room payment continuity

The [Room review](../design/native-contributions.md#reviewing-a-room-tip)
candidate tests a change of host share before wallet handoff, the recovery
of an earlier track's tip and a separate, optional chat post. Verify the
actual split on both Web and Product with the approved runtime before
closing #229. Simulated receipts leave that acceptance open.

## Current reconciliation, 2026-10-23

The #230 implementation and receipt/continuity corrections are merged.
#324 adds room-policy preparation, automatic public authority lookup and scope
validation. Product 0.1.60 includes the client, but its publication does not
redeploy signaling or activate the new contribution facet. #229 stays open for
coordinated real tip/receipt/chat and policy acceptance with the actual artist
runtime. No authority change, owner-approved facet cut or repeat funded payment
is authorized by this backlog reconciliation.

Owner-authorized scope, 2026-10-01. Branch: `feat/native-gifts-tips`.
Base: `d75b0385cde473962b112de92eb13aa01263bb5d` (dev CI passed).

GitHub issue: [#229](https://github.com/knzeng-e/dotify/issues/229).
Project metadata: P1 / Cultural propagation / Now / Work.

## Outcome

Make gifts a native artist-profile action and tips a native work/player action.
Voluntary contributions do not buy listening access. Free works retain their
registered beneficiaries. The artist can direct personal gifts and their own
tip portion to multiple recipients during a scheduled interval. Optional host
sharing is deducted from the whole room tip before its remainder follows the
work's registered rights split.

## Acceptance

- Remove the donation build flag; capability failures stay explicit.
- Quote the exact recipient distribution before signature; reject stale quotes.
- Date every contribution using chain inclusion time; expose finalized receipts.
- Preserve collaborators, paid access, Diamond storage and content-key binding.
- Directly settle recipients, retaining rejected transfers as individually claimable.
- Persist uncertain intents across reloads; recovery never submits another payment.
- Bind room tips to the connected host, room instance, work and payer.
- Broadcast only receipt-verified tips, once per contribution, to current room chat.
- Show gift/tip totals, work totals, recipients, campaign references and claims.
- Provide scheduled policy editing in Rights and account history in You.
- Test financial boundaries, upgrades, failures, guest rooms and responsive UI.

## Boundaries

Campaign references group receipts; they are not organizer accreditation or proof
of charitable impact. Ambassador profiles, alternate host payout addresses,
campaign membership/governance, matching funds and reputation remain later work.
No PVM rewrite, CASH activation, production deployment or funded transaction is
authorized by this implementation ticket.

## References

- [Design and operational contract](../design/native-contributions.md)
- [Evidence](implementation/evidence/native-gifts-tips.md)
- [Deployment configuration](../operations/deployment-configuration.md)

## October 18 follow-up

Owner-approved room presence, optional invitation identity, reversible Hide and
contribution continuity are tracked in [the shared evidence note](implementation/evidence/room-presence-tip-continuity-2026-10-18.md). This does not close outstanding
physical Host/location or funded-receipt acceptance gates.
