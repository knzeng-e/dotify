# Lagon on Web and Product 0.1.110

On 26 December 2026, [PR #562](https://github.com/knzeng-e/dotify/pull/562)
brought French and English to Lagon. The [release build](https://github.com/knzeng-e/dotify/commit/48d8b1553edccf1769bb6b9fce463444fcde3429)
uses the [merged source](https://github.com/knzeng-e/dotify/commit/b0b60a553986a5e9d53f1311c44915e8ba459c57)
with a new executable version and a fresh public catalogue snapshot.

The three tracks in the snapshot were *Wakanda Anthem* at 2.1 PAS,
*street scriptures* and *Adang Fobe* with free listening.
The catalogue refreshes when the client connects. The artist runtime
determines access and price. The [bilingual review](W26.md) covers
language changes, the Studio and the wallet.

## Verification

The [merge checks](https://github.com/knzeng-e/dotify/actions/runs/51951163780)
and the [unsigned release build](https://github.com/knzeng-e/dotify/actions/runs/51952241643)
cover the source and build profile. The local release passed 137 signaling
tests, 131 Product deployment checks and 12 packaged browser checks.
Chromium and WebKit opened Music and Studio at 320, 390 and 1440 px,
switched between French and English and kept the choice after reload.

The Product pool had 11 operations and 8,905,946 bytes. The two-phase
simulation estimated 13 operations and 3,560,917 bytes with reuse or
23 operations and 11,475,293 bytes without it. The operator approved
13 additional operations and 3,200,000 bytes. The CLI reported a failure
after inclusion. Finalized block 2,243,065 recorded AccountAuthorized and
ExtrinsicSuccess. The pool had 24 operations and 12,105,946 bytes after
the single grant. The musical storage account is separate.

## Published services

| Target | Public result |
| --- | --- |
| Signaling | The single Fly machine served image `sha256:e4906b01e8bbe8a2d90cc4414dad9570665d087cf970e44aab554cc0840d5081`. The v5 search kept an invitation-only room private. The server rejected v6, ignored excerpt events and admitted the guest by link. |
| Web | [Netlify](https://muzinga.netlify.app/) deployment `6b2fc34f6fdc29bc1926d95c` served all 28 expected files. The direct Studio route returned the application. Chromium and WebKit switched languages on the live site. |
| Product | Both DotNS names resolved to the same content at finalized Asset Hub block 17,528,945 and the executable reported `[0, 1, 110]`. The [gateway](https://dotify-test01.dev-dot.li/) opened the expected source and showed the three titles in Chromium with media requests blocked. |

The storage root is `bafybeiapwd76x7h3qcxctofz6raps474357mhibn6ysxqf7wgkftztdlfm`.
The site root is `bafybeigcltmx7bex5tmbibyetvqiexassiqp26azbzwinqqmpzc6wrgtvu`.
Readback verified all 79 client files, the publication manifest and
the icon, plus 114 CAR blocks and 22 outer blocks. The CLI uploaded one
additional chunk during its finality check. The finalized balance at
Bulletin block 2,243,415 shows 14 operations and 4,391,651 bytes used.
The Product pool has 10 operations and 7,714,295 bytes left. The music
account recorded zero new operations or bytes during this publication.

## Device review

Use the [two-device procedure](../../../operations/deployment-configuration.md#room-preview-candidate)
for discovery, the explicit join, artist presence and reconnects. Compare
the installed Product version and source in About with the build above.
Check the keyboard, the wallet count and the artist's own paid title
after connecting. The device review and signed payment checks remain open
under [#532](https://github.com/knzeng-e/dotify/issues/532) and
[#181](https://github.com/knzeng-e/dotify/issues/181).

Keep the 0.1.109 client artifacts for recovery. Preserve the v5 signaling
service and the absence of pre-join audio when restoring a client.
