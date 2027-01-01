# Native contributions

## Product contract

A gift supports an artist profile. A tip identifies a work, independently of
its access mode. Neither grants access or changes an existing purchase. The
profile gift scope is the zero content hash; a tip uses the registered hash.
Free releases now use the same beneficiary editor as other works. Previously
published splits are immutable and are not silently reconstructed from credits.

The artist can set a purpose, recipient allocations, campaign reference and
start/end times. Times entered in the console are local; contract comparisons
and receipts use Unix seconds. End is exclusive. Outside the interval, the
artist receives their portion without host sharing or campaign attribution.

For a 10-token room tip with a 20% host share, the host receives 2 first. The
remaining 8 follows the work's 70/30 rights split: 5.6 to the artist portion
and 2.4 to the collaborator. Artist-chosen destinations divide only the 5.6.
Unassigned value and rounding dust return to the artist. A host can tip; no reputation or matching subsidy is
earned by doing so. At most 16 additional destinations can be configured.

## Runtime authority and settlement

`MusicContributionsPallet` is inherited by `MusicRoyaltiesPallet` so the existing
owner-confirmed royalties upgrade path can install its six new selectors.
`LibMusicContributions` owns a new namespaced slot. No existing storage changes.
Profile settings belong to the runtime owner. Work settings belong to the
original registrant, preserving the distinction from NFT and runtime ownership.
The profile gift UI refuses a runtime whose owner no longer matches its named
release artist. Future artist-directory/profile succession needs its own design.

Quotes bind chain, runtime, contribution intent, amount, host/room, allocation,
campaign, active interval and policy version. The transaction recomputes the
quote and rejects a changed digest. Each sender/intent can settle only once in
that runtime. Separate intents allow deliberate repeat tips. A 10-minute client
quote expires; the contract also refuses expiries more than 30 minutes ahead.

Each recipient receives a gas-bounded native transfer. Failure leaves a balance
under contribution ID plus recipient. Only that recipient can claim. A claim
that fails reverts and keeps the balance. Claims and contributions use the same
cross-pallet reentrancy guard as access payments. A contribution receipt records
the sender, work, host, room reference, campaign, quote digest, gross amount and
block timestamp; share events distinguish actual receipt from pending funds.

## Room trust

The signaling server verifies the host's existing Dotify session against the
API's bearer-authenticated `/api/auth/identity`. Existing signed-in sessions are
reused without prompts. Otherwise **Receive room tips** offers the normal
Dotify sign-in. Guests do not authenticate to listen. Tokens are never broadcast
or logged. A random room instance reference survives a host reconnect but not
room recreation, and avoids publishing the room's join code on-chain.

An explicitly configured server attestor signs a proof bound to chain, runtime,
work, payer, amount, intent, host, room and expiry. The artist must authorize that
attestor address in their runtime (profile default or work override). The
attestor has no funds and cannot submit a payer's transaction. It is a trusted
room attribution authority, not decentralized proof of audible listening.
Compromise could misattribute host allocations; artists can revoke/rotate the
authority. Do not describe connected accounts as verified unique humans.

### Reviewing a Room tip

Review the artists, beneficiaries and any eligible host before submitting.
The payer approves a particular distribution for a particular track.
After wallet setup and gas estimation, the client asks signaling to check the
same Room visit, host and recording again. It checks the original deadline,
keeps the original digest and proof and makes no second announcement request.
A different recipient calls for a fresh review. An unanswered check also
stops before handoff. A change after handoff cannot recall a wallet request
or invalidate a signed allocation already issued for that visit.

The client reserves the contribution in local storage immediately before
handoff while holding the existing account, network, runtime and work lock.
Reloading during review leaves no unsent payment to reconcile. The first
reservation contains the contribution ID and amount. A returned transaction
reference and any usable native block are saved before checking finality.
One live observer for the original payer can collect the result. A late
confirmation with no such observer leaves the receipt for the payer's return.
Losing the local journal or using another device defeats this local safeguard.
When Web Locks are unavailable, a last concurrent-record check narrows the
race between tabs without making several browser processes atomic.

Room chat sharing is off for each new tip. Opting in while preparing a tip
keeps the random preimage of that intent in memory on the paying client.
The client releases it to the Room service only to announce its matching
confirmed receipt. The service verifies the sender and intent commitment.
The public chat row uses a fresh message ID, the track title and the posting
time. The account, receipt reference and amount stay out of chat. The public
native chain still records the transfer and, for host shares, its Room
reference. An app restart drops the sharing permission and preserves payment
reconciliation. When the work has no configured host share and chat sharing
is off, the client asks the service to verify only the work and runtime.
Earlier servers reject this track-only request. The client preserves the
listener's choice and leaves the payment unsubmitted.

Before disclosing the announcement key the client checks the original
account, work and Room connection. Switching tracks, leaving or reconnecting
ends the pending request. Closing only the contribution sheet after handoff
keeps it for that visit. A lost acknowledgement leaves the post unconfirmed.
Payment recovery never recreates consent.

Notifications check a successful finalized receipt from a registered artist
runtime, canonical block and matching room reference. IDs are deduplicated and
notifications are rate/room bounded. Receipt lookup, not a client chat message
or Celerity statement, establishes payment. Room chat remains ephemeral;
financial receipts survive on-chain. The known artist runtime remains a trust
boundary: owners can upgrade their own code. Reputation must not treat arbitrary
owner-emitted events as audited payment evidence without code attestation.

## Reads and recovery

Artist Earnings separates existing access royalties from Gifts & tips. It
shows gross contributions, account receipts, pending claims, per-work tips and
campaign-linked gross amounts. Campaign totals include collaborators/hosts;
they are not amounts received by a cause. You exposes the connected account's
sent/received contributions and host receipts. JSON export includes references.

The Earnings view starts with a combined overview: total generated, received
by the connected account, and available to claim. A compact source table
separates listening payments, gifts and tips. Listening-payment detail is the
default; Gifts & tips is a second keyboard-accessible detail tab. The combined
overview stays above both, with one contribution reader shared by the summary
and receipt list. Unknown sources suppress the corresponding combined total;
stale sources keep their last snapshot and an explicit delayed status. Each
source retains its own read timestamp; the overview displays the oldest of
those timestamps, not a claim of a simultaneous on-chain snapshot.

Gross contributions belong to this artist runtime. Account receipts can also
include shares or host tips from other known runtimes. Sent contributions and
destinations assigned to causes are never added to the artist's settled income.

The reader scans known catalogue runtimes to a finalized block every 15 seconds
while visible. A failed read retains the last complete snapshot with a delayed
status; unavailable data is not shown as zero. This is bounded-catalog polling,
not an exhaustive indexer or an instant-finality claim. Runtimes absent from the
catalogue require future directory/indexer discovery to appear automatically.

The localStorage journal is scoped by chain, payer, runtime and work. It records
intent ID, amount and hash only, before invoking the wallet. Unknown submissions
are recovered from their finalized intent event, never resubmitted. Product
may return a native extrinsic hash; recovery can locate the corresponding EVM
event by intent ID. Existing unresolved direct-gift journals block new payments
until their wallet activity is reconciled. Browser storage is origin-specific;
without Web Locks, do not initiate contributions concurrently from multiple tabs.

Product writes use the existing CDM adapter and native-unit conversion. Public
EVM RPC reads must match the configured chain. Physical Product signing and
receipt mapping remain release evidence, not something local mocks establish.

## Campaign and reputation boundary

Campaign references are optional bytes32 identifiers shared by agreement. A
reference does not prove an organizer approved a participant or that a named
organization controls a destination. UI purpose text is an artist declaration.
No cause verification badge, impact claim, ranking or ambassador identity is
fabricated. Later work should add campaign membership, recipient identity
evidence and abuse-resistant recognition before financial leaderboards.

## Two-party support agreements

An artist opens **Studio → Rights & support**, chooses a registered recording, a payment asset and the collaborator’s share, then reviews and signs. They save the JSON and send it to the collaborator through a channel of their choice. A collaborator without an artist space opens **Review a collaborator agreement** on the Studio welcome screen. An artist with a space opens the same Rights & support tab. The collaborator checks the recording and both shares, signs with their own account, then returns the file. The file is unencrypted. Both parties can read both accounts, signatures and shares. Dotify retains the form in memory and each party controls its downloaded copies.

The signed message binds a salted digest of the schema, network, runtime, recording, both beneficiaries, share, asset and revision. Each revision has a new salt. A revision after the first also references its signed predecessor. Import verifies the signatures locally. A finalized lookup checks the artist’s directory entry and active recording. The RPC can observe the artist and recording lookup. The Product Host can observe the signature request and digest. A party sharing its file can link it to these references.

With two signatures the artist can check the native rule and explicitly activate it. The runtime checks the expected policy version. Studio re-reads the finalized rule before reporting activation. The on-chain policy includes accounts, percentages and the agreement digest. The artist retains authority to change their runtime directly. Studio displays observed settlements by matching the revision and the two recipients’ actual amounts in a finalized receipt. Incoming value, pending claims and an empty or unavailable history have distinct states. A later agreement changes future track tips. Existing recording splits, independent campaigns, Room host shares and schedules can prevent activation.

A CASH agreement records consent. The device qualification and funded acceptance gates belong to the [CASH feasibility ticket](../backlog/product-cash-tip-feasibility.md). A recording licence, authorship share or society mandate needs its own evidence. The [research note](../research/artist-rights-and-product-privacy-2026-12-10.md) explains the worksheet and the host’s optional Room programme.
