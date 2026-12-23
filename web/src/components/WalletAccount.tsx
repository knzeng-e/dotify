import { ArrowUpRight, Check, ChevronRight, Copy, Library, RefreshCw, ShieldCheck } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { ConnectedWallet } from '../hooks/useWallet';
import type { SupportSummary } from '../features/wallet/supportSummary';
import { getBlockscoutAddressUrl } from '../shared/utils/explorer';
import { shortenAddress } from '../shared/utils/format';

interface WalletAccountProps {
  wallet: ConnectedWallet;
  expectedChainId: number | null;
  switching: boolean;
  onSwitch: () => void;
  collection: SupportSummary;
  onOpenCollection: () => void;
}

/** Account changes remount this section, including address disclosure and clipboard feedback. */
export function WalletAccount({ wallet, expectedChainId, switching, onSwitch, collection, onOpenCollection }: WalletAccountProps) {
  const [copied, setCopied] = useState<'copied' | 'failed' | null>(null);
  const details = useRef<HTMLDetailsElement>(null);
  const product = wallet.method === 'product-host';
  const address = wallet.substrateAddress ?? wallet.evmAddress;
  const mismatch = expectedChainId !== null && wallet.chainId !== undefined && wallet.chainId !== expectedChainId;
  const { paidTracks, supportedArtists } = collection;
  useEffect(() => {
    if (copied !== 'copied') return;
    const timeout = window.setTimeout(() => setCopied(null), 3500);
    return () => window.clearTimeout(timeout);
  }, [copied]);
  async function copyAddress() {
    try {
      await navigator.clipboard.writeText(address);
      setCopied('copied');
    } catch {
      if (details.current) details.current.open = true;
      setCopied('failed');
    }
  }
  return (
    <>
      <div className='wallet-identity'>
        <span className='wallet-record' aria-hidden='true' />
        <div>
          <strong dir='auto'>{wallet.label}</strong>
          <span>Connected · {product ? 'Polkadot app' : 'Browser wallet'}</span>
        </div>
        <button
          className='icon-action'
          type='button'
          onClick={() => void copyAddress()}
          aria-label={wallet.substrateAddress ? 'Copy Polkadot address' : 'Copy wallet address'}
          title='Copy address'
        >
          {copied === 'copied' ? <Check size={18} /> : <Copy size={18} />}
        </button>
      </div>
      {mismatch && (
        <div className='wallet-network' role='alert'>
          <p>Choose Dotify’s network in your {product ? 'Polkadot app' : 'wallet'} to continue.</p>
          <small>
            Current network · {wallet.chainId} &nbsp; Required · {expectedChainId}
          </small>
          {!product && (
            <button className='secondary-action' type='button' onClick={onSwitch} disabled={switching}>
              <RefreshCw size={15} className={switching ? 'spin' : undefined} />
              {switching ? 'Switching…' : 'Switch network'}
            </button>
          )}
        </div>
      )}
      <div className='wallet-account-details'>
        {copied && <p role='status'>{copied === 'copied' ? `Copied ${shortenAddress(address)}` : 'Select and copy the address below.'}</p>}
        <details ref={details} className='wallet-technical-details'>
          <summary>Address and network</summary>
          <dl>
            {wallet.substrateAddress && (
              <div>
                <dt>Polkadot address</dt>
                <dd>
                  <code>{wallet.substrateAddress}</code>
                </dd>
              </div>
            )}
            <div>
              <dt>{product ? 'Dotify address' : 'Wallet address'}</dt>
              <dd>
                <code>{wallet.evmAddress}</code>
              </dd>
            </div>
            {wallet.chainId !== undefined && (
              <div>
                <dt>Network ID</dt>
                <dd>{wallet.chainId}</dd>
              </div>
            )}
          </dl>
          {!product && (
            <a className='verify-link' href={getBlockscoutAddressUrl(wallet.evmAddress)} target='_blank' rel='noreferrer'>
              View on explorer <ArrowUpRight size={15} aria-hidden='true' />
            </a>
          )}
        </details>
      </div>
      <button type='button' className='wallet-collection' onClick={onOpenCollection}>
        <Library size={20} aria-hidden='true' />
        <span>
          <strong>Your collection</strong>
          <small>
            {paidTracks.length
              ? `${paidTracks.length} paid track${paidTracks.length === 1 ? '' : 's'} · ${supportedArtists.length} artist${supportedArtists.length === 1 ? '' : 's'}`
              : 'Find the music you pay for here.'}
          </small>
        </span>
        <ChevronRight size={18} aria-hidden='true' />
      </button>
      <p className='wallet-trust' id='wallet-modal-desc'>
        <ShieldCheck size={17} aria-hidden='true' />
        {product ? 'You approve requests in the Polkadot app.' : 'You approve requests in your wallet.'}
      </p>
    </>
  );
}
