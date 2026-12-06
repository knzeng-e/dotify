# Studio progress and publication layout comparison, 2026-12-06

Refs #407. The candidate starts from tested dev `ae821150`.

## Observed Product release

The artist confirmed that a 4 min 43 s release published on Product 0.1.94
(`8785da34`) and played solo and in a Room. The audio job was ready 47 min 22 s
after creation across two attempts. Its 247 Bulletin blocks span 39 min 48 s
between the first and last inclusion blocks (1,947,198 and 1,947,596). The next
eight cover blocks and two metadata blocks followed. The screenshot during the
cover upload still showed the completed audio message.

The Studio candidate displays confirmed audio progress, then identifies the cover
upload before moving to release details. A late audio event cannot override the
cover status. The hosted writer still receives the cover after the audio is
ready for the selected artist space. The modal announces the current status to
assistive technology.

## Comparable synthetic audio

The comparison generates a fixed 283-second stereo MP3 and prepares one set of
encrypted audio and archive objects through the existing encoder. Both production
graph builders receive those same objects. The scheduler calculates dependency
waves with a cap on concurrent writes and bytes in flight.

| Layout | Blocks | Bytes | Waves at 4 writes / 1 MiB | Waves at 16 writes / 4 MiB |
| --- | ---: | ---: | ---: | ---: |
| Standard | 249 | 25,795,385 | 65 | 18 |
| Compact `rendition-pack-v1` | 116 | 25,786,299 | 31 | 10 |

This run used Node 22.13.1 and FFmpeg 7.1 with libmp3lame. Reproduce from
`services/api` after installing its dependencies.

```sh
node --import tsx scripts/compare-bulletin-publication.mjs
```

The compact layout removes about 53% of the writes in this sample while
keeping the stored bytes close to the standard layout. The wave counts model
dependency scheduling and supply no network timing or device result. The
[compact playback checks](../../../reference/bulletin-compact-delivery.md#automated-codec-acceptance)
cover decoding and seek compatibility in the existing synthetic harness.
A bounded real release still needs timed upload, readback and playback on the
target Host. This candidate keeps production admission and storage settings
as deployed and performs zero network writes during the comparison.
