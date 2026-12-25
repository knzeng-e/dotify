import { useStudioCopy } from '../../i18n/studioViews';
import { useEffect, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { isAddress, zeroHash, zeroAddress, type Address, type Hash } from 'viem';
import { useWalletContext } from '../../app/providers';
import { contributionReader, emptyPolicy, type ContributionPolicy } from '../../features/donations/contributions';
import { useContributionWriter } from '../../features/donations/useContributionWriter';
import type { CatalogTrack } from '../../shared/types';
import { effectiveRoomAuthority, readDotifyRoomAuthority } from '../../features/donations/roomAuthority';

function dateInput(seconds: bigint) {
  if (!seconds) return '';
  const date = new Date(Number(seconds) * 1000);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}
export function ContributionPolicyEditor({ runtime, tracks }: { runtime: Address; tracks: CatalogTrack[] }) {
  const wallet = useWalletContext();
  return <PolicyEditor key={`${runtime}:${wallet.listenerEvmAddress}:${wallet.ethRpcUrl}:${wallet.expectedChainId}`} runtime={runtime} tracks={tracks} />;
}
function PolicyEditor({ runtime, tracks }: { runtime: Address; tracks: CatalogTrack[] }) {
  const t = useStudioCopy();
  const wallet = useWalletContext();
  const writer = useContributionWriter();
  const [scope, setScope] = useState<Hash>(zeroHash);
  const [policy, setPolicy] = useState<ContributionPolicy>(emptyPolicy);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [recipients, setRecipients] = useState<Array<{ address: string; percent: string }>>([]);
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [fallback, setFallback] = useState<ContributionPolicy>(emptyPolicy);
  const [authorityBusy, setAuthorityBusy] = useState(false);
  const [authorityRetry, setAuthorityRetry] = useState(0);
  const [authorityPrepared, setAuthorityPrepared] = useState(false);
  const roomAuthority = effectiveRoomAuthority(policy, fallback);
  const sharesWithHosts = policy.hostBps > 0;
  useEffect(() => {
    let canceled = false;
    setLoaded(false);
    setAuthorityPrepared(false);
    setMessage('');
    const reader = contributionReader(wallet.ethRpcUrl);
    Promise.all([reader.policy(runtime, scope), scope === zeroHash ? Promise.resolve(emptyPolicy) : reader.policy(runtime, zeroHash)])
      .then(([value, inherited]) => {
        if (canceled) return;
        setPolicy(value);
        setFallback(inherited);
        setRecipients(value.recipients.map((address, i) => ({ address, percent: String(value.shares[i] / 100) })));
        setStart(dateInput(value.startsAt));
        setEnd(dateInput(value.endsAt));
        setLoaded(true);
      })
      .catch(() => {
        if (!canceled) setMessage('Contribution settings could not be loaded. Check your connection and try again.');
      });
    return () => {
      canceled = true;
    };
  }, [runtime, scope, wallet.ethRpcUrl, wallet.listenerEvmAddress]);
  useEffect(() => {
    if (!loaded || !wallet.expectedChainId || scope === zeroHash || !sharesWithHosts || roomAuthority !== zeroAddress) {
      setAuthorityBusy(false);
      return;
    }
    const controller = new AbortController();
    setAuthorityBusy(true);
    setMessage('');
    void readDotifyRoomAuthority(wallet.expectedChainId, controller.signal)
      .then(authority => {
        if (controller.signal.aborted) return;
        setAuthorityPrepared(true);
        setAuthorityBusy(false);
        setPolicy(current => ({ ...current, roomAttestor: authority }));
      })
      .catch(error => {
        if (controller.signal.aborted) return;
        setAuthorityBusy(false);
        setMessage(error instanceof Error ? error.message : 'Room verification is unavailable.');
      });
    return () => controller.abort();
  }, [loaded, scope, sharesWithHosts, roomAuthority, wallet.expectedChainId, authorityRetry]);
  const assigned = recipients.reduce((total, row) => total + Number(row.percent || 0), 0);
  async function save() {
    setBusy(true);
    setMessage('');
    try {
      if ((await contributionReader(wallet.ethRpcUrl).client.getChainId()) !== wallet.expectedChainId)
        throw new Error('The settings network changed. Reconnect before saving.');
      if (new TextEncoder().encode(policy.description).length > 280) throw new Error('Keep the purpose within 280 UTF-8 bytes. Shorten it before saving.');
      const shares = recipients.map(row => Math.round(Number(row.percent) * 100));
      if (
        recipients.some(
          (row, i) => !isAddress(row.address) || row.address.toLowerCase() === zeroAddress || !/^\d+(\.\d{1,2})?$/.test(row.percent) || shares[i] <= 0
        ) ||
        shares.reduce((a, b) => a + b, 0) > 10000
      )
        throw new Error('Use valid receiving accounts and positive shares totaling at most 100%.');
      if (!/^0x[\da-f]{64}$/i.test(policy.campaign) || !isAddress(policy.roomAttestor))
        throw new Error('Check the campaign reference and room authority address.');
      if (scope !== zeroHash && policy.hostBps > 0 && effectiveRoomAuthority(policy, fallback) === zeroAddress)
        throw new Error('Room verification is not ready. Retry verification before saving.');
      const next = {
        ...policy,
        recipients: recipients.map(row => row.address as Address),
        shares,
        startsAt: start ? BigInt(Math.floor(new Date(start).getTime() / 1000)) : 0n,
        endsAt: end ? BigInt(Math.floor(new Date(end).getTime() / 1000)) : 0n
      };
      if (next.endsAt && next.endsAt <= next.startsAt) throw new Error('The end must follow the start.');
      if (!writer.contributionCall) throw new Error('This wallet cannot update contribution settings.');
      const hash = await writer.contributionCall(runtime, 'musicGiftSetPolicy', [scope, next]);
      await writer.waitForTransaction(hash);
      const updated = await contributionReader(wallet.ethRpcUrl).policy(runtime, scope);
      if (updated.version <= policy.version) throw new Error('Update submitted; waiting for the new settings. Refresh before submitting again.');
      setPolicy(updated);
      setAuthorityPrepared(false);
      setMessage('Contribution settings saved. Existing receipts are unchanged.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'The settings could not be saved.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className='contribution-policy'>
      <div className='studio-section-head'>
        <div>
          <h2>{t('Who receives gifts and tips?')}</h2>
          <p>{t('Keep your share or send part of it to collaborators or a cause you choose.')}</p>
        </div>
      </div>
      <label>
        {t('Contributions')}
        <select className='field' disabled={busy} value={scope} onChange={event => setScope(event.target.value as Hash)}>
          <option value={zeroHash}>{t('Gifts to your artist profile')}</option>
          {tracks.map(track => (
            <option key={track.id} value={track.hash}>
              {t('Tips ·')} {track.title}
            </option>
          ))}
        </select>
      </label>
      {loaded && (
        <form
          onSubmit={event => {
            event.preventDefault();
            void save();
          }}
        >
          <fieldset disabled={busy || authorityBusy}>
            <label>
              {t('Purpose')}
              <input
                className='field'
                maxLength={280}
                value={policy.description}
                onChange={event => setPolicy({ ...policy, description: event.target.value })}
                placeholder={t('A local music school')}
              />
            </label>
            {scope !== zeroHash && (
              <label className='toggle-row'>
                <input type='checkbox' checked={policy.hostBps > 0} onChange={event => setPolicy({ ...policy, hostBps: event.target.checked ? 1000 : 0 })} />
                {t('Share room tips with hosts')}
              </label>
            )}
            {scope !== zeroHash && policy.hostBps > 0 && (
              <>
                <label className='contribution-host-share'>
                  {t('Host share of the whole room tip (%)')}
                  <input
                    className='field'
                    type='number'
                    min='0.01'
                    max='100'
                    step='0.01'
                    value={policy.hostBps / 100}
                    onChange={event => setPolicy({ ...policy, hostBps: Math.round(Number(event.target.value) * 100) })}
                  />
                  <small>{t("The rest follows the work's rights split. Destinations below apply only to your resulting share.")}</small>
                </label>
                <div role='status'>
                  <p>
                    {authorityBusy
                      ? t('Preparing Dotify room verification…')
                      : roomAuthority === zeroAddress
                        ? t('Room verification could not be prepared. Retry before saving.')
                        : authorityPrepared
                          ? t('Dotify will verify connected hosts for shared tips. Save to approve this choice with your signature.')
                          : t('Your existing room verification is preserved. Save to approve changes to host sharing.')}
                  </p>
                  {!authorityBusy && roomAuthority === zeroAddress && (
                    <button type='button' className='secondary-action' onClick={() => setAuthorityRetry(value => value + 1)}>
                      {t('Retry verification')}
                    </button>
                  )}
                </div>
              </>
            )}
            <div className='contribution-policy-dates'>
              <label>
                {t('Starts (local time)')}
                <input className='field' type='datetime-local' value={start} onChange={event => setStart(event.target.value)} />
              </label>
              <label>
                {t('Ends (optional)')}
                <input className='field' type='datetime-local' value={end} onChange={event => setEnd(event.target.value)} />
              </label>
            </div>
            <p>
              {scope === zeroHash
                ? t('Outside this period, your share returns to you.')
                : t('Outside this period, your portion returns to you and host sharing stops.')}
            </p>
            {recipients.map((row, i) => (
              <div className='contribution-recipient-editor' key={i}>
                <label>
                  {t('Receiving account')}
                  <input
                    className='field'
                    required
                    value={row.address}
                    onChange={event => setRecipients(recipients.map((item, index) => (index === i ? { ...item, address: event.target.value } : item)))}
                  />
                </label>
                <label>
                  {t('Share (%)')}
                  <input
                    className='field'
                    type='number'
                    min='0.01'
                    max='100'
                    step='0.01'
                    required
                    value={row.percent}
                    onChange={event => setRecipients(recipients.map((item, index) => (index === i ? { ...item, percent: event.target.value } : item)))}
                  />
                </label>
                <button
                  type='button'
                  className='icon-action'
                  title={t('Remove recipient')}
                  aria-label={t('Remove recipient {index}', { index: i + 1 })}
                  onClick={() => setRecipients(recipients.filter((_, index) => index !== i))}
                >
                  <Trash2 size={18} />
                </button>
              </div>
            ))}
            <button
              type='button'
              className='secondary-action'
              disabled={recipients.length >= 16}
              onClick={() => setRecipients([...recipients, { address: '', percent: '' }])}
            >
              <Plus size={16} />
              {t('Add recipient')}
            </button>
            <p>
              {Math.max(0, 100 - assigned)}
              {t('% of your remaining portion stays with you.')}
            </p>
            <details className='studio-technical'>
              <summary>{t('Campaign and room verification')}</summary>
              <label>
                {t('Campaign reference')}
                <input
                  className='field'
                  value={policy.campaign === zeroHash ? '' : policy.campaign}
                  placeholder='0x…'
                  onChange={event => setPolicy({ ...policy, campaign: (event.target.value || zeroHash) as Hash })}
                />
              </label>
              <p>{t('A shared reference groups contributions; it does not certify the cause or its use of funds.')}</p>
              <label>
                {t('Room authority address')}
                <input
                  className='field'
                  value={policy.roomAttestor === zeroAddress ? '' : policy.roomAttestor}
                  placeholder='0x…'
                  onChange={event => {
                    setAuthorityPrepared(false);
                    setPolicy({ ...policy, roomAttestor: (event.target.value || zeroAddress) as Address });
                  }}
                />
              </label>
              <p>{t('This authority verifies the host and room for shared tips. A track can inherit the authority saved for your profile gifts.')}</p>
            </details>
            <button className='primary-action' disabled={busy || authorityBusy || assigned > 100}>
              {busy ? t('Saving…') : t('Save contribution settings')}
            </button>
          </fieldset>
        </form>
      )}
      {message && <p role='status'>{t.known(message)}</p>}
    </section>
  );
}
