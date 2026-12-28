# Lagon on Web and Product 0.1.112

On 28 December 2026, [PR #565](https://github.com/knzeng-e/dotify/pull/565)
delivered the mini-player touch fix. A tap can land while the title is still
moving. The touch target stays in place and a confirmed release opens the
player once, including when the browser omits the follow-up click.

The [release build](https://github.com/knzeng-e/dotify/commit/95aed1ed226c6e5b11eeef3c3b1017880c5dd8cb)
uses [merged dev](https://github.com/knzeng-e/dotify/commit/840d00682fd7658a24d4a51d2dfe7b4a611797bd).
The [previous delivery](product-0.1.111-rollout-2026-12-27.md) provides
the recovery point for both clients. Keep discovery v5 during recovery.

The startup catalogue at indexed block 17,607,303 contains *Wakanda Anthem*
at 2.1 PAS and *street scriptures* and *Adang Fobe* with free listening.
The live API refreshes the snapshot. The artist runtime determines access
and price.

## Verification

The [merge checks](https://github.com/knzeng-e/dotify/actions/runs/52258073950)
and [unsigned Product validation](https://github.com/knzeng-e/dotify/actions/runs/52377532364)
passed. Local checks covered 131 deployment tests and 12 packaged journeys
across Chromium and WebKit at 320, 390 and 1440 px. Three Chromium runs
exercised the cover and mini-player with touch sequences during a transition.

- [Web](https://muzinga.netlify.app/) deployment `6b32c59708ec35a063ca632c`
  served all 28 files byte for byte. Both browsers opened the three titles,
  switched languages and reached Studio directly at `/artists`. WebKit
  reported intermittent artwork errors during navigation. A separate check
  displayed all three covers on first load and after reloading.
- At finalized Asset Hub block 17,626,134, both DotNS records resolved to
  the same storage root and the executable reported `[0, 1, 112]`.
  Readback checked 79 client files, the icon, the manifest, 114 CAR blocks
  and 22 outer blocks. The [gateway](https://dotify-test01.dev-dot.li/)
  displayed the three titles and the expected build in Chromium with
  audio requests blocked.
- The storage root is `bafybeigupqgixht5ss3yvxwmfwtkkqoqq5m36lzbeoa77txwqgeseb6dpa`.
  The site root is `bafybeibpyckzpl44efibq7yg3tbfxhb2av7nj2mw4apcgwfeu6cyhsx2ee`.

## Bulletin

The simulation estimated 13 operations and 3,578,018 bytes with reuse or
23 operations and 11,492,394 bytes for a full upload. The shared Product
pool had exceeded its allowance by 32 operations and 9,801,868 bytes.
The CLI reported a failure after inclusion. Finalized block 2,275,986
recorded one AccountAuthorized event for 56 operations and 22,000,000 bytes
and ExtrinsicSuccess. The authorizer debit and pool credit matched.

Between signing and finalized block 2,276,034 the pool used 13 operations
and 3,578,018 bytes. It retained 11 operations and 8,620,114 bytes.
The musical account nonce stayed at 2,818. Its authorization expired
at block 2,257,960. New writes require a fresh grant under
[#523](https://github.com/knzeng-e/dotify/issues/523).

## Remaining checks

Keep [#532](https://github.com/knzeng-e/dotify/issues/532) open for
[two-device checks](../../lagon.md#review-the-listening-journey). Match
the version and source in About. Tap the moving title during a swipe on
iPhone and check that the player opens once. Repeat rapid skips, rotate
with a chat draft and check guest audio after reconnecting.

The [previous delivery](product-0.1.111-rollout-2026-12-27.md#remaining-checks)
records outstanding retention checks under [#288](https://github.com/knzeng-e/dotify/issues/288).
