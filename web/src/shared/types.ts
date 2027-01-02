export type Mode = 'host' | 'listener';
export type PersonhoodLevel = 'DIM1' | 'DIM2';
export type View = 'listen' | 'player' | 'rooms' | 'you';
export type AccessMode = 'human-free' | 'classic' | 'free' | 'subscription';
export type SocketStatus = 'offline' | 'connecting' | 'online' | 'error';
export type PeerStatus = 'waiting' | 'connecting' | 'connected' | 'disconnected';
export type SessionAction = 'idle' | 'creating' | 'joining';
export type AssetAction = 'idle' | 'audio' | 'cover';
export type ArtistTab = 'overview' | 'new' | 'releases' | 'royalties' | 'rights' | 'advanced';
export type ReleaseStep = 'assets' | 'metadata' | 'access' | 'review';
export type TransactionFeedbackTone = 'pending' | 'success' | 'error';
export type TransactionFeedbackStepStatus = 'complete' | 'active' | 'submitted' | 'upcoming';
export type TransactionProofKind = 'evm-transaction' | 'substrate-extrinsic';
export type UiNoticeTone = 'info' | 'success' | 'error';

export type TransactionFeedbackFact = {
  label: string;
  value: string;
  presentation?: 'measurement';
  href?: string;
  code?: boolean;
  copyValue?: string;
  copyLabel?: string;
};

export type RoyaltySplit = {
  label: string;
  recipient: `0x${string}`;
  bps: number;
};

export type ReleaseRoyaltySplitDraft = {
  id: string;
  label: string;
  recipient: string;
  bps: number;
};

export type ReleaseKind = 'single' | 'album-track' | 'ep-track' | 'live' | 'remix' | 'other';

export type ReleaseCreditRole = 'performer' | 'writer' | 'composer' | 'producer' | 'featured-artist' | 'engineer' | 'other';

export type ReleaseCredit = {
  name: string;
  role: ReleaseCreditRole;
};

/** Artist-declared editorial context. Runtime access and payment policy remain authoritative elsewhere. */
export type ReleaseEditorialMetadata = {
  releaseKind: ReleaseKind;
  projectTitle: string;
  version: string;
  releaseDate: string;
  genres: string[];
  languages: string[];
  credits: ReleaseCredit[];
  label: string;
  productionLocation: string;
  explicitContent: boolean;
  isrc: string;
  copyrightNotice: string;
  masterNotice: string;
};

export type TrackInfo = {
  runtimeAddress?: `0x${string}`;
  title: string;
  artist: string;
  duration: number;
  updatedAt: number;
  imageRef?: string;
  audioRef?: string;
  priceDot?: string;
  bulletinRef: string;
  metadataRef?: string;
  description?: string;
  accessMode?: AccessMode;
  hash: `0x${string}` | '';
  personhoodLevel?: PersonhoodLevel;
};

export type PlayerState = {
  /** Server-aged join snapshot: interrupted playback, not an intentional pause. */
  stale?: boolean;
  playing: boolean;
  duration: number;
  updatedAt: number;
  currentTime: number;
};

export type ListenerRecord = {
  id: string;
  status: PeerStatus;
  displayName: string;
};

export type RoomPresenceListener = Pick<ListenerRecord, 'id' | 'displayName'>;

export type CatalogTrack = {
  id: string;
  zone: string;
  title: string;
  artist: string;
  artistAddress?: `0x${string}`;
  audioRef: string;
  imageRef: string;
  priceDot: string;
  pricePlanck?: bigint;
  localUrl?: string;
  duration?: number;
  hash: `0x${string}`;
  description: string;
  bulletinRef: string;
  metadataRef: string;
  artistContractRef?: string;
  royaltyBps: number;
  txHash?: `0x${string}`;
  durationLabel: string;
  accessMode: AccessMode;
  active?: boolean;
  source: 'seed' | 'artist';
  royaltySplits: RoyaltySplit[];
  personhoodLevel: PersonhoodLevel;
  encrypted: boolean;
  registeredAtBlock?: number;
};

export type PublicationTarget = { runtime: `0x${string}`; account: `0x${string}` };

export type OnchainTrackRecord = {
  artist: `0x${string}`;

  title: string;
  artistName: string;
  description: string;
  imageRef: string;
  audioRef: string;
  metadataRef: string;
  artistContractRef: string;
  royaltyBps: number;
  accessMode: number;
  pricePlanck: bigint;
  requiredPersonhood: number;
  registeredAtBlock: bigint;
  active: boolean;
};

export type RegistryCatalogTrack = CatalogTrack & {
  artistAddress: `0x${string}`;
  pricePlanck: bigint;
  registeredAtBlock: number;
};

export type RoyaltySettlementState = 'paid' | 'claimable' | 'claimed' | 'legacy';

export type RoyaltyRuntimeSummary = {
  runtimeAddress: `0x${string}`;
  artistAddress?: `0x${string}`;
  artistName: string;
  trackCount: number;
  trackTitles: string[];
  claimableWei: bigint | null;
};

export type RoomPlaybackMode = 'full' | 'preview';

export type OpenRoom = {
  hostConnected?: boolean;
  roomId: string;
  title?: string;
  hostName: string;
  createdAt: number;
  expiresAt?: number;
  listenerCount: number;
  maxListeners?: number;
  isFull?: boolean;
  track: TrackInfo | null;
  playerState: PlayerState | null;
  // Host-based room access doctrine: the HOST satisfies the track policy;
  // listeners never need wallet access to listen inside a room.
  playbackMode?: RoomPlaybackMode;
  hostAccessRequired?: boolean;
  listenersNeedWalletAccess?: false;
  /** Discovery transport only; it does not change the Socket.IO join path. */
  discoverySource?: 'signal' | 'statement-store';
};

export type SoloListeningByTrackHash = Record<string, number>;

export type CreateRoomResponse = { ok: true; roomId: string; hostName: string; hostResumeToken: string; expiresAt?: number } | { ok: false; error: string };

export type RoomDiscoveryScope = 'nearby' | 'worldwide';

export type ResumeRoomResponse =
  | {
      ok: true;
      roomId: string;
      resumedDiscovery?: RoomDiscoveryScope;
      hostName: string;
      listenerCount: number;
      listeners: RoomPresenceListener[];
      chatHistory?: RoomChatMessage[];
      activity?: RoomActivity[];
      pinnedMessage?: RoomChatMessage | null;
      lineup?: RoomLineupItem[];
      expiresAt?: number;
    }
  | { ok: false; error: string; code?: string };

// Social layer message shapes. Deliberately transport-agnostic: nothing in
// here knows about sockets, so a Statement Store presence layer can adopt
// the same shapes later (see docs/backlog/20-room-social-layer.md).
export type RoomArtist = { name: string; title: string; runtime: string; hash: string };
export type RoomActivity = {
  id: string;
  kind: 'joined' | 'left' | 'artist-joined' | 'artist-left' | 'track' | 'queue';
  text: string;
  ts: number;
  artist?: RoomArtist;
};
export type RoomTyping = { id: string; name: string; expiresAt: number };
export type RoomChatMessage = {
  id: string;
  text: string;
  senderId: string;
  senderName: string;
  ts: number;
  artist?: RoomArtist;
  replyTo?: { id: string; text: string; senderId: string; senderName: string };
  mentions?: string[];
};

export type RoomReactionEvent = {
  id: string;
  emoji: string;
  senderId: string;
  senderName: string;
  ts: number;
};

// A collaborative request: a participant proposes a track to hear next. Text
// intent, attributed to a real display name; the host vetoes or clears.
// Transport-agnostic like the other social shapes.
export type RoomRequest = {
  id: string;
  text: string;
  senderId: string;
  senderName: string;
  ts: number;
};

// Public, ephemeral room playback plan. It intentionally carries presentation
// metadata only: listeners receive the host's WebRTC stream, never an audio or
// manifest reference. The server accepts updates from the authenticated host
// socket only and drops the list when the room closes.
export type RoomLineupItem = {
  trackId: string;
  title: string;
  artist: string;
  imageRef?: string;
  hash: `0x${string}` | '';
  accessMode?: AccessMode;
};

export type JoinRoomResponse =
  | {
      ok: true;
      roomId: string;
      hostId: string;
      hostName: string;
      listenerCount: number;
      track: TrackInfo | null;
      playerState: PlayerState | null;
      playbackMode?: RoomPlaybackMode;
      chatHistory?: RoomChatMessage[];
      activity?: RoomActivity[];
      pinnedMessage?: RoomChatMessage | null;
      listenerResumeToken?: string;
      artistAnnounced?: boolean;
      requests?: RoomRequest[];
      lineup?: RoomLineupItem[];
      listeners?: RoomPresenceListener[];
      expiresAt?: number;
    }
  | { ok: false; error: string; code?: string };

export type TurnCapabilityResponse = { ok: true; capability: string; expiresAt: number } | { ok: false; error: string; code?: string };

export type CapturableMediaElement = HTMLMediaElement & {
  captureStream?: () => MediaStream;
  mozCaptureStream?: () => MediaStream;
};

export type TransactionFeedback = {
  /** Stable identity for background operation tracking, not a settlement proof. */
  operationId?: string;
  /** Defaults to payment for existing payment flows. */
  operationKind?: 'payment' | 'publication' | 'release-update';
  /** An uncertain submission allows only a manual read. Only confirmed approvals start a catalog clock. */
  publicationVisibility?: 'checking' | 'delayed' | 'unconfirmed';
  /** Local timing of a catalog read, never an estimate of publication. */
  publicationCheck?: { approvedAt: number; next: number | 'reading' | 'paused' };
  /** Resume a displaced publication status as a button until the artist opens it. */
  resumeMinimized?: true;
  /** A queue cleanup has its own status. It never submits the track. */
  removingPreparation?: true;
  /** A single status read cannot advance a publication. */
  checkingPreparation?: true;
  /** checkPreparation is limited to a saved publication before any submitted proof. */
  recoveryAction?: { label: string; run: () => void; confirmPreparationRemoval?: { title: string }; checkPreparation?: boolean; disabled?: boolean };
  tone: TransactionFeedbackTone;
  title: string;
  message: string;
  txHash?: `0x${string}`;
  /** Selects the explorer that can resolve the returned transaction hash. */
  proofKind?: TransactionProofKind;
  facts?: TransactionFeedbackFact[];
  /** Optional implementation records kept behind an explicit disclosure. */
  technicalFacts?: TransactionFeedbackFact[];
  steps?: {
    label: string;
    detail: string;
    status: TransactionFeedbackStepStatus;
    txHash?: `0x${string}`;
  }[];
};

export type UiNotice = {
  id: string;
  tone: UiNoticeTone;
  title: string;
  message: string;
};

export type AccessGate = {
  track: CatalogTrack;
  title: string;
  message: string;
  hint: string;
  actionType: 'none' | 'personhood' | 'payment' | 'signin';
};

export type RoyaltyPayment = {
  id: string;
  runtimeAddress: `0x${string}`;
  trackHash: `0x${string}`;
  trackTitle: string;
  listener: `0x${string}`;
  recipient: `0x${string}`;
  amountWei: bigint;
  amountDot: string;
  settlement: RoyaltySettlementState;
  pendingTotalWei?: bigint;
  claimedAtMs?: number | null;
  claimTransactionHash?: `0x${string}`;
  proofKind?: TransactionProofKind;
  claimProofKind?: TransactionProofKind;
  paidAtMs: number | null;
  transactionHash: `0x${string}`;
  blockNumber: bigint;
  logIndex: number;
};
