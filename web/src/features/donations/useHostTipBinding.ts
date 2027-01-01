import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ConnectedWallet } from '../../hooks/useWallet';
import type { RoomRealtimePort } from '../rooms/roomRealtimePort';
import { clearStoredSession, ensureDotifySession, ensureDotifySessionForSigner } from '../../services/keyService';
import type { WalletClient } from 'viem';

export function useHostTipBinding(input: {
  mode: string;
  roomId: string | null;
  socketStatus: string;
  socket: RoomRealtimePort | null;
  wallet: ConnectedWallet | null;
  chainId: number | null;
  getWallet: () => Promise<WalletClient>;
}) {
  const { mode, roomId, socketStatus, socket, wallet, chainId } = input;
  const latest = useRef(input);
  useLayoutEffect(() => {
    latest.current = input;
  });
  const [retry, setRetry] = useState(0);
  const [state, setState] = useState<{ scope: string; status: 'connecting' | 'ready' | 'unavailable' | 'release-unconfirmed'; message: string }>({
    scope: '',
    status: 'unavailable',
    message: ''
  });
  const account = wallet?.evmAddress;
  const signer = wallet?.keyRequestSigner;
  const scope = `${roomId}:${socket?.id}:${account}:${chainId}`;
  useEffect(() => {
    if (mode !== 'host' || !roomId || socketStatus !== 'online' || !socket?.connected) return;
    let cancelled = false;
    const connection = socket.id;
    function stillHosting() {
      const current = latest.current;
      return (
        !cancelled &&
        current.mode === 'host' &&
        current.roomId === roomId &&
        current.socketStatus === 'online' &&
        current.socket !== null &&
        current.socket === socket &&
        current.socket.connected &&
        current.socket.id === connection &&
        Boolean(connection) &&
        current.wallet?.evmAddress === account &&
        current.wallet?.keyRequestSigner === signer &&
        current.chainId === chainId
      );
    }
    const bind = (token: string) =>
      new Promise<{ ok: boolean; error?: string; code?: string }>((resolve, reject) =>
        socket.request('room:tip-bind', { token }, { timeoutMs: 15000, connectedOnly: true }, (error, reply) =>
          error ? reject(error) : reply ? resolve(reply) : reject(new Error('Account verification did not respond. Try again.'))
        )
      );
    setState({ scope, status: 'connecting', message: account ? 'Connecting your account for room tips…' : 'Reconnecting to the room…' });
    void (async () => {
      // Retire the earlier binding before requesting a session for a new
      // identity. Removal also works while signed out or out of request budget.
      try {
        if (!stillHosting()) return;
        const removed = await bind('');
        if (!removed.ok) throw new Error();
      } catch {
        if (stillHosting()) setState({ scope, status: 'release-unconfirmed', message: 'Host tip removal unconfirmed. Retry before accepting more tips.' });
        return;
      }
      if (!stillHosting()) return;
      if (!account || !chainId) {
        setState({ scope, status: 'unavailable', message: 'Connect your account to receive an eligible host share.' });
        return;
      }
      try {
        // A cached token can outlive an API restart or session revocation.
        // Renew once only on an explicit 401 classification, never on a
        // network outage, wrong chain, or arbitrary server error.
        for (let attempt = 0; attempt < 2; attempt++) {
          const activeWallet = signer ? null : await latest.current.getWallet();
          if (!stillHosting()) return;
          const token = signer ? await ensureDotifySessionForSigner(signer, chainId) : await ensureDotifySession(activeWallet!, chainId);
          if (!stillHosting()) return;
          if (!token) throw new Error('Sign in to Dotify to receive your host share.');
          const reply = await bind(token);
          if (!stillHosting()) return;
          if (reply.ok) break;
          if (attempt === 0 && reply.code === 'SESSION_INVALID') {
            clearStoredSession(account, token);
            continue;
          }
          throw new Error(reply.error || 'Your host account could not be verified.');
        }
        if (stillHosting()) setState({ scope, status: 'ready', message: 'You receive the host share when the artist enables it.' });
      } catch (error) {
        if (stillHosting()) setState({ scope, status: 'unavailable', message: error instanceof Error ? error.message : 'Room tips could not connect.' });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [mode, roomId, socketStatus, socket, account, signer, chainId, scope, retry]);
  return {
    status: socketStatus === 'online' && socket?.connected && state.scope === scope ? state.status : 'unavailable',
    message: socketStatus !== 'online' ? 'Reconnecting to the room…' : state.scope === scope ? state.message : '',
    retry: () => setRetry(value => value + 1)
  };
}
