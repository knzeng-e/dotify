# Polkadot Product work in Dotify

Start with the [current priority](../backlog/implementation/listening-and-publication-readiness.md)
and [delivery protocol](dotify-agent-working-protocol.md#parallel-delivery).
Use the [Polkadot setup guide](https://developers.polkadot.com/apps/get-started/set-up-your-ai-agent/)
and [skills reference](https://developers.polkadot.com/reference/apps/skills/)
for orientation. Dotify already has a Product. Preserve its Web entry point and
check examples against [the pinned packages](../../web/package.json), their
installed types and the actual Host. Upstream skills may describe a later SDK.

## Pick the boundary

| Surface | What to verify before editing |
| --- | --- |
| Product in a Host | Resolve the intended Product, account, preset and genesis through the SDK. No direct chain sockets, raw public gateways or embedded signers. Inspect the Host permissions for any approved service route. Treat an absent capability, a refused account and an empty account list as distinct outcomes. |
| Ordinary Web | Preserve existing wallet and backend paths. Never introduce a test signer on an empty selection. A Room guest can hear the host's stream without sharing an account or receiving a protected file. |
| API and operators | Keep existing authenticated processing, archival reads and key custody here. Check finalized evidence and current authority. A service endpoint used for recovery is a separate trust decision. A balance or successful simulation never authorizes spending. |
| Research | Isolate synthetic fixtures, local contracts and mock Hosts. Report their exact scope, separate from a real Host, a real payment or independent recovery. |

## Choose a guide

Load just the matching local skill. Each entry leads to Parity's pinned text
and references. Use the same entry in clients without automatic discovery.

| Task | Read | Ask during review |
| --- | --- | --- |
| Host lifecycle and entry points | [App builder](../../.agents/skills/product-sdk-app-builder/SKILL.md) | Does declining an account leave a usable listening path? |
| Networks, descriptors and subscriptions | [Chain connection](../../.agents/skills/product-sdk-chain-connection/SKILL.md) | Is this the intended genesis and a fresh finalized snapshot? |
| Artist uploads, renewals and retrieval | [Cloud storage](../../.agents/skills/product-sdk-cloud-storage/SKILL.md) | Who owns the grant, which blocks are shared, and when will renewal cease? |
| Wallet, consent and receipt | [Transactions](../../.agents/skills/product-sdk-transactions/SKILL.md) | What if the signer, budget or deadline changes while approval is open? |
| Runtime calls and bindings | [Contracts](../../.agents/skills/product-sdk-contracts/SKILL.md) | Does the signer control this runtime today? |
| Personhood and membership | [Individuality](../../.agents/skills/product-sdk-individuality/SKILL.md) | Who verifies the proof, in which context, and what stays private? |
| Temporary messages and discovery | [Statement Store](../../.agents/skills/product-sdk-statement-store/SKILL.md) | Can a private invitation or an old presence become public? |
| Addresses, token units and storage | [Utilities](../../.agents/skills/product-sdk-utilities/SKILL.md) | Is this the correct unit, network, account and retention scope? |
| Public avatar | [Profile](../../.agents/skills/product-sdk-profile/SKILL.md) | Was display requested and can it be withdrawn? |
| Scarcity catalogue research | [NFTs](../../.agents/skills/product-sdk-nfts/SKILL.md) | What would still have to establish rights to a specific recording? |
| SDK migration planning | [Migration](../../.agents/skills/migrating-to-product-sdk/SKILL.md) | Which legacy imports still support Web, and what proves parity? |

## Handoff and acceptance

Record one short handoff with the task, tested base, user decision, execution
surface, relevant skill, package version, evidence, allowed side effects,
failure case and the owner of each changed file. Link it to the ticket or PR.
An example for a mixed album follows.

> The artist adds a track to the listening order. They can still decide whether
> a buyer receives it. Test a priced track added before the album price, then
> review the artist, price, inclusions and any proof needed as the buyer.

- The poet describes that moment before implementation and reviews the actual
  words and interaction afterwards. Quote the action and what changed.
- Experience owns the visible decision, Services owns the state transition.
  Agree on success, refusal, interruption and recovery before dividing paths.
- Review follows the integrated journey. Privacy independently traces changes
  in authority, persistence, publicity or value when applicable. Return findings
  to the file owner and repeat the failing check.
- The coordinator reconciles results. Report local Web, local Product, hosted
  services and physical acceptance separately. Use the existing release
  procedure. A skill supplies examples and never grants deployment authority.

Check the contract at the point of use. For example, a Result needs `.ok`,
a contract query needs `.success`, and some facade methods throw instead.
For Product accounts use the Host-backed signer. Confirm the current network's
signed extensions, and recheck identity and limits after a wallet prompt.
Treat bulk media, the artist's allowance, the deployer account and the
registration of a recurring renewal as separate concerns.
See [SDK compatibility](../design/product-sdk-045-migration.md) and
[artist renewals](../operations/artist-renewals.md).

## Keep the reference current

The [lock](../../.agents/skills/parity.lock.json) identifies the reviewed
[Parity revision](https://github.com/paritytech/product-sdk/tree/8eb036ccea275545c7c8a07950a0507f4c209613/product-sdk/skills).
Copies retain their [Apache license](../../.agents/skills/PARITY-LICENSE).
Each upstream `SKILL.md` is stored as `parity.md` alongside a short Dotify
entry point. In the contracts and transactions guides, three links to examples
outside the bundle point to the exact GitHub revision. The offline check
undoes those annotated changes in memory to compare the original bytes.
The seven legacy Claude guides remain manually available for Web maintenance.

1. At SDK upgrades, check the [guide index](https://developers.polkadot.com/llms.txt),
   [API documentation](https://paritytech.github.io/product-sdk/) and actual
   SDK repository. Read the relevant Markdown page and review the upstream
   diff and license, including changes to permissions and any new references.
2. Select a reviewed commit in a separate checkout. Copy only the required
   Markdown and license. Refresh the upstream paths and SHA-256 values in
   the lock using the exact source bytes. Record the SDK version checked
   against the Web lockfile. Treat any new command or installer as untrusted.
3. Run `node scripts/ci/check-product-skills.mjs` offline and the relevant
   [verification commands](../../CLAUDE.md#verification-matrix). Exercise
   one negative case on the target surface. Commit guide updates separately
   from package upgrades so reviewers can compare the changes.
