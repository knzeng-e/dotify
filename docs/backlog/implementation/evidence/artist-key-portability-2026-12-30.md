# Artist key transfer rehearsal, 30 December 2026

[Scope](../../artist-key-portability.md) · [Procedure and limits](../../../operations/artist-key-portability.md)

Tested implementation `d797cf2e1baba306cb08496b123efcd887991ef4` from tested
`dev` at `e2aff1e5573e7fc6b1cc99636daf7864ab0d092c`. Local Node 22,
FFmpeg and temporary files. API typecheck and production compilation passed.
`npm test` passed 726 cases, `test:streaming` six and
`test:artist-recovery` five. The latter runs in the FFmpeg CI job too.

- Independently generated operator keys and private archives in distinct
  directories. The receiving Node process knew neither version master nor the
  original listener session. After source removal it authenticated two v3
  publications on distinct key versions and decoded non-silent PCM through
  the normal permitted key flow. A guest, a denied account, reused signature,
  retired record and revoked session received no key.
- The controlled chain and publication adapters exercised artist, release,
  transfer and latest/finalized disagreement. Separate EIP-191 and Product
  approvals, tamper, replay, time bounds, missing media, absent version and
  cancellation cases used the same private entry points.
- `git diff --check`, the offline backlog check and the changed-document
  link check passed. Pairwise trial merges against #569 through #573 were
  clean at review time.

No live asset, device, transfer or custody activation. A separate process on
one machine models service loss with a pre-existing backup. It does not prove
recovery of the real publication register or operation across independent
organizations. The public pilot still needs a separately approved real test.
