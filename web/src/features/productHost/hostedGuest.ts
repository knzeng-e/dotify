import { listenerPeerState } from '../rooms/roomState';

/** A page-local comparison handle for one uninterrupted guest visit. */
export type HostedGuest = { peerId: string; connection: { readonly active: boolean } };

/** Observe the current media peer without retaining the roster or controlling playback. */
export class HostedGuestObserver {
  private id = '';
  private peer: RTCPeerConnection | null = null;
  private handoff: HostedGuest['connection'] | null = null;
  private readonly report: (guest: HostedGuest | null) => void;

  constructor(report: (guest: HostedGuest | null) => void) {
    this.report = report;
  }

  /** Joining and retrying both invalidate the previous observation immediately. */
  pairing(id: string, count: number) {
    this.select(count === 1 ? id : '', null);
  }

  roster(listeners: readonly { id: string }[], count: number, peers: ReadonlyMap<string, RTCPeerConnection>) {
    const id = count === 1 && listeners.length === 1 ? listeners[0].id : '';
    this.select(id, (id && peers.get(id)) || null);
  }

  listen(id: string, peer: RTCPeerConnection) {
    if (this.id && this.id === id) this.select(id, peer);
  }

  reset() {
    this.select('', null);
  }

  private select(id: string, peer: RTCPeerConnection | null) {
    if (this.id === id && this.peer === peer) return;
    this.peer?.removeEventListener('connectionstatechange', this.observe);
    this.peer?.removeEventListener('iceconnectionstatechange', this.observe);
    this.revoke();
    this.id = id;
    this.peer = peer;
    if (!peer) return;
    peer.addEventListener('connectionstatechange', this.observe);
    peer.addEventListener('iceconnectionstatechange', this.observe);
    this.observe();
  }

  private revoke() {
    if (!this.handoff) return;
    this.handoff = null;
    this.report(null);
  }

  private readonly observe = () => {
    const peer = this.peer;
    if (!peer || listenerPeerState(peer) !== 'connected') return this.revoke();
    if (this.handoff) return;
    // A previous button handler can still run before React commits the
    // updated roster. Its handle must already be unusable at that point.
    const current = () => this.handoff === connection && listenerPeerState(peer) === 'connected';
    const connection: HostedGuest['connection'] = {
      get active(): boolean {
        return current();
      }
    };
    this.handoff = connection;
    this.report({ peerId: this.id, connection });
  };
}
