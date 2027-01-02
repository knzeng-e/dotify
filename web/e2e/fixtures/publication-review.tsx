// Real-hook browser harnesses, imported only by the review regression specs.
import { useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { UiFeedbackProvider, useUiFeedback } from '../../src/app/providers/UiFeedbackProvider';
import { TransactionModal } from '../../src/components/TransactionModal';
import { useArtistConsole, type UseArtistConsoleDeps } from '../../src/hooks/useArtistConsole';
import { createEmptyReleaseMetadata } from '../../src/features/catalog/releaseMetadata';
import { UploadUnconfirmed } from '../../src/services/pinata';
import { AudioPreparationError } from '../../src/features/uploads/streamingPreparation';
import { usePublicationConfirmation } from '../../src/features/artist-studio/usePublicationConfirmation';
import { startPublicationTiming } from '../../src/features/artist-studio/publicationTiming';
import { usePublicationSession } from '../../src/features/artist-studio/usePublicationSession';
import { releaseScopeFor } from '../../src/features/artist-studio/releaseDraft';
import { useArtistCredit } from '../../src/features/artist-studio/artistCredit';
import type { CatalogTrack } from '../../src/shared/types';

const account = '0x0000000000000000000000000000000000000001';
const hash = `0x${'11'.repeat(32)}` as const;

function mount(harness: React.ReactNode) {
  const container = document.createElement('div');
  // The harness has its own Studio. Keep the listener's sticky mobile
  // navigation from covering its simulated service controls.
  document.getElementById('root')?.setAttribute('hidden', '');
  // Reserve the same top space for the fixed status button as the app shell.
  container.style.paddingTop = '11rem';
  document.body.append(container);
  createRoot(container).render(<UiFeedbackProvider>{harness}</UiFeedbackProvider>);
}

export function mountPreparationRetry() {
  let rejectPreparation: (error: Error) => void = () => {
    throw new Error('Preparation has not started');
  };
  // Hold only this fixture's explicit file read. No listening URL is involved.
  const file = new File([new Uint8Array([1, 2, 3])], 'fixture.wav', { type: 'audio/wav' });
  const read = file.arrayBuffer.bind(file);
  file.arrayBuffer = () =>
    new Promise<ArrayBuffer>((_resolve, reject) => {
      rejectPreparation = reject;
    });
  function Harness() {
    const { transactionFeedback, setTransactionFeedback } = useUiFeedback();
    const [connected, setConnected] = useState(true);
    const [royaltyBps, setRoyaltyBps] = useState(10_000);
    const audioUploadRef: UseArtistConsoleDeps['audioUploadRef'] = useRef(null);
    const coverUploadRef: UseArtistConsoleDeps['coverUploadRef'] = useRef(null);
    const identity: Pick<UseArtistConsoleDeps, 'activeEvmAddress' | 'connectedWallet' | 'ethRpcUrl' | 'currentChainId' | 'directoryAddress'> = {
      activeEvmAddress: account,
      connectedWallet: connected ? { method: 'extension', label: 'Artist', evmAddress: account } : null,
      ethRpcUrl: 'https://eth-rpc-testnet.polkadot.io/',
      currentChainId: 420420417,
      directoryAddress: undefined
    };
    const studio = useArtistConsole({
      ...identity,
      factoryAddress: undefined,
      draftAudio: { scope: releaseScopeFor(identity), file, hash },
      draftBlocked: false,
      title: 'Review regression',
      artistName: 'Review artist',
      // Valid release text lets this harness reach the preparation/retry boundary.
      description: 'A synthetic release for publication recovery checks.',
      releaseMetadata: createEmptyReleaseMetadata(),
      durationSeconds: null,
      accessMode: 'classic',
      priceDot: '1',
      personhoodLevel: 'DIM1',
      royaltyBps,
      additionalRoyaltySplits: [],
      coverFile: null,
      artistTracks: [],
      setTransactionFeedback,
      transactionFeedback,
      refreshCatalogFromRegistry: async () => [],
      setAudioCID: () => {},
      setCoverCID: () => {},
      audioUploadRef,
      coverUploadRef
    });
    return (
      <>
        <button onClick={() => void studio.registerRights()}>Start fixture publication</button>
        <button onClick={() => setRoyaltyBps(0)}>Remove draft recipients</button>
        <button
          onClick={() => {
            setTransactionFeedback({ operationId: 'payment:another', tone: 'pending', title: 'Review another payment', message: '' });
            rejectPreparation(new UploadUnconfirmed());
          }}
        >
          Interrupt upload during payment
        </button>
        <button onClick={() => setTransactionFeedback(null)}>Dismiss payment</button>
        <button onClick={() => setConnected(false)}>Disconnect fixture account</button>
        <button
          onClick={() => {
            file.arrayBuffer = read;
            rejectPreparation(new AudioPreparationError('Temporary preparation failure'));
          }}
        >
          Fail fixture preparation
        </button>
        <output data-testid='fixture-status'>{studio.rightsStatus}</output>
        <TransactionModal />
      </>
    );
  }
  mount(<Harness />);
}

export function mountCatalogConfirmation() {
  const runtime = '0x0000000000000000000000000000000000000003';
  const secondRuntime = '0x0000000000000000000000000000000000000004';
  const secondAccount = '0x0000000000000000000000000000000000000002';
  const registration = {
    contentHash: hash,
    title: 'After the rain',
    artistName: 'Maya',
    description: 'A song for two',
    imageRef: `dotify:cover:${hash}`,
    audioRef: 'dotify:enc:v3:key-v2:ipfs://Qm' + 'a'.repeat(44),
    metadataRef: 'ipfs://bafymetadatafixtureonly/release.json',
    artistContractRef: `dotify:self-certified:${hash}`,
    accessMode: 2,
    pricePlanck: 0n,
    requiredPersonhood: 0
  };
  const published: CatalogTrack = {
    id: `${runtime}:${hash}`,
    hash,
    artistAddress: account,
    active: true,
    source: 'artist',
    title: registration.title,
    artist: registration.artistName,
    description: registration.description,
    audioRef: registration.audioRef,
    imageRef: registration.imageRef,
    metadataRef: registration.metadataRef,
    artistContractRef: registration.artistContractRef,
    zone: 'Studio',
    priceDot: '0',
    pricePlanck: 0n,
    bulletinRef: '',
    durationLabel: '',
    encrypted: true,
    accessMode: 'free',
    personhoodLevel: 'DIM1',
    royaltyBps: 10000,
    royaltySplits: [{ recipient: account, bps: 10000, label: 'Artist' }]
  };
  const second: CatalogTrack = {
    ...published,
    id: `${secondRuntime}:${hash}`,
    artistAddress: secondAccount,
    artist: 'Li',
    audioRef: 'dotify:enc:v3:key-v2:ipfs://Qm' + 'b'.repeat(44),
    metadataRef: 'ipfs://bafysecondfixtureonly/release.json',
    royaltySplits: [{ recipient: secondAccount, bps: 10000, label: 'Artist' }]
  };
  function Harness() {
    const { transactionFeedback, setTransactionFeedback } = useUiFeedback();
    const [scope, setScope] = useState('artist-A');
    const owner = scope === 'artist-B' ? secondAccount : account;
    const credit = useArtistCredit(owner);
    const { rightsStatus: status, setRightsStatus: setStatus, isRegistering, begin } = usePublicationSession(scope);
    const resolveApproval = useRef<() => void>(() => {
      throw new Error('No approval has been submitted');
    });
    const [approvals, setApprovals] = useState(0);
    const [reads, setReads] = useState(0);
    const [finished, setFinished] = useState(0);
    const [navigations, setNavigations] = useState(0);
    const [recoveryClicks, setRecoveryClicks] = useState(0);
    const [tracks, setTracks] = useState<CatalogTrack[]>([]);
    const holdReads = useRef(true);
    const resolveRead = useRef<(tracks: CatalogTrack[]) => void>(() => {
      throw new Error('Catalog read has not started');
    });
    const confirmation = usePublicationConfirmation({
      scope,
      refresh: (preferred, options) => {
        if (
          preferred ||
          !options?.fresh ||
          options.confirmPublication.account !== owner ||
          options.confirmPublication.runtime !== (owner === account ? runtime : secondRuntime)
        )
          throw new Error('Expected a fresh background read without a playback selection');
        setReads(value => value + 1);
        if (!holdReads.current) return Promise.resolve([]);
        return new Promise<CatalogTrack[]>(resolve => {
          resolveRead.current = resolve;
        });
      },
      setFeedback: setTransactionFeedback,
      setStatus,
      activeFeedback: transactionFeedback,
      onPublished: (_owner, _hash, canNavigate) => {
        credit.setReleaseCredit(undefined);
        setFinished(value => value + 1);
        if (canNavigate) setNavigations(value => value + 1);
      }
    });
    function confirm(otherTask?: 'payment' | 'recovery', recovery?: 'reverted' | 'visible') {
      // Deliberately queue the other dialog in the same event as confirm(),
      // so checking a previous render's activeFeedback would not be enough.
      if (otherTask)
        setTransactionFeedback({
          operationId: `${otherTask}:another-task`,
          tone: otherTask === 'payment' ? 'pending' : 'error',
          title: otherTask === 'payment' ? 'Approve another payment' : 'Another task needs attention',
          message: 'This task owns its controls.',
          ...(otherTask === 'recovery' ? { recoveryAction: { label: 'Recover another task', run: () => setRecoveryClicks(value => value + 1) } } : {})
        });
      setApprovals(value => value + 1);
      const timing = startPublicationTiming(true);
      timing.mark('prepared');
      timing.mark('audio');
      timing.assets('dotify:enc:v3:key-v2:ipfs://bafykbzacec2bpys6cfd23kbnvg4p7fidf6laimhd5afshs32sgilt74gkybhw', false, true);
      timing.mark('details');
      timing.mark('approval');
      timing.mark('submitted');
      if (!recovery) timing.mark('confirmed');
      confirmation.confirm({
        timing,
        recovery: recovery === 'reverted' ? { receipt: async () => 'reverted' as const } : recovery === 'visible' ? {} : undefined,
        runtime: owner === account ? runtime : secondRuntime,
        registration: {
          ...registration,
          ...(owner === secondAccount ? { artistName: second.artist, audioRef: second.audioRef, metadataRef: second.metadataRef } : {}),
          royaltyRecipients: [owner],
          royaltyShares: [10000]
        },
        account: owner,
        feedback: {
          operationId: 'publication:review:' + scope,
          operationKind: 'publication',
          tone: 'pending',
          title: 'Publishing',
          message: '',
          technicalFacts: recovery === 'visible' ? [] : [{ label: 'Proof reference', value: 'private-proof-' + scope }]
        }
      });
    }
    return (
      <>
        <button onClick={() => setScope('artist-A')}>Use artist A</button>
        <button onClick={() => setScope('artist-B')}>Use artist B</button>
        <button onClick={() => setScope('artist-A:network-2')}>Switch fixture network</button>
        <button
          onClick={() => {
            const finish = begin();
            if (!finish) return;
            setStatus('Waiting for approval');
            resolveApproval.current = () => {
              confirm();
              finish();
            };
          }}
        >
          Submit deferred approval
        </button>
        <button onClick={() => resolveApproval.current()}>Settle deferred approval</button>
        <input aria-label='Release credit' value={credit.releaseCredit} onChange={event => credit.setReleaseCredit(event.target.value)} />
        <button disabled={isRegistering || confirmation.pending} onClick={() => confirm()}>
          Confirm fixture approval
        </button>
        <button onClick={confirmation.checkVisibility}>Check fixture visibility</button>
        <button
          onClick={() => {
            holdReads.current = false;
            resolveRead.current([]);
          }}
        >
          Use empty catalog responses
        </button>
        <button onClick={() => setTracks([published])}>Reveal shared catalog track</button>
        <output data-testid='browsing-results'>{tracks.map(track => track.title).join(', ')}</output>
        <button
          onClick={() => {
            holdReads.current = true;
          }}
        >
          Hold the next catalog read
        </button>
        <button onClick={() => resolveRead.current([{ ...published, metadataRef: 'ipfs://other/release.json' }])}>Resolve different metadata</button>
        <button onClick={() => resolveRead.current([published, { ...published, active: false }])}>Resolve ambiguous catalog read</button>
        <button onClick={() => setTransactionFeedback({ operationId: 'payment:preview', tone: 'pending', title: 'Another task', message: 'Checking' })}>
          Open separate payment
        </button>
        <button onClick={() => setTransactionFeedback(null)}>Dismiss separate payment</button>
        <button onClick={() => confirm('payment', 'reverted')}>Check a revert behind payment</button>
        <button onClick={() => confirm('payment', 'visible')}>Check visibility behind payment</button>
        <button onClick={() => confirm('payment')}>Confirm behind payment</button>
        <button onClick={() => confirm('recovery')}>Confirm behind recovery</button>
        <button onClick={() => resolveRead.current([published])}>Resolve catalog read</button>
        <button onClick={() => resolveRead.current([published, second])}>Resolve both artists</button>
        <output data-testid='fixture-confirmation'>
          {JSON.stringify({
            pending: confirmation.pending,
            checking: confirmation.checking,
            status,
            reads,
            navigations,
            finished,
            recoveryClicks,
            approvals,
            proof: transactionFeedback?.technicalFacts?.[0]?.value
          })}
        </output>
        <TransactionModal />
      </>
    );
  }
  mount(<Harness />);
}

export function mountArtistCredit() {
  function Harness() {
    const [owner, setOwner] = useState<`0x${string}` | null>(account);
    const credit = useArtistCredit(owner);
    return (
      <>
        <button onClick={() => setOwner(account)}>Switch to Maya</button>
        <button onClick={() => setOwner('0x0000000000000000000000000000000000000002')}>Switch to Li</button>
        <button onClick={() => setOwner(null)}>Disconnect artist fixture</button>
        <button onClick={() => credit.suggestArtistName(owner === account ? 'Maya' : 'Li')}>Receive catalog credit</button>
        <button onClick={() => credit.setReleaseCredit(undefined)}>Start another draft</button>
        <input aria-label='Draft credit' value={credit.releaseCredit} onChange={event => credit.setReleaseCredit(event.target.value)} />
        <input aria-label='Profile name' value={credit.artistName} onChange={event => credit.setArtistName(event.target.value)} />
        <output data-testid='artist-profile'>{credit.artistName}</output>
      </>
    );
  }
  mount(<Harness />);
}
