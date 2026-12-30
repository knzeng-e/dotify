import { useId, useLayoutEffect, useRef, useState } from 'react';
import { BadgeCheck, Download, Gift, ShieldCheck } from 'lucide-react';
import { useArtistMonthCopy } from '../../i18n/artistMonth';
import { type Offer } from './month';
import { cash, useOperation } from './controls';
import { artistPortrait, dispatchDownload, listeners, pilotEnabled, switchListener, type Pilot } from './pilot';
import {
  extend,
  handOver,
  hasProof,
  benefitReview,
  redeemBenefit,
  type BenefitReview,
  copyConditions,
  remaining,
  reviewDownload,
  reviewExtension,
  type CopyTrack,
  type EditionCopy
} from './editions';
import { currentOffer, Payment, proofLabel, ProofTest, Sheet, tierName } from './EditionReview';
import { readTestTone } from './testTone';

const saveTimeoutMs = 10000;

function DownloadRow({ song, copy, state, offer }: { song: CopyTrack; copy: EditionCopy; state: Pilot; offer: Offer }) {
  const t = useArtistMonthCopy();
  const { run, status } = useOperation();
  const { book } = state;
  const [download, setDownload] = useState<ReturnType<typeof reviewDownload>>();
  const [extension, setExtension] = useState<ReturnType<typeof reviewExtension>>();
  const [verify, setVerify] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<Exclude<ReturnType<typeof dispatchDownload>, 'started'>>();
  const request = useRef<AbortController>();
  const balance = useRef<HTMLSpanElement>(null);
  const { active, proof: needed } = copyConditions(offer, song);
  const left = remaining(song);
  const canVerify = needed === 1 || needed === 2;
  useLayoutEffect(() => () => request.current?.abort(), []);
  const closeDownload = () => {
    request.current?.abort();
    request.current = undefined;
    setBusy(false);
    setDownload(undefined);
  };
  const save = async () => {
    if (!pilotEnabled || request.current || !download || failure === 'uncertain') return;
    const controller = new AbortController();
    request.current = controller;
    const deadline = Date.now() + saveTimeoutMs;
    const timer = window.setTimeout(() => {
      controller.abort();
      if (request.current === controller) {
        request.current = undefined;
        setFailure('unavailable');
        setBusy(false);
      }
    }, saveTimeoutMs);
    controller.signal.addEventListener('abort', () => window.clearTimeout(timer), { once: true });
    setBusy(true);
    setFailure(undefined);
    let url: string | undefined;
    try {
      const sample = await readTestTone(controller.signal);
      controller.signal.throwIfAborted();
      if (Date.now() >= deadline) throw Error();
      const link = document.createElement('a');
      url = URL.createObjectURL(sample);
      if (!url.startsWith('blob:')) throw Error();
      link.href = url;
      link.download = 'Dotify-demo-' + song.id.slice(-5) + '.mp3';
      const result = dispatchDownload(offer, download, () => {
        controller.signal.throwIfAborted();
        if (Date.now() >= deadline) throw Error();
        link.click();
      });
      if (result === 'started') {
        window.setTimeout(() => URL.revokeObjectURL(link.href), 30000);
        url = undefined;
        setDownload(undefined);
      } else setFailure(result);
    } catch {
      if (!controller.signal.aborted) setFailure('unavailable');
    } finally {
      if (url) URL.revokeObjectURL(url);
      window.clearTimeout(timer);
      if (request.current === controller && !controller.signal.aborted) {
        request.current = undefined;
        setBusy(false);
      }
    }
  };
  return (
    <div className='copy-row'>
      <div>
        <b>{song.title}</b>
        <span className='slots' ref={balance} tabIndex={-1} aria-live='polite' aria-atomic='true'>
          <span aria-hidden='true'>
            {[1, 2, 3, 4].map(n => (
              <i key={n} data-left={n <= left} />
            ))}
          </span>
          {t('{left} of 4 downloads left', { left })}
        </span>
        {!left && <small>{t('The copy remains yours, along with any holder offers.')}</small>}
      </div>
      {!active ? (
        <small>{t('Currently unavailable')}</small>
      ) : canVerify && !hasProof(book, needed) ? (
        <button className='choice-action choice-alternate' aria-haspopup='dialog' onClick={() => setVerify(true)}>
          <ShieldCheck size={17} aria-hidden='true' />
          {t('Verify for {track}', { track: song.title })}
        </button>
      ) : left > 0 ? (
        <button
          className='secondary-action'
          aria-haspopup='dialog'
          aria-label={t('Download {track}', { track: song.title })}
          onClick={() => {
            if (failure !== 'uncertain') setFailure(undefined);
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
        <Sheet title={t('Download {track}', { track: song.title })} fallbackFocus={balance} close={closeDownload}>
          <CopyNumber id={download.copyId} />
          {failure === 'uncertain' ? (
            <p role='alert'>{t('Download count uncertain. Reload to check before trying again.')}</p>
          ) : (
            <>
              <p>{t('This saves a test tone and uses one download.')}</p>
              <strong>{t('After this download · {left} of 4', { left: download.left - 1 })}</strong>
              {failure && <p role='alert'>{t(failure === 'storage' ? 'Couldn’t save the count. No file was sent.' : 'Download unavailable.')}</p>}
              <button className='choice-action' disabled={busy} onClick={() => void save()} aria-live='polite'>
                {t(busy ? 'Preparing the file…' : 'Save test file')}
              </button>
            </>
          )}
        </Sheet>
      ) : extension ? (
        <Sheet title={t('Add 4 downloads')} fallbackFocus={balance} close={() => setExtension(undefined)}>
          <div>
            <strong>
              {song.title} · {offer.name}
            </strong>
            <CopyNumber id={extension.copyId} />
          </div>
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

function CopyNumber({ id }: { id: string }) {
  const t = useArtistMonthCopy();
  return (
    <span className='copy-number'>
      <BadgeCheck size={16} aria-hidden='true' /> {t('Copy {id}', { id: id.slice(-8) })}
    </span>
  );
}

function CopyIdentity({ copy, offer }: { copy: EditionCopy; offer: Offer }) {
  const t = useArtistMonthCopy();
  return (
    <>
      <img alt='' src={artistPortrait(copy.artist)} />
      <div>
        <small>
          {offer.name} · {t(copy.kind === 'album' ? 'Album' : 'Track')}
        </small>
        <h4>{copy.title}</h4>
        <CopyNumber id={copy.id} />
      </div>
    </>
  );
}

function HolderOffer({ benefit, show }: { benefit: BenefitReview; show?: () => void }) {
  const t = useArtistMonthCopy();
  const terms = benefit.used
    ? t('Entry already used')
    : benefit.key
      ? t('Once per copy for this event')
      : t(show ? 'While you hold the copy' : 'Follows the copy');
  return (
    <div className='holder-offer'>
      <BadgeCheck size={17} aria-hidden='true' />
      <span>
        {benefit.text}
        <small>{terms}</small>
      </span>
      {show && !benefit.used && (
        <button type='button' className='secondary-action compact-action' aria-haspopup='dialog' onClick={show}>
          {t('Show copy')}
        </button>
      )}
    </div>
  );
}

export function MyCopies({ state }: { state: Pilot }) {
  const t = useArtistMonthCopy();
  const balanceId = useId();
  const wallet = useRef<HTMLSelectElement>(null);
  const { run, status } = useOperation();
  const { book } = state;
  const [gift, setGift] = useState<{ copy: EditionCopy; revision: number }>();
  const [perk, setPerk] = useState<{ offer: Offer; info: BenefitReview }>();
  const [to, setTo] = useState('');
  const label = (id: string) => (id === listeners[0] ? t('First listener') : id);
  const held = book.copies?.filter(c => c.holder === book.payer) ?? [];
  const giftOffer = gift && state.offers.find(o => o.artist === gift.copy.artist && o.runtime === gift.copy.runtime);
  const giftBenefit = gift && giftOffer && benefitReview(book, giftOffer, gift.copy.id);
  const giftSongs = gift && giftOffer ? gift.copy.songs.map(song => ({ song, ...copyConditions(giftOffer, song) })) : [];
  if (!book.copies?.length) return null;
  return (
    <section className='copy-collection'>
      <div className='month-line'>
        <h3>{t('My copies')}</h3>
        <label>
          {t('Test wallet')}
          <select ref={wallet} className='field' value={book.payer} onChange={e => run(s => switchListener(s, e.target.value))}>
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
        const benefit = benefitReview(book, offer, copy.id);
        return (
          <article className='copy-card' key={copy.id + copy.transfers}>
            <div className='copy-label'>
              <CopyIdentity copy={copy} offer={offer} />
              <button
                className='choice-action choice-alternate'
                aria-haspopup='dialog'
                onClick={() => {
                  setTo(listeners.find(id => id !== book.payer)!);
                  setGift({ copy: structuredClone(copy), revision: offer.revision });
                }}
              >
                <Gift size={16} aria-hidden='true' />
                {t('Transfer copy')}
              </button>
            </div>
            {benefit && <HolderOffer benefit={benefit} show={() => setPerk({ offer, info: benefit })} />}
            {copy.songs.map(song => (
              <DownloadRow key={song.id} {...{ copy, song, state, offer }} />
            ))}
          </article>
        );
      })}
      {perk && (
        <Sheet title={t('Show copy')} close={() => setPerk(undefined)}>
          <div>
            <strong>{perk.info.text}</strong>
            <CopyNumber id={perk.info.copyId} />
          </div>
          <p>{perk.info.key ? t('One entry. A transfer won’t bring it back.') : t('The offer follows the copy while the artist keeps it open.')}</p>
          <small>{t('Your balance and downloads stay the same.')}</small>
          {status}
          <button
            type='button'
            className='choice-action'
            onClick={() => {
              if (
                run(
                  s => redeemBenefit(s.book, currentOffer(s, perk.offer), perk.info),
                  perk.info.key ? 'Entry confirmed in this rehearsal.' : 'Holder confirmed in this rehearsal.'
                )
              )
                setPerk(undefined);
            }}
          >
            {perk.info.key ? t('Use this entry') : t('Check holder')}
          </button>
        </Sheet>
      )}
      {gift && giftOffer ? (
        <Sheet title={t('Transfer copy')} fallbackFocus={wallet} close={() => setGift(undefined)}>
          <div className='copy-label'>
            <CopyIdentity copy={gift.copy} offer={giftOffer} />
          </div>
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
          <div>
            <h4 className='copy-balance-title' id={balanceId}>
              {t('Downloads left')}
            </h4>
            <dl className='choice-receipt copy-balance' aria-labelledby={balanceId}>
              {giftSongs.map(({ song, active, proof }) => (
                <div key={song.id} data-active={active}>
                  <dt>{song.title}</dt>
                  <dd>
                    {remaining(song)} / 4 {proof ? <span className='copy-proof'>· {tierName(t, proof)}</span> : ''}
                    {!active && ' · ' + t('Currently unavailable')}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
          {giftSongs.some(s => s.proof > 0) && <p>{t('The recipient must provide their own proof.')}</p>}
          {giftBenefit && <HolderOffer benefit={giftBenefit} />}
          <p>{t('Files you saved stay on your device. Remaining downloads and available offers move to the recipient.')}</p>
          <p>{t('You keep any separate subscription or other copy.')}</p>
          {status}
          <button
            className='choice-action'
            onClick={() => {
              if (
                run(s => {
                  if (currentOffer(s, giftOffer).revision !== gift.revision) throw Error('Review the current edition again.');
                  handOver(s.book, gift.copy, to);
                }, 'Transfer confirmed in this rehearsal.')
              )
                setGift(undefined);
            }}
          >
            {t('Confirm transfer to {name}', { name: label(to) })}
          </button>
        </Sheet>
      ) : (
        !perk && status
      )}
    </section>
  );
}
