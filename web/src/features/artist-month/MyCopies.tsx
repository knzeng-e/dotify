import { useState } from 'react';
import { BadgeCheck, Download, Gift, ShieldCheck } from 'lucide-react';
import { useArtistMonthCopy } from '../../i18n/artistMonth';
import { cash, type Offer } from './month';
import { useOperation } from './controls';
import { artistPortrait, listeners, pilotEnabled, switchListener, type Pilot } from './pilot';
import {
  authorizeDownload,
  extend,
  handOver,
  hasProof,
  holderOffer,
  proofFor,
  remaining,
  reviewDownload,
  reviewExtension,
  type CopyTrack,
  type EditionCopy
} from './editions';
import { currentOffer, Payment, proofLabel, ProofTest, Sheet, tierName } from './EditionReview';

function DownloadRow({ song, copy, state, offer }: { song: CopyTrack; copy: EditionCopy; state: Pilot; offer: Offer }) {
  const t = useArtistMonthCopy();
  const { run, status } = useOperation();
  const { book } = state;
  const [download, setDownload] = useState<ReturnType<typeof reviewDownload>>();
  const [extension, setExtension] = useState<ReturnType<typeof reviewExtension>>();
  const [verify, setVerify] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const release = offer.releases.find(r => r.id === song.id);
  const needed = release ? Math.max(song.proof, proofFor(release)) : song.proof;
  const left = remaining(song);
  const canVerify = (needed === 1 || needed === 2) && (left > 0 || !!offer.extensionPrice);
  const save = async () => {
    if (!pilotEnabled || busy || !download) return;
    setBusy(true);
    setFailed(false);
    try {
      // Only the existing local test tone. A mock receipt can never fetch a catalog asset.
      const response = await fetch('/e2e/fixtures/continuity-tone.mp3', { redirect: 'error' });
      if (!response.ok || !response.headers.get('content-type')?.startsWith('audio/')) throw Error();
      const sample = await response.blob();
      if (!sample.size) throw Error();
      if (run(s => authorizeDownload(s.book, currentOffer(s, offer), download))) {
        const link = document.createElement('a');
        link.href = URL.createObjectURL(sample);
        link.download = 'Dotify-demo-' + song.id.slice(-5) + '.mp3';
        link.click();
        window.setTimeout(() => URL.revokeObjectURL(link.href), 30000);
        setDownload(undefined);
      }
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className='copy-row'>
      <div>
        <b>{song.title}</b>
        <span className='slots' aria-live='polite' aria-atomic='true'>
          <span aria-hidden='true'>
            {[1, 2, 3, 4].map(n => (
              <i key={n} data-left={n <= left} />
            ))}
          </span>
          {t('{left} of 4 downloads left', { left })}
        </span>
        {!left && <small>{t('The copy remains yours, along with any holder offers.')}</small>}
      </div>
      {!release?.active ? (
        <small>{t('Currently unavailable')}</small>
      ) : canVerify && !hasProof(book, needed) ? (
        <button className='choice-action choice-alternate' onClick={() => setVerify(true)}>
          <ShieldCheck size={17} aria-hidden='true' />
          {t('Verify for {track}', { track: song.title })}
        </button>
      ) : left > 0 ? (
        <button
          className='secondary-action'
          aria-haspopup='dialog'
          aria-label={t('Download {track}', { track: song.title })}
          onClick={() => {
            setFailed(false);
            setDownload(reviewDownload(book, offer, copy.id, song.id));
          }}
        >
          <Download size={18} aria-hidden='true' />
        </button>
      ) : (
        !!offer.extensionPrice && (
          <button
            className='choice-action choice-alternate'
            aria-haspopup='dialog'
            aria-label={t('Extend {track} · {amount}', { track: song.title, amount: cash(offer.extensionPrice) })}
            onClick={() => setExtension(reviewExtension(book, offer, copy.id, song.id))}
          >
            {t('Recharge · {amount}', { amount: cash(offer.extensionPrice) })}
          </button>
        )
      )}
      {verify && canVerify && (
        <Sheet title={song.title} close={() => setVerify(false)}>
          <p>{proofLabel(t, needed)}</p>
          <p>{t('Proof is personal. It never travels with the copy.')}</p>
          <ProofTest level={needed} onDone={() => setVerify(false)} />
        </Sheet>
      )}
      {download ? (
        <Sheet
          title={t('Download {track}', { track: song.title })}
          close={() => {
            if (!busy) setDownload(undefined);
          }}
        >
          <p>{t('This saves a test tone and uses one download.')}</p>
          <strong>{t('After this download · {left} of 4', { left: download.left - 1 })}</strong>
          {status}
          {failed && <p role='alert'>{t('Download unavailable.')}</p>}
          <button className='choice-action' disabled={busy} onClick={() => void save()}>
            {t('Save test file')}
          </button>
        </Sheet>
      ) : extension ? (
        <Sheet title={t('Add 4 downloads')} close={() => setExtension(undefined)}>
          <strong>
            {song.title} · {offer.name}
          </strong>
          <p>{t('Only this track on this copy is topped up.')}</p>
          {status}
          <Payment
            book={book}
            price={extension.price}
            recipient={extension.recipient}
            extension
            confirm={() => {
              if (run(s => extend(s.book, currentOffer(s, offer), extension))) setExtension(undefined);
            }}
          />
        </Sheet>
      ) : (
        status
      )}
    </div>
  );
}

export function MyCopies({ state }: { state: Pilot }) {
  const t = useArtistMonthCopy();
  const { run, status } = useOperation();
  const { book } = state;
  const [gift, setGift] = useState<EditionCopy>();
  const [to, setTo] = useState('');
  const label = (id: string) => (id === listeners[0] ? t('First listener') : id);
  const held = book.copies?.filter(c => c.holder === book.payer) ?? [];
  if (!book.copies?.length) return null;
  return (
    <section className='copy-collection'>
      <div className='month-line'>
        <h3>{t('My copies')}</h3>
        <label>
          {t('Test wallet')}
          <select className='field' value={book.payer} onChange={e => run(s => switchListener(s, e.target.value))}>
            {listeners.map(id => (
              <option key={id} value={id}>
                {label(id)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <small>{t('Try a transfer, then switch to the recipient here.')}</small>
      {held.length === 0 && <p>{t('No copies in this wallet.')}</p>}
      {held.map(copy => {
        const offer = state.offers.find(o => o.artist === copy.artist && o.runtime === copy.runtime);
        if (!offer)
          return (
            <p key={copy.id}>
              {copy.title} · {t('Currently unavailable')}
            </p>
          );
        const benefit = holderOffer(book, offer, copy.id);
        return (
          <article className='copy-card' key={copy.id + copy.transfers}>
            <div className='copy-label'>
              <img alt='' src={artistPortrait(copy.artist)} />
              <div>
                <small>
                  {offer.name} · {t(copy.kind === 'album' ? 'Album' : 'Track')}
                </small>
                <h4>{copy.title}</h4>
                <span>
                  <BadgeCheck size={16} aria-hidden='true' /> {t('Copy {id}', { id: copy.id.slice(-8) })}
                </span>
              </div>
              <button
                className='choice-action choice-alternate'
                aria-haspopup='dialog'
                onClick={() => {
                  setTo(listeners.find(id => id !== book.payer)!);
                  setGift(structuredClone(copy));
                }}
              >
                <Gift size={16} aria-hidden='true' />
                {t('Transfer copy')}
              </button>
            </div>
            {benefit && (
              <p className='holder-offer'>
                <BadgeCheck size={17} aria-hidden='true' />
                {benefit}
              </p>
            )}
            {copy.songs.map(song => (
              <DownloadRow key={song.id} {...{ copy, song, state, offer }} />
            ))}
          </article>
        );
      })}
      {gift ? (
        <Sheet title={t('Transfer copy')} close={() => setGift(undefined)}>
          <strong>{gift.title}</strong>
          <label>
            {t('Recipient')}
            <select className='field' value={to} onChange={e => setTo(e.target.value)}>
              {listeners
                .filter(id => id !== book.payer)
                .map(id => (
                  <option key={id} value={id}>
                    {label(id)}
                  </option>
                ))}
            </select>
          </label>
          <dl className='choice-receipt' aria-label={t('Copy balance')}>
            {gift.songs.map(s => (
              <div key={s.id}>
                <dt>{s.title}</dt>
                <dd>
                  {remaining(s)} / 4 {s.proof ? ' · ' + tierName(t, s.proof) : ''}
                </dd>
              </div>
            ))}
          </dl>
          {gift.songs.some(s => s.proof > 0) && <p>{t('The recipient must provide their own proof.')}</p>}
          <p>{t('Files you saved stay on your device. Future downloads and holder offers move to the recipient.')}</p>
          <p>{t('You keep any separate subscription or other copy.')}</p>
          {status}
          <button
            className='choice-action'
            onClick={() => {
              if (run(s => handOver(s.book, gift, to), 'Transfer confirmed in this rehearsal.')) setGift(undefined);
            }}
          >
            {t('Confirm transfer to {name}', { name: label(to) })}
          </button>
        </Sheet>
      ) : (
        status
      )}
    </section>
  );
}
