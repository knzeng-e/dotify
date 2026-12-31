# Signed listening with simulated personhood

**Local only, 30 December 2026** · [#12](https://github.com/knzeng-e/dotify/issues/12),
[#495](https://github.com/knzeng-e/dotify/issues/495) and
[#488](https://github.com/knzeng-e/dotify/issues/488).
Source `8e947e26f9e647c5a7c3bcc805abd415eb2d022b` on `feat/human-free-evidence`, based on
`86f79c498f88595c85e434cdb3bb3b52ec928dda`.

## What ran

The [procedure](../../../reference/finalized-key-authority.md#reproduce-the-private-listening-check)
uses the compiled factory and seven installation steps on Hardhat 31337.
The injected precompile controls the context and status. An in-memory catalog
and a local finalized-block selection exercise both hashes. Generated
sr25519 and EIP-191 signatures, the nonce service, session checks, runtime
calls, Fastify routes and local key derivation run in process. There is no
audio download, archive, RPC endpoint, persistent session or live credential.

| Observation | Result |
| --- | --- |
| Missing proof, wrong context or Room listener | No key. Guest Free still works. |
| Lite | Allows the lower threshold only. |
| Full at latest only | Waits for confirmation. Both heads grant the correct account. Different key, purpose, network, track, expiry or nonce replay fails. Stale catalog blocks a warm verdict. |
| Revocation | Latest denial wins against a finalized grant even with a valid session. Logout blocks a fresh request. Another account needs its own status. |
| Personal grant for the sentinel | Restricted audio stays private even under this injected behavior. |
| Earlier Classic purchase | The paid account survives the change to Full. Other accounts need their own grant. |
| Precompile failure | Earlier buyers, original artist and Free remain independent. Other proof-dependent requests fail. |

The focused journey reported seven passing scenarios plus their parent test.
The API build, typecheck and all 767 tests passed, including changes to account,
chain or login between preparation and delivery. The EVM suite passed 137
tests, compilation, formatting and ABI regeneration with no binding drift.

The [network control](W17.md) still covers None. A real user, compatible Host,
approved context, actual mapping to the signing identity, finality and
revocation on each device still need acceptance. A key already disclosed
cannot be recalled. No additional public listening policy was activated.
