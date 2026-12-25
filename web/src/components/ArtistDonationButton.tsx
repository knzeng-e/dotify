import { useCatalogCopy, localizedCatalogDiagnostic } from '../i18n/catalog';
import { pilotEnabled } from '../features/artist-month/pilot';
import { CircleCheckBig, ExternalLink, LoaderCircle, X } from 'lucide-react';
import { paymentIcons } from '../features/donations/paymentIcons';
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { formatEther, parseEther, parseAbi, toHex, zeroHash, type Address, type Hash } from 'viem';
import { musicRegistryAbi } from '../generated/contracts/musicRegistry';
import { contributionE2e } from '../e2e/contributionMock';
import { ContributionVisibility } from './ContributionVisibility';
import { Dialog } from './Dialog';
import { useWalletContext, useSessionContext, useUiFeedback } from '../app/providers';
import type { CatalogTrack } from '../shared/types';
import {
  contributionId,
  confirmSubmittedContribution,
  contributionReader,
  decodeContributions,
  newContributionContext
} from '../features/donations/contributions';
import {
  readSavedContribution,
  recoverSavedContribution,
  saveNativeContributionBlock,
  runContribution,
  type ContributionIntent,
  type ContributionOutcome,
  type ContributionScope
} from '../features/donations/contributionFlow';
import { contributionReconciliationDelay, waitForContributionReconciliation } from '../features/donations/contributionReconciliation';
import { useContributionWriter } from '../features/donations/useContributionWriter';
import { nativeCurrencyForChain } from '../shared/config/contracts';
import { getTransactionProofUrl } from '../shared/utils/explorer';
import type { NativeContributionBlock } from '../features/runtime/runtimePorts';
import { SupportNotSubmittedError } from '../features/payments/supportPayment';

type ContributionButtonProps = { renderTrigger?: (trigger: ReactNode) => ReactNode; track: CatalogTrack; kind?: 'gift' | 'tip' };
export function ArtistDonationButton(props: ContributionButtonProps) {
  const wallet = useWalletContext();
  const session = useSessionContext();
  const scope = `${wallet.ethRpcUrl}:${props.track.id}:${props.kind}:${session.roomId}`;
  if (pilotEnabled) return props.renderTrigger?.(null) ?? null;
  return <ContributionDraft key={scope} {...props} />;
}

// A wallet connection preserves only the non-financial draft. Quotes, receipts
// and monitors still belong to one paying account and are reset on a switch.
function ContributionDraft(props: ContributionButtonProps) {
  const wallet = useWalletContext();
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState('');
  const [resumeReview, setResumeReview] = useState(false);
  return (
    <ContributionButton
      key={`${wallet.expectedChainId ?? wallet.connectedWallet?.chainId}:${wallet.listenerEvmAddress ?? 'guest'}`}
      {...props}
      draft={{ open, setOpen, amount, setAmount, resumeReview, setResumeReview }}
    />
  );
}

function ContributionRecipient({ label, amount, recipient }: { label: string; amount: string; recipient: Address }) {
  return (
    <li>
      <span>{label}</span>
      <strong>{amount}</strong>
      <code dir='ltr'>{recipient}</code>
    </li>
  );
}

type Draft = {
  open: boolean;
  setOpen: (value: boolean) => void;
  amount: string;
  setAmount: (value: string) => void;
  resumeReview: boolean;
  setResumeReview: (value: boolean) => void;
};
function ContributionButton({ track, kind = 'gift', renderTrigger, draft }: ContributionButtonProps & { draft: Draft }) {
  const t = useCatalogCopy();
  const displayAmount = (wei: bigint) => t.decimal(formatEther(wei));
  const wallet = useWalletContext();
  const session = useSessionContext();
  const { openWalletModal, showWalletModal, pushNotice } = useUiFeedback();
  const writer = useContributionWriter();
  const { open, setOpen, amount, setAmount, resumeReview, setResumeReview } = draft;
  const [shareInChat, setShareInChat] = useState(false);
  const announcement = useRef<{ id: Hash; key: Hash }>();
  const [slow, setSlow] = useState(false);
  const [intent, setIntent] = useState<ContributionIntent>();
  const [outcome, setOutcome] = useState<ContributionOutcome>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState(false);
  const [checkingFinality, setCheckingFinality] = useState(false);
  const [pendingHash, setPendingHash] = useState<Hash>();
  const [pendingDiagnostic, setPendingDiagnostic] = useState<ContributionOutcome>();
  const [needsNativeBlock, setNeedsNativeBlock] = useState(false);
  const [receiptBlock, setReceiptBlock] = useState('');
  const monitorTask = useRef<Promise<void>>();
  const [purpose, setPurpose] = useState('');
  const [available, setAvailable] = useState<bigint>();
  const account = useRef(wallet.listenerEvmAddress);
  const monitoring = useRef(false);
  const monitorAbort = useRef<AbortController>();
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      monitorAbort.current?.abort();
    };
  }, []);
  useLayoutEffect(() => {
    account.current = wallet.listenerEvmAddress;
    return () => {
      account.current = null;
    };
  }, [wallet.listenerEvmAddress]);
  const label = kind === 'tip' ? t('Tip this track') : t('Send a gift');
  const confirmed = outcome?.status === 'confirmed' && Boolean(outcome.receipt);
  const actionLabel = confirmed ? (kind === 'tip' ? t('Tip sent. View receipt') : t('Gift sent. View receipt')) : label;
  const visibleActionLabel = confirmed ? (kind === 'tip' ? t('Tip sent') : t('Gift sent')) : label;
  const ContributionIcon = paymentIcons[kind];
  const ActionIcon = confirmed ? CircleCheckBig : ContributionIcon;
  const symbol = (wallet.expectedChainId ? nativeCurrencyForChain(wallet.expectedChainId, wallet.ethRpcUrl).symbol : '') || 'PAS';
  const network = wallet.expectedChainId ?? wallet.connectedWallet?.chainId;
  const contributionScope: ContributionScope | undefined =
    wallet.listenerEvmAddress && network
      ? {
          network,
          sender: wallet.listenerEvmAddress,
          runtime: track.id.split(':')[0] as Address,
          context: { contentHash: kind === 'tip' ? (track.hash as Hash) : zeroHash }
        }
      : undefined;
  async function review() {
    if (busy) return;
    const reader = contributionReader(wallet.ethRpcUrl);
    const expectedChainId = wallet.expectedChainId ?? wallet.connectedWallet?.chainId ?? (contributionE2e ? await reader.client.getChainId() : null);
    if (!wallet.listenerEvmAddress || !expectedChainId) {
      setResumeReview(true);
      openWalletModal('support');
      return;
    }
    setBusy(true);
    setError('');
    try {
      if (!/^\d+(\.\d{1,18})?$/.test(amount.replace(',', '.'))) throw new Error('Enter a positive amount with at most 18 decimals.');
      const value = parseEther(amount.replace(',', '.'));
      if (value <= 0n) throw new Error('Choose an amount greater than zero.');
      const runtime = track.id.split(':')[0] as Address;
      if ((await reader.client.getChainId()) !== expectedChainId) throw new Error('The network changed. Reconnect before contributing.');
      if (!contributionE2e) {
        const record = await reader.client.readContract({
          address: runtime,
          abi: musicRegistryAbi,
          functionName: 'musicRegGetTrack',
          args: [track.hash as Hash]
        });
        if (!record.active || (track.artistAddress && record.artist.toLowerCase() !== track.artistAddress.toLowerCase()))
          throw new Error('The receiving artist changed. Refresh the track.');
        if (kind === 'gift') {
          const owner = await reader.client.readContract({
            address: runtime,
            abi: parseAbi(['function owner() view returns (address)']),
            functionName: 'owner'
          });
          if (owner.toLowerCase() !== record.artist.toLowerCase())
            throw new Error('This profile no longer controls the receiving runtime. Refresh the artist profile.');
        }
        for (const storage of [localStorage, sessionStorage]) {
          for (let i = 0; i < storage.length; i++) {
            const key = storage.key(i);
            if (key?.startsWith('dotify.gift.v1:') && key.toLowerCase().includes(`:${wallet.listenerEvmAddress.toLowerCase()}:`))
              throw new Error('An earlier direct gift is unresolved. Check it in your wallet before starting a new contribution.');
          }
        }
        const balance = await reader.client.getBalance({ address: wallet.listenerEvmAddress }).catch(() => undefined);
        setAvailable(balance);
        if (balance !== undefined && balance < value)
          throw new Error(
            t('Insufficient funds: {balance} {symbol} available; {amount} {symbol} requested, plus network fees.', {
              balance: displayAmount(balance),
              amount: displayAmount(value),
              symbol
            })
          );
      }
      const share = Boolean(kind === 'tip' && session.roomId && shareInChat);
      const entropy = crypto.getRandomValues(new Uint8Array(32));
      const context = newContributionContext(kind === 'tip' ? (track.hash as Hash) : zeroHash, entropy);
      const policy = await reader.policy(runtime, context.contentHash);
      let proof: Hash = '0x';
      if (kind === 'tip' && session.roomId) {
        const socket = session.socketRef.current;
        if (!socket?.connected) throw new Error('Reconnect to the room before preparing a room tip.');
        const reply = await new Promise<import('../features/rooms/roomRealtimePort').RoomContributionReply>((resolve, reject) => {
          socket.request(
            'room:tip-quote',
            !share && !policy.hostBps
              ? { runtime, contentHash: context.contentHash, trackOnly: true }
              : {
                  runtime,
                  contentHash: context.contentHash,
                  sender: wallet.listenerEvmAddress!,
                  intentId: context.intentId,
                  amount: value.toString(),
                  shareInChat: share
                },
            { timeoutMs: 15000 },
            (err, result) => (err ? reject(err) : result ? resolve(result) : reject(new Error('The room did not respond.')))
          );
        });
        if (!reply.ok) throw new Error(reply.error);
        if (share && reply.announcementProtocol !== 1)
          throw new Error('This Room cannot share a tip without posting wallet details. Turn off the chat announcement to continue.');
        context.host = reply.host;
        context.room = reply.room;
        context.expiresAt = BigInt(reply.expiresAt);
        proof = reply.proof;
      }
      let quote;
      try {
        quote = await reader.quote(runtime, context, value);
      } catch {
        throw new Error('This tip could not be prepared. Check your connection and try again. No payment has been sent.');
      }
      if (account.current !== wallet.listenerEvmAddress) throw new Error('Your account changed. Prepare the contribution again.');
      if ((await reader.quote(runtime, context, value)).digest !== quote.digest) throw new Error('The contribution settings changed. Review them again.');
      const now = BigInt(Math.floor(Date.now() / 1000));
      setPurpose(now >= policy.startsAt && (!policy.endsAt || now < policy.endsAt) ? policy.description : '');
      announcement.current = share ? { id: contributionId(wallet.listenerEvmAddress, context.intentId), key: toHex(entropy) } : undefined;
      setIntent({ network: expectedChainId, sender: wallet.listenerEvmAddress, runtime, amount: value, context, quote, proof });
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not prepare this contribution.');
    } finally {
      setBusy(false);
    }
  }
  const resumeRef = useRef(() => {});
  useLayoutEffect(() => {
    resumeRef.current = () => {
      if (!resumeReview || !open || showWalletModal || !contributionScope) return;
      setResumeReview(false);
      // An existing payment always takes precedence over preparing a new quote.
      try {
        if (readSavedContribution(contributionScope, localStorage)) startMonitoring();
        else void review();
      } catch (failure) {
        setError(failure instanceof Error ? failure.message : 'Could not read this contribution.');
      }
    };
  });
  useEffect(() => {
    resumeRef.current();
  }, [resumeReview, open, showWalletModal, wallet.listenerEvmAddress, network]);
  useEffect(() => {
    setSlow(false);
    if (!pending) return;
    const timer = setTimeout(() => setSlow(true), 30_000);
    return () => clearTimeout(timer);
  }, [pending]);
  async function monitor(prepared?: ContributionIntent) {
    if (monitoring.current || !contributionScope) return;
    const abort = new AbortController();
    monitorAbort.current = abort;
    monitoring.current = true;
    setPending(true);
    setCheckingFinality(!prepared);
    if (prepared) setPendingHash(undefined);
    setOutcome(undefined);
    setPendingDiagnostic(undefined);
    setError('');
    try {
      const reader = contributionReader(wallet.ethRpcUrl);
      let first = true;
      let retry = 0;
      let confirmedNativeBlock: NativeContributionBlock | undefined;
      while (mounted.current && !abort.signal.aborted) {
        const scope = prepared ?? contributionScope;
        const check = {
          confirm: (hash: Hash, id: Hash, nativeBlock?: NativeContributionBlock) => {
            confirmedNativeBlock = nativeBlock;
            return confirmSubmittedContribution({
              mode: writer.contributionConfirmationMode,
              runtime: scope.runtime,
              hash,
              id,
              reader,
              nativeReceipt: async () => {
                if (!nativeBlock)
                  throw new Error(
                    'This Product transaction needs its receipt block. Open the network receipt and enter its block number under Technical details. No new payment is needed.'
                  );
                if (contributionE2e && new URLSearchParams(location.search).get('e2eGift') !== 'native-api-recovery')
                  return reader.finalizedReceipt(scope.runtime, id);
                if (!writer.readFinalizedContributionLogs) throw new Error('Native contribution receipts are unavailable for this wallet.');
                const logs = await writer.readFinalizedContributionLogs(hash, nativeBlock);
                const receipt = decodeContributions(scope.runtime, logs).find(row => row.id === id);
                return receipt ? { ...receipt, proofKind: 'substrate-extrinsic' as const } : undefined;
              },
              polling: writer.contributionConfirmationMode === 'finalized-event' ? { attempts: 1 } : undefined
            });
          },
          recover: (id: Hash) => {
            if (writer.contributionConfirmationMode === 'finalized-event')
              throw new Error('The host returned no native transaction reference. Check account activity before paying again.');
            return reader.finalizedReceipt(scope.runtime, id);
          },
          currentAccount: () => account.current?.toLowerCase() === scope.sender.toLowerCase()
        };
        const result =
          prepared && first
            ? await runContribution({
                intent: prepared,
                storage: localStorage,
                ...check,
                onSubmitted: hash => {
                  if (!mounted.current) return;
                  setPendingHash(hash);
                  setCheckingFinality(true);
                },
                send: async () => {
                  try {
                    if ((await reader.client.getChainId()) !== prepared.network) throw new Error('The network changed.');
                    const latest = await reader.quote(prepared.runtime, prepared.context, prepared.amount);
                    if (latest.digest !== prepared.quote.digest) throw new Error('The distribution changed. Review it again before sending.');
                    if (account.current?.toLowerCase() !== prepared.sender.toLowerCase())
                      throw new Error('The account or listening context changed. Prepare this contribution again.');
                    if (!writer.contributionCall) throw new Error('This wallet cannot submit contributions.');
                  } catch (failure) {
                    throw new SupportNotSubmittedError(failure);
                  }
                  let nativeBlock: NativeContributionBlock | undefined;
                  const hash = await writer.contributionCall!(
                    prepared.runtime,
                    'musicGiftContribute',
                    [prepared.context, prepared.quote.digest, prepared.proof],
                    prepared.amount,
                    block => {
                      nativeBlock = block;
                    },
                    status => {
                      if (mounted.current && ['broadcasting', 'in-block', 'finalized'].includes(status)) setCheckingFinality(true);
                    }
                  );
                  return { hash, nativeBlock };
                }
              })
            : await recoverSavedContribution({ scope, storage: localStorage, ...check });
        first = false;
        if (!mounted.current) return;
        setPendingHash(result.hash);
        if (result.status === 'uncertain') {
          setPendingDiagnostic(result);
          setNeedsNativeBlock(
            writer.contributionConfirmationMode === 'finalized-event' &&
              Boolean(result.hash) &&
              readSavedContribution(scope, localStorage)?.nativeBlock?.index === undefined
          );
          const delay = contributionReconciliationDelay(retry);
          if (delay === undefined) {
            setOutcome({
              ...result,
              message:
                'Automatic checks are paused to protect shared network capacity. Check this saved contribution again when you are ready; no new payment will be sent.'
            });
            setPending(false);
            break;
          }
          retry += 1;
          setCheckingFinality(true);
          if (!(await waitForContributionReconciliation(delay, abort.signal))) return;
          continue;
        }
        setOutcome(result);
        setPending(false);
        if (result.status !== 'confirmed' || !result.receipt) {
          announcement.current = undefined;
          setShareInChat(false);
          break;
        }
        pushNotice({
          tone: 'success',
          title: kind === 'tip' ? t('Tip sent') : t('Gift sent'),
          message:
            kind === 'tip'
              ? t('{amount} {symbol} for “{title}”. The finalized receipt is ready.', {
                  amount: displayAmount(result.receipt.amount),
                  symbol,
                  title: track.title
                })
              : t('{amount} {symbol} for {artist}. The finalized receipt is ready.', {
                  amount: displayAmount(result.receipt.amount),
                  symbol,
                  artist: track.artist
                })
        });
        const permission = announcement.current;
        announcement.current = undefined;
        setShareInChat(false);
        if (session.roomId && permission && permission.id === result.receipt.id)
          session.socketRef.current?.request(
            'room:tip-notify',
            {
              runtime: scope.runtime,
              hash: result.receipt.transactionHash,
              announcementKey: permission.key,
              ...(confirmedNativeBlock ? { nativeBlock: confirmedNativeBlock } : {})
            },
            { timeoutMs: confirmedNativeBlock ? 30000 : 15000 },
            (error, reply) => {
              if (error || !reply?.ok)
                pushNotice({
                  tone: 'error',
                  title: t('Tip sent; room announcement delayed'),
                  message: t('Your payment is confirmed, but the chat announcement could not be delivered.')
                });
            }
          );
        break;
      }
    } catch (failure) {
      if (mounted.current) {
        setError(failure instanceof Error ? failure.message : 'Could not check the contribution.');
        setPending(false);
      }
    } finally {
      if (monitorAbort.current === abort) monitorAbort.current = undefined;
      monitoring.current = false;
    }
  }
  function startMonitoring(prepared?: ContributionIntent) {
    if (monitoring.current) return;
    monitorTask.current = monitor(prepared);
    void monitorTask.current;
  }
  async function checkReceiptBlock() {
    if (!contributionScope) return;
    try {
      if (!/^\d+$/.test(receiptBlock)) throw new Error('Enter the block number from the network receipt.');
      saveNativeContributionBlock(contributionScope, Number(receiptBlock), localStorage);
      monitorAbort.current?.abort();
      await monitorTask.current;
      setNeedsNativeBlock(false);
      startMonitoring();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not check the receipt block.');
    }
  }
  const nativeRecovery = needsNativeBlock && (
    <form
      onSubmit={event => {
        event.preventDefault();
        void checkReceiptBlock();
      }}
    >
      <p>{t('Product transactions without a saved block reference need their receipt block once. Use the block shown in the network receipt linked above.')}</p>
      <label>
        {t('Receipt block number')}
        <input className='field' inputMode='numeric' value={receiptBlock} onChange={event => setReceiptBlock(event.target.value)} required />
      </label>
      <button className='secondary-action'>{t('Check receipt block')}</button>
    </form>
  );
  const trigger = (
    <button
      className='secondary-action contribution-action'
      data-kind={kind}
      data-confirmed={confirmed || undefined}
      type='button'
      aria-label={actionLabel}
      aria-haspopup='dialog'
      onClick={event => {
        event.currentTarget.focus();
        setOpen(true);
        if (!contributionScope) return;
        try {
          const saved = readSavedContribution(contributionScope, localStorage);
          if (saved) {
            setIntent(undefined);
            setPendingHash(saved.hash);
            startMonitoring();
          }
        } catch (failure) {
          setError(failure instanceof Error ? failure.message : 'Could not read the saved contribution.');
        }
      }}
    >
      <ActionIcon size={18} aria-hidden='true' />
      <span className='contribution-action-label'>{visibleActionLabel}</span>
      {kind === 'tip' && (
        <span className='contribution-action-short' aria-hidden='true'>
          {confirmed ? t('Sent') : t('Tip')}
        </span>
      )}
    </button>
  );
  return (
    <>
      {renderTrigger ? !open && renderTrigger(trigger) : trigger}
      {open && !showWalletModal && (
        <Dialog
          historyDismiss
          className='artist-gift-dialog'
          size='compact'
          labelledBy='contribution-title'
          onClose={() => {
            setOpen(false);
            if (!intent && !pending) setShareInChat(false);
            setResumeReview(false);
          }}
        >
          <div className='modal-header'>
            <div>
              <p className='eyebrow contribution-purpose'>
                <ContributionIcon size={18} aria-hidden='true' />
                {kind === 'tip' ? t('Tip this track') : t('A personal gift')}
              </p>
              <h2 id='contribution-title'>{kind === 'tip' ? track.title : t('Gift to {artist}', { artist: track.artist })}</h2>
            </div>
            <button
              className='modal-close'
              aria-label={kind === 'tip' ? t('Close tip') : t('Close gift')}
              onClick={() => {
                setOpen(false);
                if (!intent && !pending) setShareInChat(false);
                setResumeReview(false);
              }}
            >
              <X size={18} />
            </button>
          </div>
          {pending && (
            <div className='contribution-pending' role='status' aria-live='polite'>
              <LoaderCircle className='spin' size={23} aria-hidden='true' />
              <div>
                <strong>
                  {checkingFinality ? t('Confirming your contribution') : slow ? t('Still waiting for your wallet') : t('Approve in your wallet')}
                </strong>
                <p>
                  {checkingFinality
                    ? pendingHash
                      ? t('Network confirmation can take a little longer. Keep listening; Dotify will let you know when your contribution is confirmed.')
                      : t('Dotify is checking confirmation with your wallet and the network. You can keep listening while we wait.')
                    : slow
                      ? t('Your wallet has not returned a result yet. Check it for an approval request. Dotify has saved this attempt and will not resend it.')
                      : t('Approve this contribution in your wallet, then return here. Network confirmation can take a few moments.')}
                </p>
                <p className='nearby-hint'>{t('You can close this window. Do not send another payment while this one is being checked.')}</p>
                {pendingHash && (
                  <a
                    href={getTransactionProofUrl(
                      pendingHash,
                      writer.contributionConfirmationMode === 'finalized-event' ? 'substrate-extrinsic' : 'evm-transaction'
                    )}
                    target='_blank'
                    rel='noreferrer'
                  >
                    {t('View transaction')} <ExternalLink size={14} aria-hidden='true' />
                  </a>
                )}
                {pendingDiagnostic && (
                  <details className='transaction-technical contribution-technical'>
                    <summary>{t('Technical details')}</summary>
                    {pendingDiagnostic.technicalMessage && <code>{pendingDiagnostic.technicalMessage}</code>}
                    {pendingDiagnostic.latestCheckMessage && (
                      <p>
                        {t('Latest check:')} <code>{pendingDiagnostic.latestCheckMessage}</code>
                      </p>
                    )}
                    <p>
                      {t('Contribution reference:')} <code>{pendingDiagnostic.id}</code>
                    </p>
                    {pendingHash && (
                      <p>
                        {t('Wallet transaction reference:')} <code>{pendingHash}</code>
                      </p>
                    )}
                    {nativeRecovery}
                  </details>
                )}
              </div>
            </div>
          )}
          {!intent && !outcome && !pending && (
            <form
              onSubmit={event => {
                event.preventDefault();
                void review();
              }}
            >
              <p>
                {kind === 'tip'
                  ? t('A voluntary tip for this track and its contributors. Listening access stays unchanged.')
                  : t('A voluntary gift to the artist or their chosen beneficiaries. It does not unlock listening access.')}
              </p>
              <ContributionVisibility
                symbol={symbol}
                kind={kind}
                room={Boolean(session.roomId && kind === 'tip')}
                share={shareInChat}
                onShare={setShareInChat}
              />
              <div className='gift-amount-options' role='group' aria-label={t('Suggested amounts')}>
                {['0.1', '0.5', '1'].map(value => (
                  <button type='button' key={value} aria-pressed={amount.replace(',', '.') === value} onClick={() => setAmount(t.decimal(value))}>
                    {t.decimal(value)} {symbol}
                  </button>
                ))}
              </div>
              <label>
                {t(kind === 'gift' ? 'Gift amount ({symbol})' : 'Tip amount ({symbol})', { symbol })}
                <input className='field' inputMode='decimal' value={amount} onChange={event => setAmount(event.target.value)} required />
              </label>
              <button className='primary-action' disabled={busy}>
                {busy ? t('Checking distribution…') : kind === 'tip' ? t('Review tip') : t('Review gift')}
              </button>
            </form>
          )}
          {intent && !outcome && !pending && (
            <>
              <dl className='contribution-summary'>
                <div className='contribution-total'>
                  <dt>{t('Total')}</dt>
                  <dd>
                    {displayAmount(intent.amount)} {symbol}
                  </dd>
                </div>
                <div>
                  <dt>{t('Paying account')}</dt>
                  <dd>
                    <code dir='ltr'>{intent.sender}</code>
                  </dd>
                </div>
              </dl>
              <h3>{kind === 'tip' ? t('Where your tip goes') : t('Where your gift goes')}</h3>
              {purpose && <p>{purpose}</p>}
              {available !== undefined && (
                <p>
                  {t('Available balance:')} {displayAmount(available)} {symbol}
                </p>
              )}
              <ul className='contribution-destinations'>
                {intent.quote.recipients.map(
                  (recipient, i) =>
                    intent.quote.amounts[i] > 0n && (
                      <ContributionRecipient
                        key={`${recipient}:${i}`}
                        label={[t('Artist / chosen beneficiary'), t('Collaborator'), t('Room host')][intent.quote.roles[i]]}
                        amount={`${displayAmount(intent.quote.amounts[i])} ${symbol}`}
                        recipient={recipient}
                      />
                    )
                )}
              </ul>
              <p className='contribution-fees'>{t('Network fees are additional and shown by your wallet.')}</p>
              <ContributionVisibility symbol={symbol} kind={kind} room={Boolean(session.roomId && kind === 'tip')} share={Boolean(announcement.current)} />
              {intent.quote.campaign !== zeroHash && (
                <details>
                  <summary>{t('Campaign reference')}</summary>
                  <code>{intent.quote.campaign}</code>
                </details>
              )}
              <div className='modal-actions'>
                <button className='secondary-action' disabled={busy} onClick={() => setIntent(undefined)}>
                  {t('Change amount')}
                </button>
                <button className='primary-action' disabled={busy} onClick={() => startMonitoring(intent)}>
                  {t(kind === 'tip' ? 'Confirm tip' : 'Confirm gift')} · {displayAmount(intent.amount)} {symbol}
                </button>
              </div>
            </>
          )}
          {outcome && (
            <div className='contribution-result' data-status={outcome.status} role='status' aria-live='polite'>
              {outcome.status === 'confirmed' && outcome.receipt ? (
                <div className='contribution-result-head'>
                  <span className='contribution-result-mark' aria-hidden='true'>
                    <CircleCheckBig size={24} />
                  </span>
                  <div>
                    <h3>{kind === 'tip' ? t('Tip sent') : t('Gift sent')}</h3>
                    <p>
                      {kind === 'tip'
                        ? t('{amount} {symbol} for “{title}”. Finalized and recorded.', {
                            amount: displayAmount(outcome.receipt.amount),
                            symbol,
                            title: track.title
                          })
                        : t('{amount} {symbol} for {artist}. Finalized and recorded.', {
                            amount: displayAmount(outcome.receipt.amount),
                            symbol,
                            artist: track.artist
                          })}
                    </p>
                  </div>
                </div>
              ) : (
                <p>{localizedCatalogDiagnostic(t, outcome.message)}</p>
              )}
              {outcome.receipt && (
                <>
                  <time dateTime={new Date(outcome.receipt.timestamp).toISOString()}>{new Date(outcome.receipt.timestamp).toLocaleString(t.locale)}</time>
                  <ul className='contribution-destinations'>
                    {outcome.receipt.shares.map((share, i) => (
                      <ContributionRecipient
                        key={i}
                        label={share.paid || share.claimed ? t('Paid to recipient') : t('Recipient can claim')}
                        amount={`${displayAmount(share.amount)} ${symbol}`}
                        recipient={share.recipient}
                      />
                    ))}
                  </ul>
                </>
              )}
              {((outcome.technicalMessage && outcome.technicalMessage !== outcome.message) || outcome.id) && (
                <details className='transaction-technical contribution-technical'>
                  <summary>{t('Technical details')}</summary>
                  {outcome.technicalMessage && <code>{outcome.technicalMessage}</code>}
                  {outcome.latestCheckMessage && (
                    <p>
                      {t('Latest check:')} <code>{outcome.latestCheckMessage}</code>
                    </p>
                  )}
                  {outcome.id && (
                    <p>
                      {t('Contribution reference:')} <code>{outcome.id}</code>
                    </p>
                  )}
                  {nativeRecovery}
                </details>
              )}
              <div className='contribution-result-actions'>
                {outcome.hash && (
                  <a
                    className='secondary-action contribution-transaction-link'
                    href={getTransactionProofUrl(
                      outcome.hash,
                      outcome.receipt?.proofKind ?? (writer.contributionConfirmationMode === 'finalized-event' ? 'substrate-extrinsic' : 'evm-transaction')
                    )}
                    target='_blank'
                    rel='noreferrer'
                  >
                    <ExternalLink size={16} aria-hidden='true' />
                    {t('View transaction')}
                  </a>
                )}
                {outcome.status === 'uncertain' ? (
                  <button
                    className='primary-action'
                    onClick={() => {
                      setOutcome(undefined);
                      startMonitoring();
                    }}
                  >
                    {t('Check status again')}
                  </button>
                ) : (
                  <button
                    className='secondary-action'
                    onClick={() => {
                      setOutcome(undefined);
                      setIntent(undefined);
                      setAmount('');
                      announcement.current = undefined;
                      setShareInChat(false);
                      setPendingHash(undefined);
                    }}
                  >
                    {t(kind === 'tip' ? 'Send another tip' : 'Send another gift')}
                  </button>
                )}
              </div>
            </div>
          )}
          {error && <p role='alert'>{localizedCatalogDiagnostic(t, error)}</p>}
        </Dialog>
      )}
    </>
  );
}
