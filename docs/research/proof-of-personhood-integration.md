# Who can listen with a Polkadot verification?

Decision for Studio, access and Host maintainers, 29 December 2026.
[W17](../backlog/implementation/W17-human-free-evidence.md) tracks the
integration. [The test record](../backlog/implementation/evidence/W17.md)
separates the local candidate from deployed readers and real user acceptance.

**Keep access decisions on the artist’s runtime.** Keep new verification offers
on hold outside local rehearsal until a consenting test listener can demonstrate
the entire journey. A listener should be able to join a Room without explaining
who they are. An artist who chooses a restriction should know exactly what it
checks.

## Which identity does the chain see?

Dotify targets the PCF Products Devnet. Its [identity architecture](https://developers.polkadot.com/apps/architecture/identity/)
describes an attested username on People for **Lite** and a stronger
personhood process for **Full**. Device attestation helps limit registration.
Lite alone cannot support a promise of one verified human per listener.
An account name shown in a wallet proves neither status.

The [Polkadot App guide](https://developers.polkadot.com/apps/using-the-app/username-and-personhood/)
describes an invitation voucher. The architecture guide also describes a game
and warns that operator configuration determines availability. The existence of
a tier in the protocol says little about whether our tester can enroll today.
Treat invitations and any required Product-specific permissions as open questions.

The PCF precompile reports None (0), Lite (1) or Full (2). The names DIM1 and
DIM2 survive in Dotify’s deployed enum and stored manifests as legacy numeric
thresholds. Do not infer the way someone enrolled from those labels or present
them as current Polkadot tiers. The [Individuality SDK guide](https://developers.polkadot.com/apps/product-sdk/individuality/)
directs PCF `devnet` developers to the PCF identity architecture. Its other
network’s richer state model cannot authorize a Dotify key request.

## Authority and privacy boundaries

1. On Product, [the Host adapter](../../web/src/features/productHost/productHost.ts)
   requests the account for the configured Product at index 0. The SDK derives
   an SS58 display address and an EVM address (H160) from its public key. An
   ordinary Web wallet signs as its own H160. A shared username, wallet label,
   artist name or allowance account cannot link two wallets.
2. On Asset Hub, the [precompile](https://github.com/paritytech/individuality-community/blob/7137a05ee8de969fdf57714ea4aadb9525b28d93/precompiles/personhood/src/lib.rs)
   resolves the H160 through the runtime address mapper. The reviewed
   [account lookup](https://github.com/paritytech/individuality-community/blob/7137a05ee8de969fdf57714ea4aadb9525b28d93/pallets/alias-accounts/src/lib.rs#L725-L742)
   requires a matching context and a valid membership revision. Missing,
   mismatched or invalidated associations can all yield None. There is no
   reliable per-user expiry date in the [two-word response](https://github.com/paritytech/individuality-community/blob/7137a05ee8de969fdf57714ea4aadb9525b28d93/precompiles/personhood/sol/IPersonhood.sol).
   A local clock cannot predict revocation or cross-chain propagation.
3. [Dotify’s reader](../reference/personhood-status-policy.md) uses
   `bytes32("dotify")` (UTF-8 padded on the right with zeroes). The Product
   name `dotify-test01.dot` is a separate identifier. TrUAPI 0.31.0’s
   [ProductProofContext](https://github.com/paritytech/trinity-user-agents/blob/797943cfab3f41a8d9a6c3e785bc625e5798ec9e/rust/crates/truapi/src/v01/account.rs#L82-L107)
   derives a context by hashing a Product namespace and suffix. This is a
   different construction from Dotify’s literal. A proof made using that
   API cannot simply be presumed readable under the existing contract’s
   context. Require proof that a supported Host flow
   binds the requested status to this exact account and context. If it cannot,
   stop. Never silently change the constant, associate a root wallet, or ask
   the listener for an identity document.
4. [Signature verification](../../services/api/src/services/signatures.ts)
   checks control of the requester. [Key authorization](../../services/api/src/services/chainAccess.ts)
   checks the canonical artist, runtime, content and access decision. A
   Product signature, a status byte in a UI, an alias or a previous playback
   on another account cannot grant access. The status has application scope.
   A separate access decision is required for every protected release. Existing
   artist and prior-purchase paths retain their [independent rules](../reference/paid-release-access.md).
5. Only an authorized solo listener or Room host may request a protected key.
   A Room guest hears the shared stream. No check at the door, no status in
   messages, attendance, discovery or artist presence. An unavailable check
   leaves the room join path open and the protected source closed.

A status query exposes a target address and context to an RPC operator. A
context alias can correlate returning listeners across artists in Dotify.
Do not collect raw proofs, invitations, aliases, root keys, identity documents
or a global identity graph. Keep only aggregate outcomes and public build
references for acceptance. Recheck after account, chain, Product or context
changes, a stale response or membership invalidation. Invalidate old UI state
and pending requests on a switch. Already heard or copied audio cannot be
revoked.

## Alternatives and next experiments

| Option | Value | Decision |
| --- | --- | --- |
| A. Registrar mirror | Simple reads on unsupported networks | Adds a privileged writer, stale attestations and a second identity database. Keep the manual setter disabled. |
| B. Server or browser verdict | Easy to prototype | Lets a separate system diverge from the artist’s policy. Keep custody as the enforcer of the canonical result. |
| C. Direct chain lookup | One policy for Web, Product and custody | Selected. Verify the exact account mapping, context and fresh status first. |
| D. Host proof or association | Could let a person establish the required binding privately | Qualify as an input to C. A Host success message alone never authorizes listening. |

The pinned TrUAPI 0.31.0 account proof interface includes permission failures for
foreign key owners. A permission on one proof path does not establish a general
PCF approval requirement for reading the public precompile. Product account
selection, an allowance, a proof request and an accepted binding are separate
events.

The pinned Individuality client 0.11.7 can project game and standing data.
The [upstream interface](https://github.com/paritytech/individuality-community/blob/7137a05ee8de969fdf57714ea4aadb9525b28d93/precompiles/personhood/sol/IPersonhood.sol)
also describes `personhoodInfoByProof`. The current Dotify reader uses
`personhoodStatus` only. If the Host cannot establish a compatible lookup,
review a versioned proof flow separately with PCF. It would need a supported
network and Host, explicit consent, replay prevention, binding to the exact
requester and a privacy review before sending any proof. Keep the current
reader and existing access rules intact while that question is open.

| Work item | Exit test |
| --- | --- |
| Product Host · [#85](https://github.com/knzeng-e/dotify/issues/85) | Record build, platform and Product identifier. Confirm the supported consent flow, scope and mapping with PCF. Exercise refusal, cancellation, unavailable Host and an authorized Full test identity. No silent retries or automatic cross-wallet links. |
| Runtime · [#12](https://github.com/knzeng-e/dotify/issues/12) | At the same canonical hash compare direct and artist-reader responses for None, Lite and Full. Verify both thresholds with an unrelated unpaid account, wrong context, invalid revision, deactivated track and a prior buyer. Check a fresh read after a status change. |
| Custody · [W03](../backlog/implementation/evidence/W03.md) | Verify the requester on the exact chain, runtime, release, purpose and one-use challenge. Deny replay, stale grants, a different account and guest key requests. Verify actual key denial, then audible solo and host playback on supported hardware. |
| Web and Studio · [W17](../backlog/implementation/W17-human-free-evidence.md) | Confirm an account switch cancels in-flight authorization. Exercise a returning buyer, unsupported wallet and retry after legitimate registration. Complete both language journeys on Web, mobile Product and Desktop. Reopen only proven surfaces. |

## Words a listener or artist sees

In the candidate Studio, the artist must choose free or paid listening. Existing
verification settings stay readable. The local development chain (31337,
loopback RPC, development build) can rehearse the two thresholds. The separate
monthly-selection simulator never asserts a real proof. These are client offer
guards. External contract calls have their own authority.

Use “Polkadot verification” / “Vérification Polkadot” for the existing gate.
Show “Free with Polkadot Lite or Full” or “Free with Polkadot Full” in details
when the policy is known. A disconnected listener can check a past purchase.
For a connected listener without access, explain that Dotify cannot enroll
them yet. Distinguish a failed lookup from an ineligible account. Offer a retry
on uncertainty, never a judgment about whether the listener is human.
Only describe a lapsed proof if a trusted source can distinguish that case.

## Questions for PCF

The [PCF Devnet issue tracker](https://github.com/Polkadot-Community-Foundation/products-devnet-issues)
accepts technical reports. The following is an unsent draft for the
[issue chooser](https://github.com/Polkadot-Community-Foundation/products-devnet-issues/issues/new/choose).
Use a private channel for any voucher or account arrangements.

> **Testing Full personhood for dotify-test01.dot on Products Devnet**
>
> Dotify lets artists choose listening conditions. Room guests never have to
> present an identity. On Asset Hub EVM 420420417 our public zero-address
> control returns None from both the precompile and our two artist readers.
> Before opening this policy, can you confirm the supported mobile and Desktop
> versions and whether Full enrollment is active? Is an invitation or a
> dedicated test account available through a private channel?
>
> Can the Product account at index 0 establish an association visible through
> `personhoodStatus(H160, bytes32("dotify"))`? How should a Product-scoped
> `ProductProofContext` relate to this literal, and which account mapping
> does the Host use? Does this flow require approval, and
> from whom? How can we safely test a wrong context and a revoked membership?
> We only need a status check and will keep proofs and aliases out of reports.
