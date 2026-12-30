# Dotify Project Specification

Last updated: 2026-11-19 (NFT-free fresh-generation candidate)

## 1. Purpose

Dotify is a decentralized music and shared-listening application. It lets
artists publish rights-managed tracks through artist-owned smart runtimes, and
lets listeners browse tracks, unlock access through policy rules, and host
real-time listening rooms.

The core product promise is:

- artists retain control over catalog, rights, royalties, and access policy;
- listeners can discover and play music through a familiar player experience;
- access rules are represented on-chain and enforced in the app before full
  playback;
- rooms allow one host to stream the current track to connected listeners in
  real time.

## 2. Product Areas

### 2.1 Music / Listen

The Music view provides:

- artist-grouped catalog browsing;
- track artwork, title, artist, description, price, and access mode badges;
- a local player for hosts;
- remote playback for room listeners;
- room-hosting controls;
- access warnings for restricted tracks.

### 2.2 Rooms

The Rooms view provides:

- open-room discovery through the signaling server;
- manual room-code entry;
- listener count and host information;
- WebRTC connection setup between host and listener.

### 2.3 Artist Portal

The dedicated `/artists` portal provides:

- wallet-first artist onboarding;
- artist runtime creation;
- audio upload;
- cover upload;
- title, description, access mode, price, personhood level, primary artist
  share, and additional rights-holder royalty inputs;
- server-side audio encryption and Pinata IPFS upload when the backend is configured;
- canonical IPFS metadata publication;
- optional advanced Bulletin Chain archival publication;
- on-chain release registration.

## 3. Users And Roles

### 3.1 Artist

An artist can:

- create one personal `SmartRuntime`;
- publish tracks to that runtime;
- define access mode and price/personhood requirements;
- define royalty recipients and basis-point splits;
- receive revenue through runtime payment distribution;
- retain the original publishing identity independently of technical administration.

### 3.2 Listener

A listener can:

- browse registered tracks;
- play Free or authorized tracks;
- receive a clear access gate and no protected audio when access is denied;
- pay for Classic tracks through `musicRoyPayAccess`;
- access Human free tracks if their on-chain personhood level satisfies the
  requirement;
- join listening rooms.

### 3.3 Host

A host is a listener running the local player in host mode. The host streams the
captured audio element to room listeners through WebRTC.

### 3.4 Individuality Source / Operator

Human free access reads the chain-exposed Individuality precompile in Dotify's
application context. If that precompile is unavailable, Human free fails closed.
The legacy registrar setter remains only for ABI compatibility and no longer
grants personhood.

## 4. System Architecture

```text
Browser or Product host (React + Vite)
  ├── Player and catalog UI
  ├── WebRTC host-to-listener audio stream
  ├── Socket.IO signaling server for SDP/ICE and room discovery
  ├── Dotify API for production upload orchestration and key delivery
  ├── Pinata API for demo/local encrypted audio, cover, and metadata pinning
  ├── IPFS gateways for manifest and audio-byte reads
  ├── Paseo Bulletin Chain for optional archival metadata availability
  └── Paseo Asset Hub EVM contracts for artist runtimes and access policy
```

The frontend is a static React/Vite app. It can be served locally by Vite,
deployed to Netlify, built as a single-file Bulletin/IPFS-friendly artifact,
or published as the multi-file `dotify-test01.dot` Product DevNet app.

Production-sensitive upload and content-key operations live behind
`services/api/`. Browser-side Pinata upload and `VITE_CONTENT_SECRET` key
derivation remain local/demo paths only.

Product SDK integration is an adaptive enhancement, not a hard dependency for
first sound. The Product build pins `@parity/product-sdk` 0.23.0, detects the
host, and requests an app-scoped account only after explicit user action. That
account is currently an identity/presence and protected key/session capability
through the explicit `product-sr25519-v1` signature scheme when the Product
account public key derives to the requester H160 address. Classic payments and
artist publication still use the EVM wallet path in the tracked build until
CDM/PAPI writes have host-signed transaction smoke evidence. The older
passkey-derived EVM wallet route is retired from public Dotify flows.
The runtime hooks now depend on typed read/write ports; the current viem
adapter remains active, and the Product CDM/PAPI adapter remains experimental
until Dotify has CDM-installed runtime packages and host-signed transaction
evidence.

## 5. Repository Layout

| Path                              | Responsibility                                                                 |
| --------------------------------- | ------------------------------------------------------------------------------ |
| `README.md`                       | project overview, current deployment, run instructions                         |
| `web/`                            | React frontend, signaling server, Bulletin deploy scripts                      |
| `web/src/App.tsx`                 | main app shell and current product workflows                                   |
| `web/src/services/pinata.ts`      | backend-mediated uploads, demo Pinata uploads, and IPFS gateway fallback reads |
| `web/src/services/keyService.ts`  | wallet-signed nonce and content-key request client                             |
| `web/src/utils/crypto.ts`         | AES-256-GCM helpers                                                            |
| `web/src/utils/protectedAudio.ts` | demo/local encrypted audio refs and deterministic browser key derivation       |
| `web/server/signaling.mjs`        | Socket.IO signaling server                                                     |
| `services/api/`                   | Fastify backend for health, uploads, nonces, key delivery, and access checks   |
| `contracts/evm/`                  | Hardhat project for smart-runtime contracts                                    |
| `contracts/evm/contracts/`        | Solidity contracts, pallets, libraries                                         |
| `contracts/evm/scripts/deploy.ts` | local/testnet deployment script                                                |
| `deployments.json`                | current deployed factory, directory, initializer, and pallet addresses         |

## 6. Smart Contract Specification

### 6.1 Deployment Model

Dotify uses an EVM smart-runtime system on Paseo Asset Hub.

- `ArtistRuntimeFactory` deploys one personal `SmartRuntime` per artist.
- `ArtistDirectory` maps each artist address to its runtime.
- `SmartRuntime` is assembled from shared pallets.
- `DotifyRuntimeInitializer` initializes runtime music state during deployment.

Current testnet deployment:

- factory: `0x835a626a9a6965b197d079ae56b1ec94033c2699`
- directory: `0x4e883827d61e573094c7b777bae323070ea9f954`
- chain: Paseo Asset Hub, chainId `420420417`

Security status: these configured addresses point to a fresh factory/directory
whose registry facet matches the source-level owner-only `musicRegRegister`
implementation. Read-only audit at finalized block `13103348` verified the
factory/directory pairing, the corrected registry code hash
`0x8ade82431086a7c3fa03c39dd602e7abee4e4b588b9246adeb36537cafff6b57`, zero
finalized runtimes, and zero pending runtimes. New artist runtime creation and
release registration are therefore enabled for this deployment. The legacy
quarantined deployment and its remediation procedure remain documented in
[`docs/operations/registry-facet-remediation.md`](docs/operations/registry-facet-remediation.md).

### 6.2 Runtime Pallets

The runtime includes:

- `DiamondCutPallet`: runtime pallet update mechanics.
- `DiamondLoupePallet`: runtime introspection.
- `OwnershipPallet`: runtime ownership.
- `MusicRegistryPallet`: track registration, reads, and deactivation.
- `MusicRoyaltiesPallet`: Classic access payment, bounded royalty settlement,
  and claimable failed recipient shares.
- `MusicAccessPallet`: access checks and personhood-level state.

### 6.3 Track Record

A registered track stores:

- artist address;
- token ID;
- title;
- artist display name;
- description;
- cover image reference;
- audio reference;
- metadata reference;
- artist contract reference;
- royalty basis points;
- access mode;
- Classic price;
- required personhood level;
- registration block;
- active flag.

### 6.4 Access Modes

`Human free`:

- for listeners without an independent grant, requires a supported chain
  status at or above the artist’s minimum for the exact account and context;
- uses [Lite or Full, or Full alone](docs/reference/personhood-status-policy.md).
  Lite attests an account. Only Full represents the stronger personhood check.
  Existing enum names remain part of the stored data.

`Classic`:

- requires payment through `musicRoyPayAccess(contentHash)`;
- records paid access for the listener with no fixed expiry in the current
  runtime;
- settles payment according to royalty splits, while failed recipient transfers
  remain claimable instead of blocking access.

Original artists have access to their own active
tracks. Inactive tracks deny playback for everyone, including the original
artist and previously paid listeners.

### 6.5 Contract Tests

The active runtime tests cover:

- runtime factory deployment;
- artist runtime creation;
- track registration and deactivation;
- paid access, royalty settlement, and claimable recipient fallback;
- personhood-gated access;
- isolation between artist runtimes.

The unused monolithic NFT registry has been removed. The frontend uses the
artist runtime pallets and generated interfaces.

## 7. Audio And Metadata Specification

### 7.1 Upload Pipeline

For a production uploaded track when `VITE_DOTIFY_API_URL` is configured:

1. The browser reads the audio file.
2. The browser computes a blake2b-256 content hash.
3. The browser sends the raw audio file and content hash to the backend upload
   endpoint.
4. The backend derives the per-track content key from the active backend
   content-key version, encrypts the full audio with AES-256-GCM, and pins the
   encrypted bytes to Pinata.
5. The cover image is uploaded through the backend.
6. A canonical Dotify metadata manifest is validated and uploaded through the
   backend.
7. The manifest can also be archived to Paseo Bulletin Chain when the advanced
   Bulletin option is enabled and a Substrate signer is available.
8. The artist registers the track on their runtime.

For a local/demo uploaded track when `VITE_DOTIFY_API_URL` is unset:

1. The browser reads the audio file.
2. The browser computes a blake2b-256 content hash.
3. The browser encrypts the audio bytes with AES-256-GCM.
4. The encrypted bytes are uploaded to Pinata.
5. The cover image is uploaded to Pinata.
6. A Dotify metadata manifest is uploaded to Pinata and becomes the canonical
   `metadataRef`.
7. The manifest can also be archived to Paseo Bulletin Chain when the advanced
   Bulletin option is enabled and a Substrate signer is available.
8. The artist registers the track on their runtime.

### 7.2 Audio References

Encrypted audio uses:

```text
dotify:enc:ipfs://<CID>
dotify:enc:v2:ipfs://<CID>
dotify:enc:v2:key-vN:ipfs://<CID>
```

The first form is the legacy whole-file encrypted object. New production
uploads use the DAV2 chunked container with an explicit `key-vN` token. The
middle form is legacy DAV2 using the v1 `contentHash` key scope. Plain
`ipfs://<CID>` audio references may still be handled by the frontend, but
registered Dotify uploads should use encrypted refs.

### 7.3 Encryption Model

Production audio protection uses the backend as the key boundary:

- full audio is encrypted with AES-256-GCM server-side;
- per-track keys are derived from backend-only versioned key material;
- `CONTENT_KEY_MASTER_SECRET` remains the compatibility source for v1/v2, while
  `CONTENT_KEY_MASTER_SECRETS` and `CONTENT_KEY_ACTIVE_VERSION` support
  additive rotation for future uploads;
- a wallet signature opens a short-lived session, with a legacy signed
  per-request fallback for older backends;
- signature schemes are explicit: standalone clients use `eip191`, and Product
  clients may use `product-sr25519-v1` only when the Product account public key
  derives to the requester H160 address;
- the frontend requests keys through `POST /api/tracks/:contentHash/key-request`;
- the backend verifies the session or signature, resolves the artist runtime,
  and calls `musicAccCanAccess` before releasing a key;
- Free-key requests need no wallet, but the backend still verifies the current
  zero-address access decision on-chain;
- denials return no content key and no degraded audio.

The grant is temporary; the derived AES key is deterministic for the release and
version. Removing or rotating a secret cannot retract a key already learned by a
client. Compromise recovery may require re-encrypting affected audio and
updating releases to point at new refs.

Demo/local audio protection is still best-effort and browser-side:

- encrypted audio is produced with AES-256-GCM;
- the app derives a deterministic content key from `VITE_CONTENT_SECRET` and
  the content hash;
- the encrypted IPFS object is not directly playable by an HTML audio element;
- `VITE_CONTENT_SECRET` is bundled into the frontend, so this is not a
  production key boundary.

Dotify protects distribution access. It does not promise absolute DRM or prevent
recording after authorized playback.

The access-v2 model deliberately retired the production preview path. An artist
chooses free or paid Classic listening explicitly in the Studio candidate.
Existing verification policies retain their access checks. A future artist-chosen excerpt would be a distinct
asset and policy, not a key leak or client-generated slice.

### 7.4 IPFS Gateway Reads

The frontend reads manifests and encrypted audio through gateway fallback logic:

- primary gateway: `VITE_PINATA_GATEWAY`;
- optional configured fallbacks: `VITE_IPFS_READ_GATEWAYS`;
- built-in public fallbacks include Pinata's public gateway, `ipfs.io`,
  `dweb.link`, and Paseo IPFS.

This protects the app from custom gateway authorization failures such as `401`
responses on otherwise public files.

## 8. Playback And Access Enforcement

### 8.1 Full Playback

When a registered track is selected:

1. The app resolves the track from the runtime catalog.
2. Free tracks continue without a wallet; gated tracks require a listener
   identity before individual access can be checked.
3. The app checks `musicAccCanAccess(contentHash, listener)` for local UI state.
4. For production encrypted tracks, the app requests a content key from the
   backend with a short-lived signed session (or legacy signed request) and
   purpose `individual`; Free tracks use the separately verified free-key path.
5. The backend performs the authoritative access check before returning a key.
6. If access is allowed, the app fetches encrypted bytes from IPFS.
7. The app decrypts the full audio in the browser using the backend-delivered
   key (or the demo/local derived key for demo-published tracks).
8. The app creates a local object URL and assigns it to the audio element.

If no listener identity is available, the app must fail closed for gated
tracks. Free tracks remain wallet-free. Artist registration and release
publication require an explicit artist account; dev EVM accounts must not sign
public user or artist flows.

### 8.2 Restricted Playback Gate

If access is denied:

1. The app assigns no protected audio source and delivers no key.
2. The player shows the exact missing condition: sign in, support/pay, or verify
   personhood.
3. A room remains open if its host lacks access, but it streams no protected
   audio until the host unlocks, verifies, or selects a playable track.
4. Room guests are never asked to satisfy the host's access policy.

Warning behavior:

- No connected wallet: prompts the listener to sign in before access can be
  checked.
- Verification restrictions explain the Polkadot status and any supported action.
- Classic restriction: explains required payment and shows a payment action.

### 8.3 Classic Unlock

For Classic tracks:

1. The listener clicks the payment action.
2. The app calls `musicRoyPayAccess(contentHash)` with the track price.
3. The app waits for transaction confirmation.
4. The app re-reads `musicAccHasPaid(contentHash, listener)` and
   `musicAccCanAccess(contentHash, listener)`.
5. Full playback loads only when the runtime confirms playable access. If the
   payment was included but access is not confirmed, Dotify keeps protected
   audio closed and shows the transaction hash for inspection.

## 9. Listening Room Specification

### 9.1 Signaling

The signaling server is a Node/Socket.IO process. It handles:

- room creation;
- room discovery;
- room join;
- room track metadata updates;
- player state updates;
- WebRTC offer/answer relay;
- ICE candidate relay;
- disconnect cleanup.

The server does not stream media. It only coordinates peers.

### 9.2 Media Transport

The host browser:

- plays the selected audio source locally;
- captures the audio element through `captureStream`;
- creates one `RTCPeerConnection` per listener;
- sends audio tracks to listeners.

The listener browser:

- receives the remote media stream;
- plays it through a remote audio element;
- follows host player state.

### 9.3 Room Limitations

- A room has one host.
- If the host leaves, the room ends.
- There is no host handoff.
- Room playback is intentionally host-access based; room listeners are not
  independently gated for the default public-room policy.
- Public deployments require a hosted signaling server.

## 10. Frontend Runtime Configuration

Important browser-exposed variables:

| Variable                  | Purpose                                                                                    |
| ------------------------- | ------------------------------------------------------------------------------------------ |
| `VITE_DOTIFY_DEPLOYMENT`  | build-time deployment safety mode; set `production` for public production builds           |
| `VITE_DOTIFY_HOST_MODE`   | Product host mode (`off`, `auto`, or `required`)                                           |
| `VITE_DOTIFY_PRODUCT_ID`  | `.dot` name used for app-scoped Product account derivation                                 |
| `VITE_PUBLIC_APP_URL`     | canonical public room-link origin for Product/container builds                             |
| `VITE_DOTIFY_DEBUG_PANEL` | optional flag that shows the read-only Production readiness panel under `You`              |
| `VITE_SIGNAL_URL`         | Socket.IO signaling server URL                                                             |
| `VITE_LOCAL_WS_URL`       | local Substrate websocket URL                                                              |
| `VITE_LOCAL_ETH_RPC_URL`  | local EVM RPC URL                                                                          |
| `VITE_BULLETIN_WS_URL`    | Paseo Bulletin Chain RPC                                                                   |
| `VITE_PINATA_JWT`         | restricted Pinata JWT for browser demo uploads                                             |
| `VITE_PINATA_GATEWAY`     | primary IPFS gateway                                                                       |
| `VITE_IPFS_READ_GATEWAYS` | comma-separated IPFS read fallbacks                                                        |
| `VITE_DOTIFY_API_URL`     | backend API URL for production uploads and wallet-signed key requests                      |
| `VITE_CONTENT_SECRET`     | optional demo/local 32-byte hex content-key derivation secret; never a production boundary |
| `VITE_TURN_URL`           | optional browser-visible TURN fallback; API grants are preferred for production rooms      |

Server/script variables:

| Variable                    | Purpose                                              |
| --------------------------- | ---------------------------------------------------- |
| `SIGNAL_PORT`               | local signaling server port                          |
| `SIGNAL_ORIGINS`            | allowed frontend origins for signaling               |
| `API_PORT`                  | backend API port                                     |
| `API_ORIGIN`                | backwards-compatible singular frontend CORS origin   |
| `API_ORIGINS`               | comma-separated exact frontend CORS origins          |
| `PASEO_ASSET_HUB_RPC`       | backend RPC endpoint for access checks               |
| `DOTIFY_DIRECTORY_ADDRESS`  | backend ArtistDirectory address for runtime lookup   |
| `DOTIFY_CHAIN_ID`           | chain ID expected in signed key requests             |
| `PINATA_JWT`                | backend-only Pinata credential                       |
| `CONTENT_KEY_MASTER_SECRET` | backend-only compatibility content-key secret        |
| `CONTENT_KEY_MASTER_SECRETS` | backend-only retained key-version map               |
| `CONTENT_KEY_ACTIVE_VERSION` | backend-only active version for new encrypted audio |
| `TURN_URLS`                 | public TURN relay URLs returned by `/api/turn/grant` |
| `TURN_REST_SECRET`          | backend-only TURN REST HMAC secret                   |
| `BULLETIN_ACCOUNT`          | dev account used by Bulletin deploy script           |

## 11. Wallet And Account Design

Dotify supports two public account authorities:

- browser wallet extension signing through EVM wallet providers;
- Product-host app-scoped identity for presence, rooms, protected key/session
  proofs, and opt-in Product CDM writes when that adapter is selected.

Room guests and Free playback do not require either account path. Wallet prompts
appear only when the user starts a paid, protected, or artist action that needs
account authority.

### 11.1 Retired Passkey-Only Wallet Route

The earlier passkey-backed local key derivation path used WebAuthn PRF output to
derive a local EVM key. That route is no longer available in public Dotify
flows. Generic WebAuthn support is not enough to prove PRF output is available,
and the derived account can change when local credential metadata, RP/origin,
device sync, authenticator support, or salt changes.

Old browsers may still contain the legacy `dotify:passkey:credId` lookup value.
Dotify may show a cleanup notice for that local value, but it does not treat it
as a recoverable wallet and does not create a replacement passkey account.
Forgetting that value removes only Dotify's browser-local lookup data; it does
not delete the passkey from the operating system, password manager, or hardware
authenticator.

### 11.2 Future Passkey Direction

Passkeys can return only as an authentication or recovery factor attached to an
existing EVM wallet or Product host account. A backend-backed design may store:

- application user ID;
- parent EVM or Product account identifier;
- WebAuthn credential ID;
- WebAuthn public key;
- sign counter and backup eligibility metadata;
- creation and last-used timestamps;
- display metadata such as device label.

The backend must not store:

- WebAuthn PRF output;
- EVM private keys;
- Substrate private keys;
- raw `KeyManager` seed material;
- derived symmetric content keys.

That future flow must explicitly bind the passkey to the existing account and
must not imply that a passkey-derived EVM key migrates across standalone web,
`.dot` gateways, and Product host origins.

## 12. Build And Deployment

### 12.1 Web App

Local development:

```bash
cd web
npm install
npm run dev:listen
```

Production build:

```bash
cd web
VITE_DOTIFY_DEPLOYMENT=production \
VITE_SIGNAL_URL=https://dotify-signal.example \
VITE_DOTIFY_API_URL=https://dotify-api.example \
VITE_PINATA_GATEWAY=https://gateway.example \
VITE_IPFS_READ_GATEWAYS=https://paseo-ipfs.example,https://dweb.example \
npm run build
```

When `VITE_DOTIFY_DEPLOYMENT=production` is set, the build fails if required
production URLs are missing, use loopback/insecure origins, or if
`VITE_PINATA_JWT` / `VITE_CONTENT_SECRET` are present in the browser bundle.

Bulletin/IPFS single-file build:

```bash
cd web
npm run build:bulletin
npm run deploy:bulletin
```

### 12.2 Contracts

Local deployment:

```bash
cd contracts/evm
npm install
npm run deploy:local
```

Paseo Asset Hub testnet deployment:

```bash
cd contracts/evm
npm run deploy:testnet
```

Verification:

```bash
cd contracts/evm
npm run verify:testnet
```

Tests:

```bash
cd contracts/evm
npm test
```

## 13. Non-Functional Requirements

### 13.1 Security

- Do not use unrestricted Pinata JWTs in frontend environments.
- Treat browser-side encryption as demo protection.
- Move production pinning and key delivery behind authenticated services.
- Keep runtime contract access checks as the source of truth for policy.
- Keep passkeys out of public wallet routes until they are explicitly bound to
  an existing EVM or Product account.

### 13.2 Availability

- IPFS reads must use gateway fallback.
- Public listening rooms require a hosted signaling server.
- IPFS metadata is the canonical release metadata source.
- Bulletin metadata should be treated as optional archival availability, not the
  default publish path.

### 13.3 Compatibility

- Development requires Node 22 and npm 10+.
- WebRTC host mode requires browser support for audio element `captureStream`.
- Public wallet mode requires an EVM wallet provider or a compatible Product
  host account.

## 14. Current Limitations

- Browser-side Pinata upload and `VITE_CONTENT_SECRET` are still available for
  local/demo mode and must not be used as public production boundaries.
- DAV2 Range/MSE playback still needs a documented real-browser, media-container,
  and gateway validation matrix before P3 is release-ready.
- Passkey-only accounts are retired from public routes; legacy browser-local
  passkey lookup data can be forgotten but is not treated as a recoverable
  wallet.
- The [live reader control](docs/backlog/implementation/evidence/W17.md)
  covers None. Positive proofs, Host consent and identity binding remain open.
- Frontend e2e coverage exists for Classic unlock, artist publish, and room
  join/host-access behavior.
- Production catalog browsing now uses the backend read model when
  `VITE_DOTIFY_API_URL` is configured. Its durable baseline is an atomic
  single-writer JSON snapshot; horizontal API replicas require shared storage.
- `App.tsx` is now a thin shell, but `useCatalog`, `useSession`,
  `useArtistConsole`, `PlayerView`, and the historical stylesheet remain large.
- Frontend contract bindings are generated from Hardhat artifacts; keep the
  generation check in the contract workflow.
- Legacy monolithic registry contracts remain in the repository.

## 15. Improvement Backlog

Priority improvements:

1. Reconcile the local backlog with GitHub Project 5 and keep drift visible in
   PR checks.
2. Complete real-browser DAV2 Range/MSE and two-device room validation.
3. Operate and monitor public backend and signaling infrastructure for DotNS /
   Bulletin builds.
4. Finish security hardening for publish intents, auth chain binding, durable
   revocation, realtime reconnect, and short-lived TURN credentials.
5. Validate the delivered Product host/account and Bulletin/DotNS deployment
   baseline, then wire frontend Product-signed key/session requests, real
   CDM-installed runtime packages through the experimental Product CDM/PAPI
   adapter, and run a bounded Statement Store presence spike.
6. Move the large catalog, session, artist, and player workflows behind domain
   ports and application use cases.
7. Validate the cacheable catalog API's warm/cold p75 budgets under public seed
   traffic, then move its single-writer snapshot to shared storage before
   horizontal scaling.
8. Harden production wallet support across public flows.
9. Add backend-backed passkey attachment only after it can bind to an existing
   EVM wallet or Product account without creating a replacement identity.
10. Integrate live Humanity / Individuality data only after the research ticket
    proves source, proof shape, privacy, and address binding.
11. Archive or remove the legacy monolithic registry path.
12. Add deployment smoke tests and finish frontend health surfaces.

## 16. Acceptance Criteria For MVP

The project reaches a coherent public testnet MVP when:

- an external artist can connect a real wallet and create a runtime;
- the artist can upload, encrypt, pin, and register a track;
- an external listener can browse the registered catalog;
- a Free track reaches first sound without a wallet;
- a Classic listener can pay and unlock full playback;
- a Human free listener can unlock based on a live personhood source;
- unauthorized listeners receive no protected audio and see the exact access
  action;
- a host can open a room from an authorized track;
- listeners can join through a shared link without a wallet and never receive a
  content key or protected source reference;
- critical flows have automated test coverage.
