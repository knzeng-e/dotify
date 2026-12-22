# Studio 0.1.105 delivery preflight — 21 December 2026

The owner confirmed #551 merged into `dev` `df3d4da554e06a8c2a5efcdc8d7373c2833c29aa`.
Its tree `490b3a4ae6e3fef234560deadb64ae5481767003` matches the green PR head
`dec898456ede921c311784851521dcc9d80f1d08`. This is preparation for a matched
rollout, with the [operator sequence](../../../operations/studio-autonomous-delivery.md#product-01105-coordinated-capacity-candidate)
and [#523](../../studio-publication-capacity.md) still open.

## Current deployed state

Read-only Fly inventory and readiness on 21 December UTC confirmed:

| Service | Machine state / deployed image |
| --- | --- |
| Custody `e82d13d0c61238` | Started, health passing |
| Edge APIs `801939c6315568`, `890e31c60749e8` | Started, both on the same image as custody |
| Custody/API image | `registry.fly.io/dotify-api@sha256:2aeca2faf3a8586692d256ca712512dae0f658ef3de70eb4fa16720f76e93284` |
| Encoder | Started, `registry.fly.io/dotify-encoder@sha256:a7d37122f3064012c03a7ea13b38977cc60dc785f6aaea5b559626e4853e8689` |
| Signaling | Started, `registry.fly.io/dotify-signal:product-0196-e8edce1b` |
| Public API | Readiness 200; one release and two artists, fresh catalogue at block lag 2 |

A scoped, read-only custody metadata summary at 22:37:03 UTC confirmed the
profile, queue/publisher binding and account identity agree with the 8 December
v6 activation. Profile SHA-256 is
`4b2fcd44c38981d7097835e900f5a01473acaf59829ae8fd583a9062418ef529`.
There are two base slots, one durable claim by one owner and no extensions.
No queue entries, inventories, pending intents, active job or writer lock
were observed. The durable nonce is 2470. Only aggregate state and configured
allowances were read; no signer, content key, unpublished fingerprint or audio
was accessed. The old claim remains charged even without an inventory.
A fresh check remains necessary immediately before any maintenance.

## Storage budgets

| Per-release part | Store operations | Store bytes |
| --- | ---: | ---: |
| Audio | 24 | 1,048,576 |
| Cover | 10 | 262,144 |
| Metadata | 4 | 65,536 |
| Whole release | 38 | 1,376,256 |

Each complete reserved release also needs 38 renewal operations and
1,376,256 renewal bytes. The configured prior reserve remains 2,707
operations / 658,685,352 renewal bytes; no additional inventory was observed.

At finalized Bulletin block 2,177,136 (`0x37a25b655d12ec1e3a04de341eb1cdb9627bc00d2cc0c9b095b9c8f080681030`):

| Account | Remaining operations | Remaining store bytes | Remaining renewal bytes | Expiration |
| --- | ---: | ---: | ---: | ---: |
| Musical custody `5DnPdzxJWgfFuh1VYzpvz2TzU8BhPzfGKSzsDhGEkhvXEdca` | 200 | 104,857,600 | 104,857,600 | 2,257,960 |
| Public Product upload pool `5DDa6Wx3AV7UNCF7rf7dvHuU29Q6scojoQMohpMnCUiQN7BJ` | 44 | 19,502,113 | 33,554,432 | 2,365,103 |

The custody runtime nonce matches 2470, and the Product pool nonce is 5603.
The current custody grant cannot cover even its existing renewal reserve.
The Product pool is public and shared; recheck it before publication.

| Trial envelope | Total operations including renewal reserve | Minimum renewal bytes | New/unfinished storage bytes |
| --- | ---: | ---: | ---: |
| Two base claims (one already reserved) | 2,859 | 661,437,864 | 2,752,512 |
| Two base claims + one exact extension | 2,935 | 662,814,120 | 4,128,768 |
| Existing claim + two new artists + one further exact draft | 3,011 | 664,190,376 | 5,505,024 |

The proposed bounded envelope for up to four total claims is 3,050 remaining
operations and 670,000,000 bytes per counter. It includes a small margin over
the conservative per-part reservation and the dated renewal floor; it does
not itself grant any Dotify slot or renew any retained object.
With the observed unspent active grant, the required **additional** grant is
2,850 operations and 565,142,400 bytes. The live runtime metadata documents
that `authorize_account` adds quota to an active grant without extending expiry
or resetting usage. Verify the finalized current counters and expiry, and
recalculate the smallest needed addition for the chosen artist trial before
requesting approval. The documented public shared authorizer `//Eve` held
41,842 operations and 91,624,225,024 bytes at finalized hash
`0xb3e8e51a66bfbbfa8264ae5ac02b03e1c277f42d671dd1a19f336842a8bf3f24`.
No top-up, renewal, exact extension, signer or maintenance was executed.

## Acceptance limits

The original owner can retry their reserved draft; confirm the source files
remain available. If unavailable, keep its claim and review an exact
additional draft for the second new artist before the trial. A Bulletin
authorization and Dotify release slots are independent. Verify the chosen
scope and actual capacity before approving any writes. Product 0.1.105 uses
the ordinary frozen profile. The public catalogue read on 21 December has
identical public artist/release records and pagination to its committed
fixture; only the index observation changed.
