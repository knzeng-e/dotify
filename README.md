<p align="center">
  <a href="docs/presentation/README.md"><img src="web/src/assets/lagon/le-fil.webp" alt="Dotify presentation. Le fil shows three listeners sharing a song by the sea, on a train and at home." width="960"></a>
</p>

# Dotify

**Let the music connect the dots**

Dotify turns a shared link into a listening room. Discover music through the
people playing it, join the conversation, and support its creators. Artists
publish through their own smart runtime, keeping control over their catalog,
access policies, rights and value flows.

[Try the Web app](https://muzinga.netlify.app) ·
[Tour Dotify](https://knzeng-e.github.io/dotify-dashboard/) ·
[Explore the project](https://knzeng-e.github.io/dotify/) ·
[Presentation in English and French](docs/presentation/README.md) ·
[Read the docs](docs/README.md) ·
[Develop locally](docs/how-to/develop-locally.md)

Dotify runs on **Polkadot test networks**. In December 2026, the artist
confirmed solo and room playback of *Adang Fobe* on Product 0.1.94.
After the Web and Product 0.1.107 rollout, an artist published a full-length
track and the [catalog check](docs/backlog/implementation/listening-coherence.md)
found it active. The [0.1.108 delivery](docs/backlog/implementation/evidence/product-0.1.108-rollout-2026-12-23.md)
brought Lagon to Web and Product. The [next checks](docs/backlog/implementation/listening-and-publication-readiness.md)
cover independent artists, reliable playback, storage renewal and payments
before a [public pilot](docs/operations/pilot-release-plan.md).

<details>
<summary>Earlier streaming releases</summary>

Internal testing uses one authenticated streaming format. The [streaming-only
reset](docs/adr/0033-streaming-only-internal-reset.md) was deployed in Product
0.1.58. The [0.1.63 API/Web rollout](docs/backlog/implementation/evidence/product-0.1.63-rollout-2026-10-28.md)
activated shared API state; [Product 0.1.65](docs/backlog/implementation/evidence/product-0.1.65-rollout-2026-10-28.md)
adds early-segment mobile AAC streaming and an accessible build/reader view
while preserving that state and catalog. Physical-device
and public-pilot acceptance remain separate gates.

</details>

## Listen together

1. Open a track in **Music**, then choose **Open a room**.
2. Give people a name to recognize you by, and optionally name the room.
3. Share its invitation link. Guests enter a nickname and join without a wallet.

Rooms start **Link only**. Hosts can choose **Nearby** or **Everyone** for
Worldwide discovery. The room galaxy combines opted-in nearby rooms with
Worldwide rooms, while private invitations remain available independently of
location. Nearby uses approximate areas, not a public map of people's positions.

[Hosting, joining and visibility](docs/how-to/listen-together.md)

## A look inside

The [bilingual Studio and rooms review](docs/backlog/implementation/evidence/W26.md)
covers the current candidate. These screenshots use local demo
tracks, listeners and rooms. The counts reflect those browser sessions.
[Capture source and reproduction](docs/images/release-preview/README.md).

**Discover music**

![Music catalog with the artist’s own tracks](docs/images/release-preview/music-desktop.jpg)

**Find a listening room**

The **Room view** picker offers **Radar**, **Cards** and **List** over the same live rooms. Filter by Nearby or Worldwide, or explore both.
Hover over a room, or tap it on mobile, to read its invitation, meet the host,
and see the current music and listeners before joining.

![Three parallel rooms with different covers, orbiting listeners and Nearby and Worldwide discovery](docs/images/release-preview/rooms-desktop.jpg)

**Share the moment**

![A listening room with shared playback and conversation](docs/images/release-preview/room-desktop.jpg)

<details>
<summary>Mobile listening, room controls and Studio</summary>

In this candidate [browsing live invitations](docs/how-to/listen-together.md#browse-live-rooms)
sends no request to the host. Join to hear the room. **Edit** changes the invitation
independently of visibility. Choose English or French in **You → Settings**
or **Moi → Réglages**. The [wallet](docs/backlog/lagon.md#language-studio-and-received-payments)
shows unread payments. Open a receipt to mark it read.

In Studio, **Tracks → Publish a track** opens the editor for one recording.
In French, choose **Titres → Publier un titre**. The artist can credit it
as a single or as a track from an album or EP.

[Retrouver sa salle](docs/images/release-preview/current-mobile-fr.jpg) ·
[Revenir à la discussion](docs/images/release-preview/room-desktop-fr.jpg) ·
[Le Studio sur téléphone](docs/images/release-preview/artist-mobile-fr.jpg) ·
[Le Studio sur ordinateur](docs/images/release-preview/artist-desktop-fr.jpg)

<p>
  <img src="docs/images/release-preview/live-mobile.jpg" alt="Music shows live rooms and the invitation to join" width="240" loading="lazy">
  <img src="docs/images/release-preview/room-mobile.jpg" alt="Mobile room with player, chat and bottom navigation" width="240" loading="lazy">
  <img src="docs/images/release-preview/edit-room-mobile.jpg" alt="The host editing the room name and description" width="240" loading="lazy">
</p>

Studio shows the approving account beside the artist name and the shared
listening choice. The wallet keeps network details available on demand.

<p>
  <img src="docs/images/release-preview/studio-mobile.jpg" alt="Artist name and shared listening consent" width="280" loading="lazy">
  <img src="docs/images/release-preview/wallet-mobile.jpg" alt="Wallet and collection shortcut" width="280" loading="lazy">
</p>

![Artist Studio with the artist’s tracks and publishing controls](docs/images/release-preview/artist-desktop.jpg)

![Mina reviews listening terms for Riverlight in Rights and support](docs/images/release-preview/rights-desktop.jpg)

</details>

## For artists

The separate [artist space](https://muzinga.netlify.app/artists) brings together
onboarding, release publication, editorial metadata, access rules, royalty
splits and contribution settings. Verified artists can see aggregate activity
for their music and visit public rooms carrying it. Private-room identifiers
are not exposed through those aggregates.

| Access mode | Individual listening                                                                                                                              |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Free        | No wallet required; the API verifies that the release is public.                                                                                  |
| Classic     | Paid access survives later mode changes while the release is active ([A05 candidate](docs/reference/paid-release-access.md)). Payments use its configured native asset, currently PAS on the test network.                                      |
| Human free  | The legacy policy can require Polkadot Lite or Full, or Full alone. The Studio candidate pauses new offers pending [real account and context checks](docs/research/proof-of-personhood-integration.md). |

Room access is different: the **host** must have permission to play the track;
guests receive a WebRTC audio stream, never its source file or content key.
[Access policy](docs/explanation/access-control-model.md) ·
[Content protection and its limits](docs/explanation/content-protection.md)

## Identify your app version

Open **You → About Dotify**, without connecting an account. Product builds show
Dotify's version; Web builds show their build identifier. **Copy app details**
includes only public build information and audio capabilities. If copying is
blocked, open **Technical details** and select the text or take a screenshot.
Polkadot App's own version is separate and is not inferred from Dotify's version.

## Develop locally

Use **Node 22 and npm 10+**. On a fresh checkout, from the repository root:

```sh
npm ci --prefix web
cp web/.env.example web/.env.local
npm run dev:listen --prefix web
```

This starts the Web app at <http://localhost:5273> and room signaling at
<http://localhost:8788>. The example frontend configuration also points to a
local API; follow the [local setup guide](docs/how-to/develop-locally.md) for
catalog browsing, protected playback and artist uploads. A local blockchain is
not required to use the configured testnet.

For deterministic flows without real wallets, keys or uploads, use the existing
[browser fixtures](web/README.md#verification).

## How it fits together

| Component                                                              | Responsibility                                                                               |
| ---------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| [Web app](web/README.md)                                               | React, TypeScript and Vite; Music, Rooms, You and the separate artist studio.                |
| [API](docs/explanation/architecture-overview.md#backend-api)           | Catalog indexing, uploads, encrypted audio, signed sessions and access-checked key delivery. |
| [Signaling](docs/explanation/listening-rooms.md)                       | Room membership, ephemeral conversation, scoped discovery and WebRTC negotiation.            |
| [Artist runtimes](contracts/README.md)                                 | Artist-owned contracts for catalog, access and value flows on Paseo Asset Hub.               |
| [Product integration](docs/explanation/product-devnet-architecture.md) | Host account/runtime adapters and Bulletin/DotNS app distribution.                           |

Master key material stays server-side; Pinata credentials stay with the private
publication service. Audio travels over
WebRTC directly or through TURN when needed; signaling does not carry it.
Protection controls source distribution and key delivery, not recording after
someone is authorized to hear music.

[Architecture](docs/explanation/architecture-overview.md) ·
[Security model](docs/security/content-key-delivery-threat-model.md) ·
[Deployment configuration](docs/operations/deployment-configuration.md)

## Contribute and follow progress

Start with the [documentation map](docs/README.md) and
[implementation plan](docs/backlog/implementation/README.md). GitHub
[Project 5](https://github.com/users/knzeng-e/projects/5) tracks live work;
[dated evidence](docs/backlog/implementation/evidence/) records what was tested.
Reliability and verified artist/listener journeys come before feature expansion.

Create focused branches from tested `dev`, preserve the room guest's walletless
entry, and follow the [contribution rules](AGENTS.md) and
[PR writing guide](docs/explanation/pull-requests-as-knowledge-sharing.md).
See [Web verification](web/README.md#verification) for commands.

Deployment addresses and rollout identities belong in
[deployments.json](deployments.json) and the
[operations runbooks](docs/operations/deployment-configuration.md), rather than a
second list here. The Product publication process is
[documented separately](docs/operations/product-devnet-deployment.md).

[GPL-3.0 license](LICENSE) · [English slides (PDF)](docs/presentation/dotify-showcase-2026.pdf) · [Présentation en français (PDF)](docs/presentation/dotify-showcase-2026-fr.pdf) · [PowerPoint and speaker notes](docs/presentation/README.md)

[W36](docs/backlog/implementation/evidence/W36.md) is activated in the test
deployment: two public APIs share PostgreSQL trust/catalog state and one private
publication-custody service. The [migration runbook](docs/operations/shared-api-state.md)
protects preserved data and rollback. Artist access rules and anonymous room
entry are unchanged.
