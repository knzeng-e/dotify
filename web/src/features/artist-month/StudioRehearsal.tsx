import { useStudioCopy } from '../../i18n/studio';
import { useState } from 'react';
import { Dialog } from '../../components/Dialog';
import { amount, cash, payOutstanding, periods, publish, shares, type Offer, type Release } from './month';
import { usePilot, type Pilot } from './pilot';
import { date, label, useOperation } from './controls';
import './month.css';
export function StudioRehearsal() {
  const t = useStudioCopy();
  const state = usePilot();
  return (
    state && (
      <section className='artist-month'>
        <p className='eyebrow'>{t('Studio · rehearsal only')}</p>
        <h3>{t('Choose how people listen')}</h3>
        <p>{t('These fictional tracks are only visible in your rehearsal. No files are uploaded or payments requested.')}</p>
        {state.offers.map(o => (
          <Studio key={o.artist} offer={o} state={state} />
        ))}
      </section>
    )
  );
}

export function Studio({ offer, state }: { offer: Offer; state: Pilot }) {
  const t = useStudioCopy();
  const [price, setPrice] = useState((offer.price / 100).toFixed(2));
  const { run, status } = useOperation();
  const orders = periods(state.book, offer).filter(o => o.status === 'active');
  return (
    <details className='month-studio'>
      <summary>
        {t('Studio ·')} {offer.name}
      </summary>
      <label>
        <span>
          <input
            type='checkbox'
            checked={!!offer.publicScene}
            onChange={event => {
              const listed = event.target.checked;
              run(s => {
                s.offers.find(item => item.artist === offer.artist)!.publicScene = listed ? 'Libreville' : undefined;
              });
            }}
          />{' '}
          {t('List my tracks in the Libreville scene')}
        </span>
      </label>
      <p>{t('All authorized listeners may host a live room. Guests need their own access for solo replay.')}</p>
      <div className='price-editor'>
        <label>
          {t('Monthly price in CASH')}
          <input className='field' autoComplete='off' inputMode='decimal' value={price} onChange={e => setPrice(e.target.value)} />
        </label>
        <button
          className='secondary-action'
          onClick={() =>
            run(s => {
              const o = s.offers.find(item => item.artist === offer.artist)!;
              if (!amount(price)) throw Error(t('Enter a positive price with up to two decimals.'));
              o.price = amount(price);
              o.revision++;
            }, t('New price applies to future confirmations only.'))
          }
        >
          {t('Set monthly price')}
        </button>
      </div>
      <p>
        {t(
          'For a track included in a subscription you can also set a separate purchase price. Buyers keep access after their month ends while the track stays active.'
        )}
      </p>
      <p>{t('Monthly agreement · 75% recording / 25% composition. No platform fee.')}</p>
      {offer.releases.map(r => (
        <ReleaseForm key={r.id} offer={offer} release={r} />
      ))}
      {state.book.purchases.some(p => p.artist === offer.artist && p.runtime === offer.runtime) && <h4>{t('Single purchases')}</h4>}
      {state.book.purchases
        .filter(p => p.artist === offer.artist && p.runtime === offer.runtime)
        .map(p => (
          <p key={p.release}>
            {offer.releases.find(r => r.id === p.release)?.title} · {cash(p.price)} {t('to')} {p.recipient}
          </p>
        ))}
      <h4>{t('Subscription statements')}</h4>
      {!orders.length && <p>{t('No settled months yet.')}</p>}
      {orders.map(o => (
        <div key={o.id}>
          <p>
            {date(o.start)} {t('· Gross')} {cash(o.price)} {t('· Fees 0 · Net')} {cash(o.price)}
          </p>
          {(['recording', 'work'] as const).map(part => {
            const paid = part === 'recording' ? o.paidRecording : o.paidWork;
            const due = shares(o)[part];
            return (
              <div key={part} className='month-line'>
                <span>
                  {part === 'recording' ? t('Recording') : t('Composition')} · {cash(due)} {t('due ·')} {cash(paid)} {t('paid')}
                </span>
                {due > paid && (
                  <button className='secondary-action' onClick={() => run(s => payOutstanding(s.book.orders.find(order => order.id === o.id)!, part))}>
                    {t('Simulate payout')}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      ))}
      {status}
    </details>
  );
}
function ReleaseForm({ offer, release }: { offer: Offer; release: Release }) {
  const t = useStudioCopy();
  const { run, status } = useOperation();
  const [draft, set] = useState(release);
  const [withdrawing, setWithdrawing] = useState(false);
  const [sell, setSell] = useState(release.price > 0);
  const [price, setPrice] = useState((release.price / 100).toFixed(2));
  return (
    <details className='release-terms'>
      <summary>
        <strong>{release.title}</strong>
        <span>
          {release.active ? t.known(label[release.mode]) : t('Draft / withdrawn')}
          {release.active &&
            release.price > 0 &&
            (release.mode === 'subscription' || release.mode === 'classic') &&
            (release.mode === 'subscription' ? ' or ' : ' · ') + cash(release.price)}
        </span>
      </summary>
      <label>
        {t('Who can listen')}
        <select className='field' value={draft.mode} onChange={e => set({ ...draft, mode: e.target.value as Release['mode'] })}>
          {Object.entries(label).map(([v, name]) => (
            <option key={v} value={v}>
              {t.known(name)}
            </option>
          ))}
        </select>
      </label>
      {draft.mode === 'subscription' && (
        <label>
          <span>
            <input type='checkbox' checked={sell} onChange={e => setSell(e.target.checked)} /> {t('Also sell this track separately')}
          </span>
        </label>
      )}
      {(draft.mode === 'classic' || (draft.mode === 'subscription' && sell)) && (
        <label>
          {t('Single price in CASH')}
          <input className='field' autoComplete='off' inputMode='decimal' value={price} onChange={e => setPrice(e.target.value)} />
        </label>
      )}
      {draft.mode === 'human-free' && (
        <label>
          {t('Verification')}
          <select className='field' value={draft.level} onChange={e => set({ ...draft, level: e.target.value === '1' ? 1 : 2 })}>
            <option value='1'>{t('Basic')}</option>
            <option value='2'>{t('Extended')}</option>
          </select>
        </label>
      )}
      <button
        className='primary-action'
        onClick={() =>
          run((s, now) => {
            const selling = draft.mode === 'classic' || (draft.mode === 'subscription' && sell);
            if (selling && !amount(price)) throw Error(t('Enter a single purchase price.'));
            publish(s.book, s.offers.find(item => item.artist === offer.artist)!, { ...draft, price: selling ? amount(price) : 0, active: true }, now);
          }, t('Available in the rehearsal catalog.'))
        }
      >
        {release.active ? t('Save terms') : t('Publish demo track')}
      </button>
      {release.active && (
        <button className='secondary-action' aria-haspopup='dialog' onClick={() => setWithdrawing(true)}>
          {t('Withdraw')}
        </button>
      )}
      {withdrawing && (
        <Dialog labelledBy='withdraw-title' size='compact' className='listening-review' onClose={() => setWithdrawing(false)}>
          <h3 id='withdraw-title'>
            {t('Withdraw')} {release.title}?
          </h3>
          <p>{t('Listeners will lose access to this rehearsal track, including in rooms and paid selections.')}</p>
          <button className='secondary-action' onClick={() => setWithdrawing(false)}>
            {t('Cancel')}
          </button>
          <button
            className='choice-action'
            onClick={() => {
              if (
                run(
                  (s, now) => publish(s.book, s.offers.find(item => item.artist === offer.artist)!, { ...release, active: false }, now),
                  t('Track unavailable.')
                )
              )
                setWithdrawing(false);
            }}
          >
            {t('Confirm withdrawal')}
          </button>
          {status}
        </Dialog>
      )}
      {!withdrawing && status}
    </details>
  );
}
