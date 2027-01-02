# API request limits

These are the limits in the #434 security candidate. They describe source
behavior, not the deployed service version. For component rollout checks, use
[Verify a deployment configuration](../operations/deployment-configuration.md).

## Public covers

The [hosted encoder](../../services/api/src/services/coverVariants.ts) accepts
one still image. Its file signature must match the chosen format. Animated PNG,
WebP and multi-frame GIF are rejected. Both the input and the prepared full
image must each fit in 5 MiB. Each generated variant must fit in 1 MiB.

| Input | Maximum decoded area |
| --- | ---: |
| Standard JPEG or 8-bit PNG | 40,000,000 pixels |
| Progressive JPEG or 16-bit PNG | 16,000,000 pixels |
| Still WebP or GIF | 6,000,000 pixels |

Full-size encoding and generation of the square variants run serially per API
process. The full canvas at `cover/original.*` includes the applied orientation
and is re-encoded without copying source metadata. JPEG and WebP use quality 90.
Colors and bytes may change. The artist should keep the source. These bounds
limit individual requests and working memory. An active reservation and capacity
for the measured graph are still required for Bulletin.

All hosted cover sizes, including the full image, and public credits can become
public **during preparation**, before final publication approval. Visible details
in the picture remain visible. Images already published under older identifiers
are unchanged. Replacing a picture cannot delete a previously distributed copy.
The browser-only development path is outside this hosted guarantee.

## Parsed JSON

[The app hook](../../services/api/src/app.ts) runs
[the structural guard](../../services/api/src/services/jsonBodyBudget.ts) before
route schemas validate parsed `application/json` and `application/*+json` bodies.
Byte limits and structural limits apply independently.

| Limit                                              | Maximum                                                 |
| -------------------------------------------------- | ------------------------------------------------------- |
| Default raw body                                   | 1 MiB (1,048,576 bytes); routes can set their own limit |
| Upload metadata body                               | 50 KiB (51,200 bytes)                                   |
| Nodes visited or scheduled by the structural guard | 8,192                                                   |
| Nesting depth                                      | 16; the root is depth 0                                 |
| Entries in one array                               | 256                                                     |
| Fields in one object                               | 128                                                     |
| Property name                                      | 256 UTF-16 code units                                   |
| String value                                       | 65,536 UTF-16 code units                                |

The structural guard refuses oversized input with HTTP **413** and code
`BODY_STRUCTURE_TOO_LARGE`, without accumulating or returning schema issues.
Byte-limit refusals belong to the parser or route and need not use that code.
A body inside these limits can still fail authentication, schema validation or
access checks. A limit never grants authority.

Actual Node `Readable` streams and `Buffer` instances forwarded to custody are
not traversed or consumed by this hook. Custody validates the parsed JSON body.
An ordinary JSON property named `pipe` does not bypass the guard. Multipart has
its own byte/part limits; this table does not set an audio upload allowance.
Private journals and persisted schemas are outside this network-body guard.

The guard mitigates request amplification independently of the validator. The
[#432 candidate](api-schema-compatibility.md) replaces Zod 3 with patched Zod 4
while retaining these limits; a source update is not a deployment record.

## Artist upload limits

The [upload routes](../../services/api/src/routes/uploads.ts) enforce ceilings
of 50 MiB for audio, 5 MiB for covers and 50 KiB for release metadata. The
[media checks](../../services/api/src/services/mediaValidation.ts) recognize MP3,
WAV, FLAC, M4A, AAC, Ogg and WebM audio, and JPEG, PNG, WebP and GIF artwork.
The [streaming encoder](../../services/api/src/services/streamingTranscoder.ts)
also checks decodability and a 15-minute duration ceiling.

The Studio candidate includes an optional `contentHash` in the authenticated
`POST /api/uploads/authorize` JSON for a fresh audio upload. It identifies the
source file alongside its byte count. The configured edge and custody service
see that fingerprint when the artist submits. Keep request bodies out of logs.
Custody derives the owner, network, artist runtime and key version. Only a
registered-artist Bulletin writer estimates capacity here. Its signerless
status read uses the service account. It sends no draft identity to Bulletin.

At most two estimates run at once per writer. A failed or busy read reports
HTTP 503 with `STREAMING_CAPACITY_UNAVAILABLE`. A closed admission policy can
return `STREAMING_PUBLICATION_NOT_ADMITTED`. Neither issues an upload token.
A successful estimate reserves no release slot or Bulletin balance. The
ordinary purpose and byte limits apply when the API issues an upload token.
A client omitting the hash skips the estimate. Every new audio job still
checks the uploaded bytes against the declared hash and uses the normal
admission path. A job already saved on this browser resumes by ID.

File limits, temporary upload windows, Dotify release slots, and finalized
Bulletin authorization are independent. The authenticated routes return a
capacity conflict as HTTP 409 with code `STREAMING_PUBLICATION_CAPACITY`.
An accepted audio job can report the same detail under `failure.capacity` in
its owner-scoped status. Refill details contain only a public Bulletin account,
network genesis, and a finalized minimum expiry or shortfall. Byte counts are
decimal strings. If the shortfall covers only the retained renewal reserve,
`retainedOnly` is true. The slot response gives no Bulletin grant details.
`kind: release-slots` with optional `scope: artist` identifies an owner-level
allowance rather than the shared slot limit. A new registered-artist claim
requires a finalized quota check for its whole release and outstanding claims.
The registered-artist 0.1.107 delivery also checks the finalized quota for
larger measured cover and metadata graphs under the existing release claim.
See the [profile reservation rules](../operations/bulletin-fresh-development.md#select-artist-admission).
See [resume after a capacity stop](../operations/bulletin-artist-publication.md#resume-after-a-capacity-stop).
