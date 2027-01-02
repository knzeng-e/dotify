# Complete recording cost, 31 December 2026

**Offline only.** At [`95db76e1`](https://github.com/knzeng-e/dotify/commit/95db76e19a0398d6a0d926c71b2a2d68e37c2822)
on macOS, Node 22.13.1 and FFmpeg 7.1 produced a 6,792,925-byte MP3
from 283 seconds of synthetic pink noise. The [comparison procedure](../../../operations/publication-comparison.md#count-a-complete-recording-offline)
measured the same protected payload with an uploaded cover and with a
generated placeholder. The two runs used independent keys and produced
identical aggregate output.

| Layout | Artwork | Distinct blocks | Stored bytes | Opening operations | Waves at 4 | Waves at 16 |
|---|---|---:|---:|---:|---:|---:|
| Standard | Uploaded | 267 | 27,682,090 | 534 | 73 | 24 |
| Compact | Uploaded | 134 | 27,673,044 | 268 | 39 | 16 |
| Standard | Generated | 251 | 25,796,356 | 502 | 67 | 20 |
| Compact | Generated | 118 | 25,787,310 | 236 | 33 | 12 |

With artwork, packing saves 133 stores and 133 prepaid registrations,
while the byte reduction is only 9,046 (0.033%). Audio alone uses 249
versus 116 blocks. The same uploaded image in either layout costs 16 blocks and 1,885,657
bytes. Each metadata graph uses two blocks. The compact reference adds
40 bytes to the metadata, so quoting the audio delta alone would
overstate the savings.

The hypothetical artist plan counts one store and one first renewal
payment per distinct block. Its six and twelve month projections use a
deliberately short retention interval to exercise repeated debits. They
exclude other tracks and reserve. Wave counts model a separate writer
with concurrent submissions. No network request, approval, storage write
or service change was made.

All nine storage model checks passed, including repeated blocks, changed
or crossed release inputs and renewal costs accrued during setup.
API type checking and compilation passed. The paired fresh publications,
catalogue readback and cold listening on comparable devices still gate
[#407](https://github.com/knzeng-e/dotify/issues/407).
