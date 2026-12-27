# Lagon on Web and Product 0.1.111

On 27 December 2026, [PR #564](https://github.com/knzeng-e/dotify/pull/564)
brought more reliable swipes and a compact room menu to the player. The
[release build](https://github.com/knzeng-e/dotify/commit/f4287ce1c965561e3e719686bfe90403a3463b47)
uses [merged dev](https://github.com/knzeng-e/dotify/commit/831cc21eaaa16a1f98e6938855b758eebc8c6e41).
The [previous delivery](product-0.1.110-rollout-2026-12-26.md) provides
the recovery point for both clients. Keep discovery v5 during recovery.

The startup catalogue at indexed block 17,584,729 contains *Wakanda Anthem*
at 2.1 PAS and *street scriptures* and *Adang Fobe* with free listening.
The live API refreshes the snapshot. The artist runtime determines access
and price.

## Verification

The [merge checks](https://github.com/knzeng-e/dotify/actions/runs/52171766196)
and [unsigned Product validation](https://github.com/knzeng-e/dotify/actions/runs/52173376944)
passed. Local checks covered 131 deployment tests and 12 packaged journeys
across Chromium and WebKit at 320, 390 and 1440 px.

- [Web](https://muzinga.netlify.app/) deployment `6b318894e7cc139a33e8895a`
  served all 28 files byte for byte. Both browsers opened the three titles,
  switched languages and reached Studio directly at `/artists`.
- At finalized Asset Hub block 17586189, both
  DotNS records resolved to the same storage root and the executable
  reported `[0, 1, 111]`. Readback checked 79 client files, the icon,
  the manifest, 114 CAR blocks and 22 outer blocks.
  The [gateway](https://dotify-test01.dev-dot.li/) displayed the three titles
  and the expected build in Chromium with audio requests blocked.
- The storage root is `bafybeig6r2nutckt7emzhzs2ew4xkdy7kt6lszu3fy2gqyecs6l4peziyu`.
  The site root is `bafybeigmkykh4crioyyfdv36ek6ardlozdrli7uf6d6cnksi7f5xramema`.

## Bulletin

The simulation estimated 12 operations and 2,683,240 bytes with reuse or
23 operations and 11,491,943 bytes for a full upload. The public Product
pool had five operations and 6,156,471 bytes left. The CLI reported a
failure after inclusion. Finalized block 2,262,526 recorded one
AccountAuthorized event for 19 operations and 6,000,000 bytes and
ExtrinsicSuccess. The authorizer debit and pool credit matched.

At finalized Bulletin block 2262621, the pool had used
20 operations and 9,745,862 bytes since the grant.
The availability check uploaded eight additional data blocks. The musical
account nonce stayed at 2,818 throughout the delivery.
It retained 4 operations and 2,410,609 bytes.

## Remaining checks

The Web catalogue displayed all three covers. WebKit also encountered
temporary artwork errors during navigation. The public relay limits
concurrent reads to two per instance. Check simultaneous cover requests
and recovery on cold loads.

The musical account authorization expired at block 2,257,960. New writes
require a fresh grant under [#523](https://github.com/knzeng-e/dotify/issues/523).
The [conservation work](../W33-media-edge-cache.md) tracks media separately.
At block 2,262,168 the audio roots of *street scriptures* and *Wakanda Anthem*
had retention deadlines at blocks 2,382,511 and 2,422,702 respectively.
The lookup returned no positions for the three *Adang Fobe* roots. Its
public cover and metadata were reachable. Check the full dependency graphs
and reconcile the missing positions under [#288](https://github.com/knzeng-e/dotify/issues/288).

Keep [#532](https://github.com/knzeng-e/dotify/issues/532) open for
[two-device checks](../../lagon.md#review-the-listening-journey). Match
the version and source in About. Check repeated skips, a curved swipe,
the room menu, rotation with a draft and guest audio after reconnecting.
