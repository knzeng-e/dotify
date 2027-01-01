import { requiresExplicitProductRoomEntry } from '../productHost/productHost';
import type { RoomDiscoveryScope } from '../../shared/types';
import { NEARBY_RADII, NEARBY_REFRESH_MS, NEARBY_TTL_MS } from '../../../shared/nearby-v2.mjs';
import type { RoomRealtimePort, RoomRequests } from './roomRealtimePort';
import type { NearbyResult, NearbySearchReply } from './nearbyTypes';
import { safeNearbyReply } from './nearbyTypes';
import {
  authorizeNearbyDeviceLocation,
  canRefreshNearbyDeviceLocation,
  canUseNearbyDeviceLocation,
  locateNearbyCell,
  queryNearbyLocationPermission
} from './nearbyLocation';

export type NearbyState = {
  phase: 'off' | 'locating' | 'checking' | 'active' | 'empty' | 'stale' | 'denied' | 'disconnected';
  message: string;
  results: NearbyResult[];
  retryInSeconds?: number;
  hiddenRooms?: { roomId: string; title: string }[];
  revocationPending?: boolean;
  revocationRetryable?: boolean;
  locationIssue?: 'host-unavailable';
};
type Source = { kind: 'device' } | { kind: 'manual'; cell: string } | { kind: 'worldwide' };
type Environment = {
  visible: () => boolean;
  supported: () => boolean;
  authorize?: (signal: AbortSignal) => Promise<void>;
  continuousDevice?: () => boolean;
  reauthorizeOnRefresh?: () => boolean;
  locate: (signal: AbortSignal, onCoarseFix?: () => void) => Promise<string>;
  permission: (signal: AbortSignal) => Promise<PermissionStatus | null>;
};
const initial: NearbyState = { phase: 'off', message: '', results: [] };
const copy: Record<string, string> = {
  DENIED: 'Location access was not granted. Check location permissions for Dotify and your Polkadot app or browser, then try again.',
  TIMEOUT: 'Your location took too long. Worldwide rooms are still available. Try again.',
  INACCURATE: 'Your location is too uncertain. Try near a window or check device location settings.',
  UNAVAILABLE: 'Location is unavailable here. You can still explore worldwide rooms or use a room link.',
  RATE_LIMITED: 'Too many nearby requests. Wait a minute, then try again.',
  DISABLED: 'Nearby is not available on this room service yet.',
  HOST_REQUIRED: 'Reconnect to your room, then enable nearby again.',
  HOST_LOCATION_UNAVAILABLE: 'This Polkadot app could not provide location access. You can still explore worldwide rooms or use a room link.',
  HOST_TIMEOUT: 'The Polkadot app did not answer the location request. Try again or use a room link.'
};

/** Owns only ephemeral discovery. It never creates a room, wallet or media peer. */
export class NearbySession {
  private revision = 0;
  private nextSearchAt = 0;
  private cooldownTimer: ReturnType<typeof setTimeout> | undefined;
  private source: Source | null = null;
  // The host's explicit room-lifetime choice is independent of a short network lease.
  private desiredSource: Source | null = null;
  private permissionBlocked = false;
  private hostLocationFailed = false;
  private searchVersion: 2 | 3 | 4 | 5 = 5;
  private watchId: string | null = null;
  private watchSequence = 0;
  private backgrounded = false;
  private lastResults: NearbyResult[] = [];
  private watchListening = false;
  private watchStarted = false;
  private pendingRemoval: { scope: RoomDiscoveryScope; confirmed: NearbyState; blocksPublication?: boolean } | null = null;
  private hostReady = true;
  private held = false;
  private radius = 5;
  private deviceSnapshotOnly = false;
  private reauthorizeOnRefresh = false;
  private abort: AbortController | null = null;
  private passive = false;
  private refreshDeferred = false;

  // Browsing while listening may use the remaining lease, never a new fix.
  setPassive(value: boolean) {
    if (this.host || value === this.passive) return;
    this.passive = value;
    if (this.source?.kind !== 'device') return;
    if (value) {
      if (!this.leaseDeadline) {
        // No settled watch yet. Invalidate the initial Host handshake too.
        this.pause();
      } else if (this.abort) {
        // Keep the watch, permission listener and expiry timers on their
        // current revision. Only the unfinished refresh loses authority.
        this.refreshDeferred = true;
        this.abort.abort();
      }
    } else if (this.refreshDeferred) {
      this.refreshDeferred = false;
      const rev = this.revision;
      clearTimeout(this.refresh);
      this.refresh = setTimeout(() => void this.update(rev), Math.max(0, this.nextSearchAt - Date.now()));
    }
  }

  private refresh: ReturnType<typeof setTimeout> | undefined;
  private expiry: ReturnType<typeof setTimeout> | undefined;
  private resultExpiry: ReturnType<typeof setTimeout> | undefined;
  private resultDeadlines = new Map<string, number>();
  private leaseDeadline = 0;
  private permission: PermissionStatus | null = null;
  private state = initial;
  private listeners = new Set<(state: NearbyState) => void>();
  private hidden = new Map<string, string>();
  private env: Environment;

  constructor(
    private port: RoomRealtimePort,
    private host: boolean,
    private enabled: boolean,
    env?: Environment
  ) {
    this.env = env ?? {
      visible: () => document.visibilityState === 'visible',
      supported: canUseNearbyDeviceLocation,
      authorize: authorizeNearbyDeviceLocation,
      continuousDevice: canRefreshNearbyDeviceLocation,
      reauthorizeOnRefresh: requiresExplicitProductRoomEntry,
      locate: locateNearbyCell,
      permission: queryNearbyLocationPermission
    };
  }
  snapshot = () => this.state;
  selection = () => ({ radius: this.radius, source: this.host ? this.desiredSource : this.source });
  subscribe = (listener: (state: NearbyState) => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  private set(state: NearbyState) {
    this.state = {
      ...state,
      hiddenRooms: [...this.hidden].map(([roomId, title]) => ({ roomId, title })),
      ...(this.hostLocationFailed ? { locationIssue: 'host-unavailable' as const } : {})
    };
    this.listeners.forEach(listener => listener(this.state));
  }
  private request<K extends keyof RoomRequests>(event: K, payload: RoomRequests[K]['input']): Promise<RoomRequests[K]['output']> {
    return new Promise((resolve, reject) => {
      if (!this.enabled || !this.port.connected || !this.hostReady) {
        reject(new Error('DISCONNECTED'));
        return;
      }
      // Publishing and revocation must survive connected polling backpressure,
      // especially immediately after room creation. Never queue across reconnect.
      this.port.request(event, payload, { connectedOnly: true, timeoutMs: 6000, volatile: false }, (error, reply) => {
        if (error || !reply) reject(new Error('DISCONNECTED'));
        else resolve(reply);
      });
    });
  }
  /** A superseded Room must never issue an unscoped command on its successor's socket. */
  retire() {
    this.enabled = false;
    this.pendingRemoval = null;
    this.stop();
  }

  private async removeInvitation() {
    const pending = this.pendingRemoval;
    if (!pending || !this.hostReady || !this.port.connected) return;
    const rev = this.revision;
    let confirmed = false;
    try {
      confirmed = (await this.request('nearby:off', {})).ok === true;
    } catch {
      // A timeout leaves the same uncertainty as a refusal.
    }
    if (rev !== this.revision || pending !== this.pendingRemoval) return;
    if (!confirmed) {
      // Only a current, affirmative reply can clear the bounded-expiry warning.
      pending.blocksPublication = true;
      if (this.hostReady && this.port.connected) this.set({ ...this.state, revocationRetryable: true });
      return;
    }
    this.pendingRemoval = null;
    this.set(pending.confirmed);
    if (pending.blocksPublication) await this.resume();
  }

  async retryRemoval() {
    if (!this.state.revocationRetryable || !this.hostReady || !this.port.connected) return;
    this.set({ ...this.state, revocationRetryable: false });
    await this.removeInvitation();
  }

  stop(message = '', phase: NearbyState['phase'] = 'off', preserveChoice = false) {
    if (!preserveChoice) {
      this.desiredSource = null;
      this.permissionBlocked = false;
      this.hostLocationFailed = false;
    }
    this.backgrounded = false;
    this.held = false;
    if (this.watchId && this.watchStarted && this.port.connected) this.port.emit('nearby:unwatch', { watchId: this.watchId });
    if (this.watchListening) this.port.off('nearby:updated', this.onUpdate);
    this.watchListening = false;
    this.watchStarted = false;
    this.watchId = null;
    this.watchSequence = 0;
    this.lastResults = [];
    const hadSource = this.source !== null || this.pendingRemoval !== null;
    const scope = this.pendingRemoval?.scope ?? (this.source?.kind === 'worldwide' ? 'worldwide' : 'nearby');
    ++this.revision;
    this.source = null;
    this.deviceSnapshotOnly = false;
    this.refreshDeferred = false;
    this.abort?.abort();
    this.abort = null;
    clearTimeout(this.refresh);
    clearTimeout(this.cooldownTimer);
    clearTimeout(this.expiry);
    clearTimeout(this.resultExpiry);
    this.leaseDeadline = 0;
    this.resultDeadlines.clear();
    this.observePermission(null);
    if (this.host && this.enabled && hadSource) {
      this.pendingRemoval = {
        scope,
        // A Link only edit supersedes the request, but cannot lift an existing wait for confirmation.
        blocksPublication: this.pendingRemoval?.blocksPublication,
        confirmed: {
          phase,
          message: preserveChoice ? message : message ? `${message} Your room is available by link only.` : `Your room is no longer visible ${scope}.`,
          results: []
        }
      };
      const pending = `${message ? `${message} ` : ''}${preserveChoice ? 'The previous invitation' : `Visible ${scope} is off on this device. The room`} may remain discoverable for up to 90 seconds.`;
      this.set({ phase, message: pending, results: [], revocationPending: true });
      void this.removeInvitation();
    } else this.set({ phase, message, results: [] });
  }

  /** Withdraw the current lease, retaining only the explicit visibility choice. */
  suspend(message = 'Visibility paused. Your choice is saved.', phase: NearbyState['phase'] = 'stale') {
    this.stop(message, phase, this.host);
  }
  async resume() {
    if (
      !this.host ||
      !this.hostReady ||
      !this.desiredSource ||
      this.pendingRemoval?.blocksPublication ||
      this.permissionBlocked ||
      this.hostLocationFailed ||
      !this.port.connected ||
      !this.env.visible()
    )
      return;
    if (this.abort && !this.abort.signal.aborted) return;
    if ((this.backgrounded || this.state.phase === 'disconnected') && this.source) {
      this.backgrounded = false;
      await this.update(this.revision);
      return;
    }
    if (['locating', 'checking', 'active'].includes(this.state.phase)) return;
    await this.start(this.desiredSource, this.radius, true);
  }

  private canContinueDevice() {
    // Product has no silent observer. It rechecks the Host gate before the next foreground fix.
    return !this.deviceSnapshotOnly && (this.permission ? this.permission.state === 'granted' : this.reauthorizeOnRefresh);
  }

  private requireContinuedConsent() {
    if (this.source?.kind !== 'device' || this.canContinueDevice()) return true;
    if (this.permission?.state === 'denied') this.failed('DENIED', copy.DENIED);
    else this.failed('CONFIRM_LOCATION', 'Your Nearby choice is saved. Confirm location to make your room visible again.');
    return false;
  }

  /** Only a settled publication may continue. A saved choice alone needs a fresh foreground publication. */
  resumeDiscovery(): RoomDiscoveryScope | undefined {
    if (
      !this.enabled ||
      !this.host ||
      !this.source ||
      this.source !== this.desiredSource ||
      this.pendingRemoval ||
      this.permissionBlocked ||
      this.hostLocationFailed
    )
      return;
    if (this.leaseDeadline <= performance.now()) return;
    if (this.source.kind === 'device' && !this.canContinueDevice()) return;
    return this.source.kind === 'worldwide' ? 'worldwide' : 'nearby';
  }

  /** Called only by the owning Room after a matching, authenticated resume. */
  async hostResumed(requested: RoomDiscoveryScope | undefined, retained: RoomDiscoveryScope | undefined, requestedAt: number) {
    if (!this.enabled || !this.host || this.hostReady || !this.port.connected) return;
    this.hostReady = true;
    if (this.pendingRemoval) {
      // A foreground event can race this retry. Do not start a replacement
      // scope until the previous invitation has been withdrawn.
      this.pendingRemoval.blocksPublication = true;
      await this.removeInvitation();
      return;
    }
    if (!this.requireContinuedConsent()) return;
    if (retained && (retained !== requested || retained !== this.resumeDiscovery())) {
      this.suspend();
      return;
    }
    this.leaseDeadline = retained ? requestedAt + NEARBY_TTL_MS : 0;
    if (this.env.visible()) {
      await this.resume();
    } else if (this.source) {
      // Re-arm the hold only after the server confirms the old lease survived.
      // Never ask for a fix or publish a missing invitation behind a hidden page.
      if (retained) {
        this.backgrounded = false;
        this.background();
      } else {
        this.backgrounded = true;
        this.set({ phase: 'stale', message: 'Visibility paused. Your choice is saved.', results: [] });
      }
    }
  }

  /** Transport loss is not opt-out. The server owns the short reconnect grace. */
  connectionLost() {
    if (!this.host) {
      this.suspend('Reconnect to update rooms.', 'disconnected');
      return;
    }
    this.hostReady = false;
    // A confirmed hold may have outlived its original publication. The server
    // applies its shorter disconnect grace and confirms whether anything survived.
    if (this.held) this.leaseDeadline = performance.now() + NEARBY_TTL_MS;
    this.held = false;
    ++this.revision;
    this.abort?.abort();
    clearTimeout(this.refresh);
    clearTimeout(this.expiry);
    if (this.state.revocationRetryable) this.set({ ...this.state, revocationRetryable: false });
    if (!this.desiredSource || this.permissionBlocked || this.hostLocationFailed || this.pendingRemoval) return;
    this.set({ phase: 'disconnected', message: 'Reconnecting visibility. Your choice is saved.', results: [] });
  }
  /** Freeze the last consented area, not the room. No background location read. */
  background() {
    if (!this.hostReady || (this.host && (!this.source || !this.requireContinuedConsent())) || this.backgrounded) return;
    if (!this.host || !this.source || this.leaseDeadline <= performance.now()) {
      this.suspend('Visibility paused. Your choice is saved.');
      return;
    }
    this.backgrounded = true;
    const rev = ++this.revision;
    this.abort?.abort();
    clearTimeout(this.refresh);
    clearTimeout(this.expiry);
    void this.request('nearby:hold', {})
      .then(reply => {
        if (!this.backgrounded || rev !== this.revision || !this.requireContinuedConsent()) return;
        if (reply.ok === true && this.source) {
          this.held = true;
          this.set({ phase: 'active', message: this.publicationMessage(this.source), results: [] });
        } else this.suspend('Visibility could not stay connected. Your choice is saved.');
      })
      .catch(() => {
        if (this.backgrounded && rev === this.revision) this.suspend('Reconnecting visibility. Your choice is saved.', 'disconnected');
      });
  }
  private onUpdate = (update: { watchId: string; reply: NearbySearchReply }) => {
    if (
      !this.source ||
      this.leaseDeadline <= performance.now() ||
      !this.env.visible() ||
      update?.watchId !== this.watchId ||
      !safeNearbyReply(update.reply, false) ||
      !update.reply.ok ||
      update.reply.schemaVersion < 5
    )
      return;
    this.acceptResults(update.reply, performance.now(), this.revision, this.leaseDeadline);
  };
  private acceptResults(reply: Extract<NearbySearchReply, { ok: true }>, requestedAt: number, rev: number, maxDeadline = Infinity) {
    if (reply.schemaVersion >= 5) {
      if (!reply.sequence || reply.sequence <= this.watchSequence) return false;
      this.watchSequence = reply.sequence;
    }
    this.resultDeadlines.clear();
    const receivedAt = performance.now();
    this.lastResults = reply.results.filter(item => {
      const deadline = Math.min(maxDeadline, requestedAt + Math.min(item.expiresInMs, reply.expiresInMs));
      if (deadline <= receivedAt) return false;
      this.resultDeadlines.set(item.discoveryId, deadline);
      return true;
    });
    const results = this.lastResults.filter(item => !this.hidden.has(item.roomId));
    this.set({ ...this.state, results, phase: results.length ? 'active' : 'empty' });
    this.expireResults(rev);
    return true;
  }
  private failed(code: string, message: string, acquiringLocation = false) {
    const phase = code === 'DENIED' ? 'denied' : 'stale';
    const snapshotOnly = this.deviceSnapshotOnly;
    const hostLocationFailed =
      ['HOST_LOCATION_UNAVAILABLE', 'HOST_TIMEOUT'].includes(code) ||
      (acquiringLocation && this.reauthorizeOnRefresh && ['UNAVAILABLE', 'TIMEOUT'].includes(code));
    if (hostLocationFailed) message = 'Your Polkadot app could not return a location. Continue in your browser for Nearby, or explore worldwide rooms here.';
    const transient = ['TIMEOUT', 'INACCURATE', 'UNAVAILABLE', 'DISCONNECTED', 'RATE_LIMITED'].includes(code);
    if (transient && !hostLocationFailed && this.source && this.env.visible() && this.port.connected && this.leaseDeadline > performance.now()) {
      // A failed renewal is not opt-out. Keep only the still-valid server
      // lease/cards, never renew using an old coordinate, and retry a fresh fix.
      // The existing expiry timers remain authoritative if recovery fails.
      this.set({ ...this.state, message: this.host ? 'Still visible. Retrying the connection…' : 'Updating rooms. Retrying the connection…' });
      clearTimeout(this.refresh);
      const rev = this.revision;
      const delay = code === 'RATE_LIMITED' ? 60_000 : this.host ? 5000 : Math.max(10_000, this.nextSearchAt - Date.now());
      this.refresh = setTimeout(() => void this.update(rev), delay);
      return;
    }
    this.permissionBlocked = code === 'DENIED' || code === 'CONFIRM_LOCATION';
    this.suspend(message, phase);
    this.hostLocationFailed = hostLocationFailed;
    if (hostLocationFailed) this.set(this.state);
    // A failed fix never renews the previous area. Retry only while foregrounded;
    // explicit denial requires a new user action, not repeated permission prompts.
    if (this.host && this.desiredSource && !this.permissionBlocked && !snapshotOnly && !hostLocationFailed)
      this.refresh = setTimeout(() => void this.resume(), code === 'RATE_LIMITED' ? 60_000 : NEARBY_REFRESH_MS);
  }
  pause() {
    this.stop();
    if (!this.host) this.showCooldown();
  }
  private observePermission(permission: PermissionStatus | null) {
    if (this.permission) this.permission.onchange = null;
    this.permission = permission;
    if (permission)
      permission.onchange = () => {
        if (this.permission === permission && permission.state !== 'granted') this.failed('DENIED', copy.DENIED);
      };
  }

  async start(source: Source, radius: number, automatic = false) {
    if (source.kind === 'device' && this.passive) return;
    if (this.state.phase === 'locating' || this.state.phase === 'checking') return;
    if (!this.host && Date.now() < this.nextSearchAt) {
      this.showCooldown();
      return;
    }
    if (!this.enabled || !NEARBY_RADII.includes(radius)) return;
    if (this.pendingRemoval?.blocksPublication) {
      // Editing a replacement during the retry changes only the saved choice.
      // The current withdrawal still owns when a foreground fix may start.
      this.desiredSource = source;
      this.radius = radius;
      this.permissionBlocked = false;
      this.hostLocationFailed = false;
      if (this.state.revocationRetryable) void this.retryRemoval();
      else this.set(this.state);
      return;
    }
    this.stop();
    if (this.host) this.desiredSource = source;
    this.radius = radius;
    if ((!this.hostReady || !this.port.connected || !this.env.visible()) && this.pendingRemoval) return;
    if (!this.env.visible()) {
      this.set({ phase: 'stale', message: 'Visibility paused while you were away. Your choice is saved.', results: [] });
      return;
    }
    if (!this.hostReady || !this.port.connected) {
      this.set({ phase: 'disconnected', message: 'Reconnect, then try Nearby again.', results: [] });
      return;
    }
    this.source = source;
    if (!this.host) {
      this.watchId = crypto.randomUUID();
      this.port.on('nearby:updated', this.onUpdate);
      this.watchListening = true;
    }
    // Capture the policy before an asynchronous Host handshake. Losing a Host
    // marker/port must never turn a snapshot into continuous browser tracking.
    this.reauthorizeOnRefresh = source.kind === 'device' && this.env.reauthorizeOnRefresh?.() === true;
    this.deviceSnapshotOnly = source.kind === 'device' && this.env.continuousDevice?.() === false;
    const rev = ++this.revision;
    if (source.kind === 'device') {
      if (!this.env.supported()) {
        this.failed('UNAVAILABLE', copy.UNAVAILABLE, true);
        return;
      }
      this.abort = new AbortController();
      this.set({ phase: 'locating', message: 'Allow location to find your approximate area…', results: [] });
      try {
        if (this.env.authorize) await this.env.authorize(this.abort.signal);
        if (rev !== this.revision) return;
        if (!this.env.visible() || !this.port.connected) {
          this.suspend('Visibility paused. Your choice is saved.');
          return;
        }
        const permission = await this.env.permission(this.abort.signal);
        if (rev !== this.revision) return;
        if (permission && !['granted', 'prompt', 'denied'].includes(permission.state)) throw new Error('UNAVAILABLE');
        this.observePermission(permission);
        if (permission?.state === 'denied') {
          this.failed('DENIED', copy.DENIED);
          return;
        }
        if (automatic && !this.reauthorizeOnRefresh && permission?.state !== 'granted') {
          this.failed('CONFIRM_LOCATION', 'Your Nearby choice is saved. Confirm location to make your room visible again.');
          return;
        }
      } catch (error) {
        const code = error instanceof Error ? error.message : '';
        if (rev === this.revision) this.failed(code, copy[code] ?? copy.UNAVAILABLE, true);
        return;
      }
    }
    await this.update(rev, true);
  }

  private pauseIfHidden() {
    if (this.env.visible()) return false;
    if (this.host) this.background();
    else this.suspend('Visibility paused while you were away. Your choice is saved.');
    return true;
  }

  private publicationMessage(source: Source) {
    if (source.kind === 'worldwide') return 'Visible worldwide. Anyone can discover this room.';
    return source.kind === 'manual' ? `Visible around your chosen city centre · about ${this.radius} km` : `Visible nearby · about ${this.radius} km`;
  }

  private async update(rev: number, explicit = false) {
    const source = this.source;
    if (!source || rev !== this.revision || !this.hostReady) return;
    if (source.kind === 'device' && this.passive) {
      this.refreshDeferred = true;
      return;
    }
    if (this.pauseIfHidden()) return;
    let acquiringLocation = source.kind === 'device';
    const controller = new AbortController();
    this.abort = controller;
    const { signal } = controller;
    try {
      if (source.kind === 'device' && !explicit) {
        if (this.reauthorizeOnRefresh) {
          if (!this.env.authorize) throw new Error('UNAVAILABLE');
          await this.env.authorize(signal);
        }
        if (signal.aborted || rev !== this.revision || this.pauseIfHidden()) return;
        const permission = await this.env.permission(signal);
        if (signal.aborted || rev !== this.revision) return;
        if (permission?.state === 'denied' || (!this.reauthorizeOnRefresh && permission?.state !== 'granted')) throw new Error('DENIED');
        this.observePermission(permission);
        if (this.pauseIfHidden()) return;
      }
      if (explicit)
        this.set({
          phase: source.kind === 'device' ? 'locating' : 'checking',
          message: source.kind === 'device' ? 'Finding your approximate area…' : 'Checking nearby rooms…',
          results: []
        });
      const coarseFix = () => {
        if (rev === this.revision && this.state.phase === 'locating') this.set({ ...this.state, message: 'Waiting for a more precise location…' });
      };
      // The first explicit fix can open a prompt. A previous grant reverting
      // to prompt is a withdrawal, even before the browser delivers onchange.
      const hadGrant = this.permission?.state === 'granted';
      const grantLost = () => this.permission?.state === 'denied' || (hadGrant && this.permission?.state !== 'granted');
      const cell = source.kind === 'device' ? await this.env.locate(signal, coarseFix) : source.kind === 'manual' ? source.cell : null;
      if (signal.aborted || rev !== this.revision) return;
      if (grantLost()) throw new Error('DENIED');
      if (this.pauseIfHidden()) return;
      acquiringLocation = false;
      const area =
        source.kind === 'worldwide'
          ? { schemaVersion: 2 as const, worldwide: true as const }
          : { schemaVersion: 2 as const, cell: cell!, radiusKm: this.radius };
      // Only an explicit start shows progress. Background refreshes keep the
      // current phase so controls do not flicker or swallow a gesture.
      if (explicit)
        this.set({
          ...this.state,
          phase: 'checking',
          message: source.kind === 'device' ? `Location found · scanning within about ${this.radius} km…` : 'Checking live rooms…'
        });
      if (!this.host) this.nextSearchAt = Date.now() + 10_000;
      const requestedAt = performance.now();
      const query = () => {
        if (this.searchVersion >= 5) this.watchStarted = true;
        const version = this.searchVersion;
        return this.request('nearby:search', version === 5 ? { ...area, schemaVersion: version, watchId: this.watchId! } : { ...area, schemaVersion: version });
      };
      let reply = this.host ? await this.request('nearby:publish', area) : await query();
      // Negotiate once per session for older signaling releases. Never downgrade on denial or
      // transport failures, and retain the strict reply validator.
      while (!this.host && !reply.ok && reply.code === 'INVALID_AREA' && this.searchVersion > 2 && rev === this.revision && !signal.aborted) {
        this.searchVersion = this.searchVersion === 5 ? 4 : this.searchVersion === 4 ? 3 : 2;
        reply = await query();
      }
      if (signal.aborted || rev !== this.revision) return;
      if (grantLost()) throw new Error('DENIED');
      if (!safeNearbyReply(reply, this.host)) throw new Error('UNAVAILABLE');
      if (!reply.ok) {
        if (reply.code === 'RATE_LIMITED' && !this.host) this.nextSearchAt = Date.now() + 60_000;
        throw new Error(reply.code);
      }
      if (this.host) {
        this.pendingRemoval = null;
        this.held = false;
      }
      if ('results' in reply) this.acceptResults(reply, requestedAt, rev);
      const results = this.state.results;
      this.set({
        phase: this.host || results.length ? 'active' : 'empty',
        results,
        message: this.host
          ? this.publicationMessage(source)
          : source.kind === 'worldwide'
            ? results.length
              ? 'Live rooms shared with the world'
              : 'No worldwide rooms right now.'
            : results.length
              ? source.kind === 'manual'
                ? 'Live rooms around your chosen city centre'
                : `Scan complete · ${results.length} room${results.length === 1 ? '' : 's'} near your current location`
              : this.emptyMessage()
      });
      if (!this.host) this.showCooldown();
      clearTimeout(this.expiry);
      // Relative, conservative leases tolerate clock skew between devices and
      // server. Subtract the whole round-trip so transit cannot extend a lease.
      // The response owns the snapshot lease; each room owns only its card.
      // A short-lived room must not force a new Host permission/location cycle.
      const remaining = (reply.expiresInMs ?? 0) - (performance.now() - requestedAt);
      this.leaseDeadline = performance.now() + Math.max(0, remaining);
      const snapshotOnly = this.deviceSnapshotOnly;
      this.expiry = setTimeout(
        () => {
          if (rev !== this.revision) return;
          if (snapshotOnly) this.suspend('This location snapshot has expired. Try location again to update rooms around you.', 'stale');
          else this.set({ phase: 'stale', message: 'Updating nearby availability…', results: [] });
        },
        Math.max(0, remaining)
      );
      this.expireResults(rev);
      clearTimeout(this.refresh);
      if (!snapshotOnly) this.refresh = setTimeout(() => void this.update(rev), this.host || source.kind === 'worldwide' ? NEARBY_REFRESH_MS : 15_000);
    } catch (error) {
      if (signal.aborted || rev !== this.revision) return;
      const code = error instanceof Error ? error.message : '';
      this.failed(code, copy[code] ?? 'Visibility is temporarily unavailable. Your choice is saved; we will retry when connected.', acquiringLocation);
      if (!this.host) this.showCooldown();
    } finally {
      if (this.abort === controller) this.abort = null;
    }
  }
  private showCooldown() {
    clearTimeout(this.cooldownTimer);
    const retryInSeconds = Math.max(0, Math.ceil((this.nextSearchAt - Date.now()) / 1000));
    this.set({ ...this.state, retryInSeconds });
    if (retryInSeconds) this.cooldownTimer = setTimeout(() => this.showCooldown(), 1000);
  }
  private emptyMessage() {
    if (this.source?.kind === 'worldwide') return 'No worldwide rooms right now.';
    return this.source?.kind === 'manual'
      ? 'No open rooms around this city centre yet. Widen the search, or share a room link.'
      : `Scan complete · no open rooms within about ${this.radius} km yet. Widen the search, or open a room here.`;
  }
  private expireResults(rev: number) {
    if (rev !== this.revision || !this.source) return;
    clearTimeout(this.resultExpiry);
    const now = performance.now();
    for (const [id, deadline] of this.resultDeadlines) {
      if (deadline <= now) this.resultDeadlines.delete(id);
    }
    const results = this.state.results.filter(item => (this.resultDeadlines.get(item.discoveryId) ?? 0) > now);
    if (results.length !== this.state.results.length) {
      this.set({ ...this.state, results, phase: results.length ? 'active' : 'empty', message: results.length ? this.state.message : this.emptyMessage() });
    }
    if (results.length) {
      const next = Math.min(...results.map(item => this.resultDeadlines.get(item.discoveryId)!));
      this.resultExpiry = setTimeout(() => this.expireResults(rev), Math.max(0, next - now));
    }
  }
  hide(roomId: string, title = 'Listening room') {
    if (this.hidden.size < 200) this.hidden.set(roomId, title);
    const results = this.state.results.filter(item => item.roomId !== roomId);
    this.set({ ...this.state, results });
  }
  restore(roomId: string) {
    this.hidden.delete(roomId);
    const results = this.lastResults.filter(item => !this.hidden.has(item.roomId) && (this.resultDeadlines.get(item.discoveryId) ?? 0) > performance.now());
    this.set({ ...this.state, results, phase: this.source ? (results.length ? 'active' : 'empty') : this.state.phase });
    this.expireResults(this.revision);
  }
  async report(item: NearbyResult, reason: 'unwanted' | 'misleading' | 'offensive') {
    this.hide(item.roomId, item.roomName || item.title);
    const rev = this.revision;
    try {
      const reply = await this.request('nearby:report', { discoveryId: item.discoveryId, reason });
      if (rev === this.revision)
        this.set({
          ...this.state,
          message: reply.ok
            ? 'Room hidden for this session. A safety signal was counted; this does not open a moderation case.'
            : 'Room hidden. The safety signal could not be sent.'
        });
    } catch {
      if (rev === this.revision) this.set({ ...this.state, message: 'Room hidden. The safety signal could not be sent.' });
    }
  }
}
