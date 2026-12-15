import { useState } from 'react';
import { amount, cash, payOutstanding, periods, publish, shares, type Offer, type Release } from './month';
import { usePilot, type Pilot } from './pilot';
import { date, label, useOperation } from './controls';
import './month.css';
export function StudioRehearsal() {
  const state = usePilot();
  return (
    state && (
      <section className='artist-month'>
        <p className='eyebrow'>Studio · rehearsal only</p>
        <h3>Choose how people listen</h3>
        <p>These fictional releases are only visible in your rehearsal. No files are uploaded or payments requested.</p>
        {state.offers.map(o => (
          <Studio key={o.artist} offer={o} state={state} />
        ))}
      </section>
    )
  );
}

export function Studio({ offer, state }: { offer: Offer; state: Pilot }) {
  const [price, setPrice] = useState((offer.price / 100).toFixed(2));
  const { run, status } = useOperation();
  const orders = periods(state.book, offer).filter(o => o.status === 'active');
  return (
    <details>
      <summary>Studio · {offer.name}</summary>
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
          List my releases in the Libreville scene
        </span>
      </label>
      <p>All authorized listeners may host a live room. Guests need their own access for solo replay.</p>
      <label>
        Monthly price in CASH
        <input className='field' inputMode='decimal' value={price} onChange={e => setPrice(e.target.value)} />
      </label>
      <button
        className='secondary-action'
        onClick={() =>
          run(s => {
            const o = s.offers.find(item => item.artist === offer.artist)!;
            if (!amount(price)) throw Error('Enter a positive price with up to two decimals.');
            o.price = amount(price);
            o.revision++;
          }, 'New price applies to future confirmations only.')
        }
      >
        Set monthly price
      </button>
      <p>For a monthly release you can also set a separate purchase price. A buyer keeps access after their month ends, while the release stays active.</p>
      <p>Monthly agreement · 75% recording / 25% composition. No platform fee.</p>
      {offer.releases.map(r => (
        <ReleaseForm key={r.id} offer={offer} release={r} />
      ))}
      {state.book.purchases.some(p => p.artist === offer.artist && p.runtime === offer.runtime) && <h4>Single purchases</h4>}
      {state.book.purchases
        .filter(p => p.artist === offer.artist && p.runtime === offer.runtime)
        .map(p => (
          <p key={p.release}>
            {offer.releases.find(r => r.id === p.release)?.title} · {cash(p.price)} to {p.recipient}
          </p>
        ))}
      <h4>Subscription statements</h4>
      {!orders.length && <p>No settled months yet.</p>}
      {orders.map(o => (
        <div key={o.id}>
          <p>
            {date(o.start)} · Gross {cash(o.price)} · Fees 0 · Net {cash(o.price)}
          </p>
          {(['recording', 'work'] as const).map(part => {
            const paid = part === 'recording' ? o.paidRecording : o.paidWork;
            const due = shares(o)[part];
            return (
              <div key={part} className='month-line'>
                <span>
                  {part === 'recording' ? 'Recording' : 'Composition'} · {cash(due)} due · {cash(paid)} paid
                </span>
                {due > paid && (
                  <button className='secondary-action' onClick={() => run(s => payOutstanding(s.book.orders.find(order => order.id === o.id)!, part))}>
                    Simulate payout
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
  const { run, status } = useOperation();
  const [draft, set] = useState(release);
  const [sell, setSell] = useState(release.price > 0);
  const [price, setPrice] = useState((release.price / 100).toFixed(2));
  return (
    <details>
      <summary>
        {release.title} · {release.active ? label[release.mode] : 'Draft / withdrawn'}
      </summary>
      <label>
        Who can listen
        <select className='field' value={draft.mode} onChange={e => set({ ...draft, mode: e.target.value as Release['mode'] })}>
          {Object.entries(label).map(([v, name]) => (
            <option key={v} value={v}>
              {name}
            </option>
          ))}
        </select>
      </label>
      {draft.mode === 'subscription' && (
        <label>
          <span>
            <input type='checkbox' checked={sell} onChange={e => setSell(e.target.checked)} /> Also sell this track separately
          </span>
        </label>
      )}
      {(draft.mode === 'classic' || (draft.mode === 'subscription' && sell)) && (
        <label>
          Single price in CASH
          <input className='field' inputMode='decimal' value={price} onChange={e => setPrice(e.target.value)} />
        </label>
      )}
      {draft.mode === 'human-free' && (
        <label>
          Verification
          <select className='field' value={draft.level} onChange={e => set({ ...draft, level: e.target.value === '1' ? 1 : 2 })}>
            <option value='1'>Basic</option>
            <option value='2'>Extended</option>
          </select>
        </label>
      )}
      <button
        className='primary-action'
        onClick={() =>
          run((s, t) => {
            const selling = draft.mode === 'classic' || (draft.mode === 'subscription' && sell);
            if (selling && !amount(price)) throw Error('Enter a single purchase price.');
            publish(s.book, s.offers.find(item => item.artist === offer.artist)!, { ...draft, price: selling ? amount(price) : 0, active: true }, t);
          }, 'Available in the rehearsal catalog.')
        }
      >
        {release.active ? 'Save terms' : 'Publish demo release'}
      </button>
      {release.active && (
        <button
          className='secondary-action'
          onClick={() =>
            run((s, t) => publish(s.book, s.offers.find(item => item.artist === offer.artist)!, { ...release, active: false }, t), 'Release unavailable.')
          }
        >
          Withdraw
        </button>
      )}
      {status}
    </details>
  );
}
