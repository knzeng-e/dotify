import { useStudioCopy } from '../../i18n/studioViews';
import { useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { Download, FileSignature, Upload } from 'lucide-react';
import { getAddress } from 'viem';
import { shortenAddress } from '../../shared/utils/format';
import { downloadJson } from '../../shared/utils/downloadJson';
import { useWalletContext } from '../../app/providers';
import { runtimeAddressFromTrackId } from '../../features/catalog/trackModel';
import {
  acceptAgreement,
  agreementDigest,
  proposeAgreement,
  readAgreement,
  type SupportAgreement,
  type SupportTerms
} from '../../features/agreements/supportAgreement';
import { AgreementSettlement } from './AgreementSettlement';
import type { ContributionHistoryState } from '../../features/donations/useContributionHistory';
import { registeredRecording } from '../../features/agreements/registeredRecording';
import type { CatalogTrack } from '../../shared/types';
import { nativeCurrencyForChain } from '../../shared/config/contracts';

type AgreementProps = { tracks: CatalogTrack[]; history: ContributionHistoryState };
export function SupportAgreements({ tracks, history }: AgreementProps) {
  const wallet = useWalletContext();
  return <AgreementEditor key={JSON.stringify([wallet.listenerEvmAddress, wallet.expectedChainId, wallet.ethRpcUrl])} tracks={tracks} history={history} />;
}

function AgreementEditor({ tracks, history }: AgreementProps) {
  const t = useStudioCopy();
  const wallet = useWalletContext();
  const account = wallet.connectedWallet?.evmAddress;
  const chainId = wallet.expectedChainId;
  const [releaseId, setReleaseId] = useState('');
  const [recipient, setRecipient] = useState('');
  const [percent, setPercent] = useState('');
  const [asset, setAsset] = useState<SupportTerms['asset']>('native');
  const [current, setCurrent] = useState<SupportAgreement>();
  const [record, setRecord] = useState<{ title: string; artist: string }>();
  const [busy, setBusy] = useState(false);
  const active = useRef(true);
  const locked = useRef(false);
  useLayoutEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  const [problem, setProblem] = useState('');
  const nativeSymbol = chainId ? nativeCurrencyForChain(chainId, wallet.ethRpcUrl).symbol : t('native currency');
  const ready = Boolean(account && chainId);
  const owned = tracks.filter(track => track.active !== false && account && track.artistAddress?.toLowerCase() === account.toLowerCase());
  const selected = owned.find(track => track.id === releaseId) ?? owned[0];
  const nextSigner = current && (current.approvals.length === 0 ? current.terms.artist : current.approvals.length === 1 ? current.terms.collaborator : null);
  const canSign = account && nextSigner?.toLowerCase() === account.toLowerCase();
  async function run(action: () => Promise<void>) {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setProblem('');
    try {
      await action();
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'The agreement could not be checked.');
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }
  async function review(agreement: SupportAgreement) {
    if (agreement.terms.chainId !== chainId) throw new Error('Choose the network named by this agreement.');
    const recording = await registeredRecording(agreement.terms, wallet.ethRpcUrl);
    if (!active.current) return;
    setRecord(recording);
    setCurrent(agreement);
  }
  function prepare(event: FormEvent, prior?: SupportAgreement) {
    event.preventDefault();
    void run(async () => {
      if (!ready || !account || !chainId || !/^\d{1,2}(\.\d{1,2})?$/.test(percent.trim()))
        throw new Error('Enter a collaborator share between 0.01% and 99.99%.');
      const runtime = prior?.terms.runtime ?? (selected && runtimeAddressFromTrackId(selected));
      const recording = prior?.terms.recording ?? selected?.hash;
      if (!runtime || !recording) throw new Error('Select your registered recording.');
      await review(
        proposeAgreement(
          {
            chainId,
            runtime,
            recording,
            artist: account,
            collaborator: prior?.terms.collaborator ?? getAddress(recipient.trim()),
            collaboratorBps: Math.round(Number(percent) * 100),
            asset: prior?.terms.asset ?? asset
          },
          prior
        )
      );
    });
  }
  async function sign() {
    if (!current || !account || !canSign) return;
    await registeredRecording(current.terms, wallet.ethRpcUrl);
    const signer = wallet.connectedWallet?.keyRequestSigner ?? {
      address: account,
      signMessage: async (message: string) => {
        const client = await wallet.getActiveWalletClient();
        if (!active.current) throw new Error('The active account changed. Reopen this agreement.');
        return client.signMessage({ account, message });
      }
    };
    setCurrent(
      await acceptAgreement(current, {
        ...signer,
        signMessage: message => {
          if (!active.current) throw new Error('The active account changed. Reopen this agreement.');
          return signer.signMessage(message);
        }
      })
    );
  }
  return (
    <section className='rights-worksheet support-agreements' aria-label={t('Track support agreements')}>
      <div className='rights-worksheet-heading'>
        <FileSignature size={24} aria-hidden='true' />
        <div>
          <h2>{current && record ? record.title : t('Track support agreements')}</h2>
          <p>
            {current && record
              ? record.artist + t(' · Revision ') + current.terms.revision + ' · ' + (current.terms.asset === 'native' ? nativeSymbol : t('CASH on Devnet'))
              : t('Agree how to divide voluntary support for a recording. Each party keeps a signed copy.')}
          </p>
        </div>
      </div>
      {!current && <p>{t('Reviewing a file looks up the recording and artist account on the network. The signed file stays with the parties.')}</p>}
      {!ready && <p>{t('Connect your Dotify account to prepare or review an agreement.')}</p>}
      {ready && !current && (
        <>
          {selected && (
            <form className='rights-worksheet-form' onSubmit={prepare}>
              <fieldset disabled={busy}>
                <legend>{t('Propose a split')}</legend>
                <label>
                  {t('Recording')}
                  <select className='field' value={selected.id} onChange={event => setReleaseId(event.target.value)}>
                    {owned.map(track => (
                      <option key={track.id} value={track.id}>
                        {track.title}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  {t('Payment asset')}
                  <select className='field' value={asset} onChange={event => setAsset(event.target.value as SupportTerms['asset'])}>
                    <option value='native'>{nativeSymbol}</option>
                    {chainId === 420420417 && <option value='cash-devnet'>{t('CASH · Devnet trial')}</option>}
                  </select>
                </label>
                <label>
                  {t('Collaborator account')}
                  <input
                    required
                    className='field'
                    autoComplete='off'
                    spellCheck={false}
                    value={recipient}
                    onChange={event => setRecipient(event.target.value)}
                    placeholder='0x…'
                  />
                </label>
                <label>
                  {t('Collaborator share (%)')}
                  <input className='field' required inputMode='decimal' value={percent} onChange={event => setPercent(event.target.value)} />
                </label>
              </fieldset>
              <button type='submit' disabled={busy} className='secondary-action'>
                {t('Review proposal')}
              </button>
            </form>
          )}
          <label className='agreement-import'>
            <Upload size={18} aria-hidden='true' /> {t('Open a private agreement file')}
            <input
              type='file'
              accept='.json,application/json'
              disabled={busy}
              onChange={event => {
                const file = event.target.files?.[0];
                event.target.value = '';
                if (file)
                  void run(async () => {
                    if (file.size > 8192) throw new Error('Choose a Dotify agreement under 8 KiB.');
                    await review(await readAgreement(await file.text()));
                  });
              }}
            />
          </label>
        </>
      )}
      {current && record && (
        <>
          <p>{t('These shares apply to voluntary track tips in solo listening and Rooms. The artist receives any rounding remainder.')}</p>
          <dl className='agreement-shares'>
            {(
              [
                ['Artist', current.terms.artist, 10000 - current.terms.collaboratorBps],
                ['Collaborator', current.terms.collaborator, current.terms.collaboratorBps]
              ] as const
            ).map(([role, address, bps]) => (
              <div key={role}>
                <dt>{t.known(role)}</dt>
                <dd>
                  <strong>{bps / 100}%</strong>
                  <span>{current.approvals.some(item => item.account === address) ? t('Signed') : t('Awaiting signature')}</span>
                  <code>{shortenAddress(address)}</code>
                </dd>
              </div>
            ))}
          </dl>
          <details>
            <summary>{t('Accounts and signing reference')}</summary>
            <dl className='agreement-identifiers'>
              <dt>{t('Artist')}</dt>
              <dd>
                <code>{current.terms.artist}</code>
              </dd>
              <dt>{t('Collaborator')}</dt>
              <dd>
                <code>{current.terms.collaborator}</code>
              </dd>
              <dt>{t('Network ID')}</dt>
              <dd>{current.terms.chainId}</dd>
              <dt>{t('Reference shown for signing')}</dt>
              <dd>
                <code>{agreementDigest(current.terms)}</code>
              </dd>
            </dl>
            {current.terms.revision > 1 && (
              <p>
                {t('Previous signed version')} <code>{current.terms.previous}</code>
              </p>
            )}
          </details>
          <p>
            {current.approvals.length === 0
              ? t('The artist signs first. Save the signed copy and send it directly to the collaborator.')
              : current.approvals.length === 1
                ? t('The collaborator can now open this file, sign and return a copy to the artist.')
                : t('Both parties have signed. Save your copy before closing.')}
          </p>
          <p className='agreement-file-note'>{t('The saved file is unencrypted and includes both accounts and shares. Choose who receives it.')}</p>
          <div className='modal-actions'>
            {canSign && (
              <button className='primary-action' disabled={busy} onClick={() => void run(sign)}>
                {t('Sign this allocation')}
              </button>
            )}
            <button
              className='secondary-action'
              disabled={busy}
              onClick={() => downloadJson('dotify-track-support-v' + current.terms.revision + '.json', JSON.stringify(current, null, 2))}
            >
              <Download size={16} /> {t('Save agreement')}
            </button>
            <button
              className='text-action'
              disabled={busy}
              onClick={() => {
                setCurrent(undefined);
                setRecord(undefined);
                setProblem('');
              }}
            >
              {t('Close agreement')}
            </button>
          </div>
          {current.approvals.length === 2 && current.terms.asset === 'native' && (
            <AgreementSettlement key={agreementDigest(current.terms)} agreement={current} history={history} symbol={nativeSymbol} />
          )}
          {current.approvals.length === 2 && current.terms.asset === 'cash-devnet' && (
            <p>{t('CASH settlement awaits verification on the installed Host. This signed file records the proposed allocation.')}</p>
          )}
          {current.approvals.length === 2 && account?.toLowerCase() === current.terms.artist.toLowerCase() && (
            <form className='rights-worksheet-form' onSubmit={event => prepare(event, current)}>
              <label>
                {t('Revised collaborator share (%)')}
                <input required className='field' inputMode='decimal' value={percent} onChange={event => setPercent(event.target.value)} />
              </label>
              <button className='secondary-action' disabled={busy}>
                {t('Prepare next revision')}
              </button>
            </form>
          )}
        </>
      )}
      <p role='status' className='agreement-status'>
        {busy ? t('Checking agreement…') : t.known(problem)}
      </p>
    </section>
  );
}
