import { useLayoutEffect, useRef, useState } from 'react';
import { Download, Gift, ShieldCheck } from 'lucide-react';
import { useArtistMonthCopy } from '../../i18n/artistMonth';
import { type Offer } from './month';
import { cash, useOperation } from './controls';
import { dispatchDownload, listeners, pilotEnabled, switchListener, type Pilot } from './pilot';
import { CopyIdentity, CopyNumber, CopyTransfer, HolderOffer, TransferReceipts, listenerLabel } from './CopyTransfer';
import { useTransferCopy } from './transferCopy';
import { cancelTransfer, pendingTransfer, reviewIncoming, reviewOutgoing, type TransferTerms, type IncomingReview } from './transfers';
import {
  extend,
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
import { currentOffer, Payment, proofLabel, ProofTest, Sheet } from './EditionReview';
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

export function MyCopies({ state }: { state: Pilot }) {
  const t = useArtistMonthCopy();
  const transfer = useTransferCopy();
  const wallet = useRef<HTMLSelectElement>(null);
  const { run, status } = useOperation();
  const { book } = state;
  const [review, setReview] = useState<TransferTerms | IncomingReview>();
  const [error, setError] = useState('');
  const [perk, setPerk] = useState<{ offer: Offer; info: BenefitReview }>();
  const held = book.copies?.filter(c => c.holder === book.payer) ?? [];
  const incoming = book.copies?.filter(c => pendingTransfer(c)?.to === book.payer) ?? [];
  function inspect(copyId: string, id?: string) {
    try {
      setReview(id ? reviewIncoming(state, copyId, id) : reviewOutgoing(state, copyId));
      setError('');
    } catch {
      setError(t('This copy cannot be transferred.'));
    }
  }
  if (!book.copies?.length) return null;
  return (
    <section className='copy-collection'>
      <div className='month-line'>
        <h3>{t('My copies')}</h3>
        <label>
          {t('Test wallet')}
          <select
            ref={wallet}
            className='field'
            value={book.payer}
            onChange={e => {
              if (run(s => switchListener(s, e.target.value))) setError('');
            }}
          >
            {listeners.map(id => (
              <option key={id} value={id}>
                {listenerLabel(id)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <small>{t('Try a transfer, then switch to the recipient here.')}</small>
      {incoming.map(copy => {
        const name = state.offers.find(o => o.artist === copy.artist && o.runtime === copy.runtime)?.name;
        const pending = copy.pending!;
        return (
          <article className='incoming-copy' key={pending.id}>
            <strong>{transfer('Offer from {name}', { name: listenerLabel(pending.from) })}</strong>
            <div className='copy-label'>
              <CopyIdentity copy={copy} name={name ?? t('Currently unavailable')} />
              <button className='choice-action' aria-haspopup='dialog' onClick={() => inspect(copy.id, pending.id)}>
                {transfer('Review offer')}
              </button>
            </div>
          </article>
        );
      })}
      {!held.length && !incoming.length && <p>{t('No copies in this wallet.')}</p>}
      {error && <p role='alert'>{error}</p>}
      {held.map(copy => {
        const offer = state.offers.find(o => o.artist === copy.artist && o.runtime === copy.runtime);
        if (!offer)
          return (
            <p key={copy.id}>
              {copy.title} · {t('Currently unavailable')}
            </p>
          );
        const benefit = benefitReview(book, offer, copy.id);
        const pending = pendingTransfer(copy);
        return (
          <article className='copy-card' key={copy.id + copy.transfers}>
            <div className='copy-label'>
              <CopyIdentity copy={copy} name={offer.name} />
              {!pending && (
                <button className='choice-action choice-alternate' aria-haspopup='dialog' onClick={() => inspect(copy.id)}>
                  <Gift size={16} aria-hidden='true' />
                  {t('Transfer copy')}
                </button>
              )}
            </div>
            <small>
              {transfer(copy.transfers ? 'Received' : 'Purchased')} · {transfer('Version {number}', { number: copy.transfers })}
            </small>
            {pending && (
              <div className='month-line transfer-waiting'>
                <strong>{transfer('Offered to {name} · Still yours until accepted', { name: listenerLabel(pending.to) })}</strong>
                <button
                  className='choice-action choice-alternate'
                  onClick={() => {
                    if (run(s => cancelTransfer(s, copy.id, pending.id))) wallet.current?.focus({ preventScroll: true });
                  }}
                >
                  {transfer('Cancel offer')}
                </button>
              </div>
            )}
            {benefit && <HolderOffer benefit={benefit} show={() => setPerk({ offer, info: benefit })} />}
            {copy.songs.map(song => (
              <DownloadRow key={song.id} {...{ copy, song, state, offer }} />
            ))}
          </article>
        );
      })}
      <TransferReceipts book={book} />
      {review && <CopyTransfer review={review} wallet={wallet} book={book} close={() => setReview(undefined)} />}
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
      {!perk && status}
    </section>
  );
}
