import { Box, ChevronRight, Power, Wallet, X } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { Dialog } from './Dialog';
import type { WalletState } from '../hooks/useWallet';
import { WalletAccount } from './WalletAccount';
import type { SupportSummary } from '../features/wallet/supportSummary';
import { useWalletContext } from '../app/providers/WalletProvider';
import { useUiFeedback } from '../app/providers/UiFeedbackProvider';
import type { WalletModalReason } from '../app/providers/UiFeedbackProvider';
import { ensureDotifySession, ensureDotifySessionForSigner, isKeyServiceConfigured } from '../services/keyService';
import { LEGACY_PASSKEY_LOCAL_DATA_MESSAGE } from '../features/wallet/passkeyPolicy';

export function walletModalCopy(reason: WalletModalReason) {
  if (reason === 'support') {
    return {
      eyebrow: 'Your paying account',
      title: 'Choose how to confirm',
      description: 'Connect the account you want to use. You will review the amount and who receives it before anything is sent.'
    };
  }
  if (reason === 'artist') {
    return {
      eyebrow: 'Artist tools',
      title: 'Connect to continue',
      description: 'Use the account that manages your artist studio and approves releases.'
    };
  }
  return {
    eyebrow: '',
    title: 'Connect',
    description: 'Connect to unlock music, support an artist or publish. You can always join a room as a guest.'
  };
}

/**
 * When the listener connects for a stated purpose that needs a Dotify session
 * (protected listening, support, publishing), the one sign-in signature follows
 * the connection instead of interrupting the first play. A plain connection
 * waits until something actually needs it.
 */
export function signsInAfterConnect(reason: WalletModalReason): boolean {
  return reason === 'support' || reason === 'artist';
}

export const WALLET_SIGN_IN_HINT = 'Sign once to stay signed in for about a day. Signing pays nothing.';

export function WalletStatusPill({ state, onClick, onDisconnect }: { state: WalletState; onClick: () => void; onDisconnect: () => void }) {
  if (state.status === 'connected') {
    return (
      <div className='status-pill wallet-pill' data-tone='green'>
        <button className='wallet-pill-open' type='button' aria-haspopup='dialog' title='Manage wallet' onClick={onClick}>
          <Wallet size={18} aria-hidden='true' />
          <span>{state.wallet.label}</span>
        </button>
        <button className='wallet-pill-disconnect' type='button' onClick={onDisconnect} aria-label='Disconnect wallet' title='Disconnect'>
          <Power size={18} aria-hidden='true' />
        </button>
      </div>
    );
  }
  return (
    <button type='button' className='status-pill wallet-pill' data-tone='muted' onClick={onClick}>
      <span>{state.status === 'connecting' ? 'Connecting…' : 'Connect'}</span>
    </button>
  );
}

function BrowserWallet({ onClick, busy }: { onClick: () => void; busy?: boolean }) {
  return (
    <button className='wallet-option' type='button' onClick={onClick} disabled={busy}>
      <span className='wallet-option-icon'>
        <Wallet size={19} />
      </span>
      <span className='wallet-option-copy'>
        <strong>Use browser wallet</strong>
        <small>Choose an installed wallet.</small>
      </span>
      <ChevronRight size={17} />
    </button>
  );
}

export function WalletModal({ collection, onOpenAccountDetails }: { collection: SupportSummary; onOpenAccountDetails: () => void }) {
  const {
    walletState: state,
    hasLegacyPasskeyData,
    expectedChainId,
    isSwitchingNetwork,
    connectExtension,
    connectProductHost,
    productHostMode,
    productHostStatus,
    switchNetwork,
    getActiveWalletClient,
    forgetLegacyPasskeyData,
    disconnect: onDisconnect
  } = useWalletContext();
  const { showWalletModal, setShowWalletModal, walletModalReason, pushNotice } = useUiFeedback();
  // Set when a connect option is pressed for a purpose that needs a session.
  const signInAfterConnectRef = useRef(false);
  const connectedWallet = state.status === 'connected' ? state.wallet : null;

  useEffect(() => {
    if (!connectedWallet || !signInAfterConnectRef.current) return;
    const chainId = expectedChainId ?? connectedWallet.chainId;
    if (!isKeyServiceConfigured() || !chainId) return;
    signInAfterConnectRef.current = false;
    void (async () => {
      try {
        const signer = connectedWallet.keyRequestSigner;
        if (signer) await ensureDotifySessionForSigner(signer, chainId);
        else await ensureDotifySession(await getActiveWalletClient(), chainId);
      } catch {
        // Declined or unreachable: the account stays connected and the
        // signature is simply asked again when something needs it.
        pushNotice({
          tone: 'info',
          title: 'You are connected',
          message: 'Dotify will ask for the signature again when you play protected music or publish.'
        });
      }
    })();
  }, [connectedWallet, expectedChainId, getActiveWalletClient, pushNotice]);

  if (!showWalletModal) return null;

  const onClose = () => {
    if (state.status !== 'connecting') signInAfterConnectRef.current = false;
    setShowWalletModal(false);
  };
  const onExtension = () => {
    signInAfterConnectRef.current = signsInAfterConnect(walletModalReason);
    void connectExtension();
  };
  const onProductHost = () => {
    signInAfterConnectRef.current = signsInAfterConnect(walletModalReason);
    void connectProductHost();
  };
  const connectCopy = walletModalCopy(walletModalReason);
  const busy = state.status === 'connecting';

  return (
    <Dialog className='wallet-modal' labelledBy='wallet-modal-title' describedBy='wallet-modal-desc' onClose={onClose}>
      <div className='modal-header'>
        <div>
          {!connectedWallet && connectCopy.eyebrow && <p className='modal-eyebrow'>{connectCopy.eyebrow}</p>}
          <h2 id='wallet-modal-title'>{connectedWallet ? 'Your wallet' : connectCopy.title}</h2>
        </div>
        <button className='modal-close' type='button' onClick={onClose} aria-label='Close'>
          <X size={18} />
        </button>
      </div>
      {connectedWallet ? (
        <>
          <WalletAccount
            key={connectedWallet.substrateAddress ?? connectedWallet.evmAddress}
            wallet={connectedWallet}
            expectedChainId={expectedChainId}
            switching={isSwitchingNetwork}
            onSwitch={() => void switchNetwork()}
            collection={collection}
            onOpenCollection={onOpenAccountDetails}
          />
          {connectedWallet.method === 'product-host' && (
            <div className='wallet-options'>
              <p>Some payments and publishing actions may need a browser wallet.</p>
              <BrowserWallet onClick={onExtension} />
            </div>
          )}
          <button
            className='text-action wallet-disconnect'
            type='button'
            onClick={() => {
              onDisconnect();
              onClose();
            }}
          >
            <Power size={16} /> Disconnect
          </button>
        </>
      ) : (
        <>
          <p id='wallet-modal-desc'>{connectCopy.description}</p>
          {signsInAfterConnect(walletModalReason) && isKeyServiceConfigured() && <p className='wallet-sign-in-hint'>{WALLET_SIGN_IN_HINT}</p>}
          {state.status === 'error' && (
            <p className='error-box' role='alert'>
              {state.message}
            </p>
          )}
          {busy && (
            <p className='info-box' role='status'>
              {state.via === 'product-host' ? 'Check the Polkadot app to continue.' : 'Check your wallet to approve the connection.'}
            </p>
          )}
          <div className='wallet-options'>
            {productHostMode !== 'off' && (
              <button className='wallet-option' type='button' onClick={onProductHost} disabled={busy || productHostStatus !== 'available'}>
                <span className='wallet-option-icon'>
                  <Box size={19} />
                </span>
                <span className='wallet-option-copy'>
                  <strong>Use Polkadot app</strong>
                  <small>
                    {productHostStatus === 'checking'
                      ? 'Checking availability…'
                      : productHostStatus === 'available'
                        ? 'Use your account and shared name.'
                        : 'Open Dotify inside the Polkadot app.'}
                  </small>
                </span>
                <ChevronRight size={17} />
              </button>
            )}
            <BrowserWallet onClick={onExtension} busy={busy} />
          </div>
          <details className='wallet-technical-details'>
            <summary>Which wallet can I use?</summary>
            <p>Use an EVM-compatible browser wallet for publishing and support. Inside the Polkadot app, available actions depend on your app version.</p>
          </details>
        </>
      )}
      {hasLegacyPasskeyData && (
        <div>
          <p className='info-box'>{LEGACY_PASSKEY_LOCAL_DATA_MESSAGE}</p>
          <button
            className='wallet-forget'
            type='button'
            onClick={() => {
              forgetLegacyPasskeyData();
              onClose();
            }}
          >
            Forget local passkey data
          </button>
        </div>
      )}
    </Dialog>
  );
}
