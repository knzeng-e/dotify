# Read the tools installed in an artist runtime

An artist can check who approves technical changes, whether they can edit titles
and descriptions, and whether their runtime includes the tools for sharing
support. A change of administrator leaves the artist's identity and rights
intact. See [artist authority](../reference/runtime-artist-authority.md).

This is a pull notice. Nothing here signs an upgrade, sends a notification,
changes a royalty split or grants access to a recording. The target is the
reviewed generation of the Hub testnet contracts. Older and customized
generations may need separate review.

## Inspect one page

1. Use a disposable checkout of the reviewed source with its matching root
   `deployments.json` and compiled artifacts. Confirm the directory, factory,
   deployer, native precision and chain independently. The operator needs the
   original **public** deployer address only. Use a clean environment with
   no signing credentials. Treat the RPC as a trusted source of chain data.
2. In `contracts/evm`, use Node 22, `npm ci` and `npm run compile`.
   Set `DOTIFY_DEPLOYER_ADDRESS` to that public address. For a Studio export,
   prepare the [private directory](deployment-configuration.md#artist-runtime-inventory)
   first. Keep the operator report private.
3. Run `npm run runtime:inventory`. Hardhat loads local artifacts. A separate
   public client reads chain 420420417 on the configured Hub testnet endpoint.
   The first page starts at zero and covers at most five entries. With no
   export directory the output includes the full report, including administrator
   addresses. With the directory set, stdout contains a page summary.
4. Save the first `anchor.number` and `anchor.hash`. For each remaining page,
   supply both as `DOTIFY_INVENTORY_BLOCK` and `DOTIFY_INVENTORY_HASH` and
   set `DOTIFY_INVENTORY_OFFSET` to the previous `next` until it is null.
   Check the same count and contiguous offsets. Restart from zero after a
   lost anchor, a changed deployment or a missed page. Serialize exporters.
   A page is checked as a unit. File replacement is atomic per runtime only.

A populated directory must pass the same deployment checks as a fresh system.
The fresh cutover check independently requires zero artists. The reader pins
every request to a finalized height, confirms the hash again at the end and
checks the chain ID. For each artist it checks the runtime code, pairing,
identity and readiness, owner slots, selector destinations and positions,
bounded facet lengths, loupe output and precision. The generated ABIs and
compiled bytecode identify the reviewed version. Recheck storage layout whenever
the implementation changes. This cannot prove a history free of prior upgrades
or detect every possible storage change.

## Read the result

| State | Operator action |
| --- | --- |
| `matched` | All seven reviewed modules are present. |
| `pending-admin` | The current administrator still decides. Recheck after the handover resolves. |
| `metadata-available` | The only gap is the known metadata selector. The reader simulated adding it as the current administrator with zero value and no initializer. A fingerprint identifies the proposal. |
| `review` | Inspect an unexpected binding or selector. A different address with identical code also needs review. |
| `unavailable` | Retain uncertainty. Check historical RPC reads, review errors and take another snapshot. |

Exit 0 means the inspected page matched. Exit 2 means one or more entries
need attention. Exit 1 means the page or export could not be completed.
Report a full scan only after every page is accounted for. A simulated call
has no installation authority. Never sign from the fingerprint. Any future
installation needs independent review, fresh simulation, current administrator
consent and a new finalized inventory.

## Check the artist experience

Enable the [optional API and interface](deployment-configuration.md#artist-runtime-inventory)
only for an approved environment. Open Studio → Overview → Your Studio tools.
Expanding the section alone should cause no authentication or inventory
request. The artist can request a check and authenticate through their usual
wallet. A pending transfer still names the current administrator. A missing
selector during a handover shows editing as unavailable.

The API trusts a local operator export for display only. It binds a recent
observation to one healthy catalog mapping, chain and factory, checks the
session again and omits the proposed administrator, simulation and other
artists. A failed runtime observation replaces a positive file with one the
API refuses. A failed scan can leave earlier files in place until their
one-hour limit from block time. The UI shows the observation time and block
and drops expired readings. If needed, remove the API setting immediately.
A report must never authorize playback, key delivery, ownership, spending
or a contract change.

## Rehearse a metadata repair

The Studio notice and inventory command are read-only. This separate test
models an administrator restoring the missing track editor on disposable
contracts. In `contracts/evm`, run

```sh
npx hardhat test --network hardhat test/ArtistModuleReview.test.ts test/ArtistModuleBalances.test.ts
```

The fixture requires local automining, chain 31337 and no fork. It removes
the editor deliberately. The proposal adds only the metadata selector from
the reviewed build, with no transfer of value and no initializer. Every
module runs with access to shared storage. Reviewing a new build requires a
fresh assessment of its code, selectors, storage layout and privileges.

The review lasts at most a minute. A head change, pending handover, unknown
code, inconsistent precision or spent decision requires another review.
Only the fixture sends a transaction, using the accepted administrator's
local account. A response alone cannot establish consent or success.

If the acknowledgement is lost, the fixture reads the one transaction in
the immediate child block. It checks the reviewed sender, nonce, destination,
value, calldata, successful receipt and exact event, then confirms the
installed route at execution, finality and the current head. An inconsistent
hash fails that read. Retry the read without a hint. Once verified, the
hash stays fixed. Never send a second transaction to resolve uncertainty.

These assumptions require a trusted process and an isolated chain. The
decision does not survive a process restart. A real network needs actual
wallet approval, durable reconciliation and support for delayed inclusion.

## Test locally

After installing dependencies in `contracts/evm` and `services/api` and
compiling the contracts, run `npm run test:artist-inventory` in `services/api`.
The journey uses the in-process Hardhat network. The optional browser check
uses `VITE_DOTIFY_ARTIST_INVENTORY=true VITE_DOTIFY_API_URL=http://127.0.0.1:5274 npx playwright test e2e/artist-publish.spec.ts --grep 'privately reads installed' --workers=1`
in `web`. Keep release flags off for normal builds. See the
[local evidence](../backlog/implementation/evidence/artist-runtime-inventory-2026-12-30.md)
for coverage and open gates.
