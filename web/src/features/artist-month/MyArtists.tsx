import { useState } from 'react';
import { ArrowDownLeft, ArrowUpRight } from 'lucide-react';
import { Dialog } from '../../components/Dialog';
import { activate, amount, cash, fund, periods, reconcile, reserve, supportDevelopment } from './month';
import { pilotNow, usePilot, type Pilot } from './pilot';
import { date, toggle, useOperation } from './controls';
import { Studio } from './StudioRehearsal';
import './month.css';
type Visit = (name: string, trackId: string) => void;

export function SceneDirectory({ open }: { open: Visit }) {
  const state = usePilot();
  const [browse, setBrowse] = useState(false);
  const listings = state?.offers.filter(o => o.publicScene === 'Libreville' && o.releases.some(r => r.active)) ?? [];
  return (
    <section className='artist-month'>
      <div className='month-line'>
        <div>
          <h3>Explore a scene</h3>
          <p>Artist listings · rehearsal only. No location needed.</p>
        </div>
        <button type='button' className='secondary-action' aria-expanded={browse} onClick={() => setBrowse(!browse)}>
          Libreville
        </button>
      </div>
      {browse &&
        (listings.length ? (
          listings.map(o => {
            const tracks = o.releases.filter(r => r.active);
            return (
              <div key={o.artist} className='month-line'>
                <button className='secondary-action' onClick={() => open(o.name, o.runtime + ':' + tracks[0].id)}>
                  Discover {o.name}
                </button>
                <span>{tracks.map(r => r.title).join(' · ')}</span>
              </div>
            );
          })
        ) : (
          <p>No public listings here yet.</p>
        ))}
    </section>
  );
}

function DevelopmentSupport({ state }: { state: Pilot }) {
  const [value, setValue] = useState('1');
  const [review, setReview] = useState(0);
  const { run, status } = useOperation();
  return (
    <details>
      <summary>Support development</summary>
      <p>Optional donation to the Dotify maintainer · simulation only. This grants no listening rights.</p>
      <label>
        Amount in CASH
        <input className='field' inputMode='decimal' value={value} onChange={e => setValue(e.target.value)} />
      </label>
      <button className='secondary-action' disabled={!amount(value)} onClick={() => setReview(amount(value))}>
        Review donation
      </button>
      {review > 0 && (
        <Dialog labelledBy='donation-review' size='compact' onClose={() => setReview(0)}>
          <div className='artist-month'>
            <h3 id='donation-review'>Support development</h3>
            <p>{cash(review)} from the main purse to the simulated Dotify maintainer. Listening credit stays unchanged.</p>
            <button
              className='primary-action'
              onClick={() => {
                if (run(s => supportDevelopment(s.book, review), 'Simulated donation recorded.')) setReview(0);
              }}
            >
              Confirm simulated donation
            </button>
            <button className='secondary-action' onClick={() => setReview(0)}>
              Cancel
            </button>
            {status}
          </div>
        </Dialog>
      )}
      {!review && status}
      {!!state.book.developmentSupport && <p>Total contributions · {cash(state.book.developmentSupport)}</p>}
    </details>
  );
}

export function MyArtists({ open }: { open: Visit }) {
  const state = usePilot();
  const { run, status } = useOperation();
  const [value, setValue] = useState('5');
  if (!state) return null;
  const { book, offers } = state;
  const now = pilotNow();
  const f = book.funding;
  const active = offers.filter(o => periods(book, o).some(p => p.status === 'active' && p.end > now && p.start <= now));
  const renewable = active.filter(o => {
    const latest = periods(book, o).slice(-1)[0];
    return latest?.status === 'active' && latest.start <= now && o.releases.some(r => r.active && r.mode === 'subscription');
  });
  const total = renewable.reduce((a, o) => a + o.price, 0);
  return (
    <section className='artist-month'>
      <p className='eyebrow'>Product rehearsal · fictional accounts and funds</p>
      <div className='month-line'>
        <h3>Listening credit</h3>
        <strong>{cash(book.credit)}</strong>
      </div>
      <p>Main purse · {cash(book.main)}. Move unused credit back at any time. No automatic transfers.</p>
      <div className='month-line'>
        <label>
          CASH
          <input className='field' value={value} inputMode='decimal' onChange={e => setValue(e.target.value)} />
        </label>
        <button className='primary-action' onClick={() => run(s => reserve(s.book, amount(value)), 'Credit reserved. No artist was paid.')}>
          <ArrowDownLeft />
          Reserve credit
        </button>
        <button className='secondary-action' onClick={() => run(s => reserve(s.book, -amount(value)), 'Returned to your main purse.')}>
          <ArrowUpRight />
          Return credit
        </button>
      </div>
      <details>
        <summary>Mobile Money · Gabon simulation</summary>
        {f?.state === 'quoted' && <p>3,000 XAF + 100 XAF fee · Total 3,100 XAF for 5 CASH. Fictional quote valid until {date(f.expires)}.</p>}
        {f?.state === 'pending' && <p>Waiting for confirmation. You can reopen this tab to check.</p>}
        {f?.state === 'credited' && <p>5 CASH received in your main purse.</p>}
        {f?.state !== 'pending' && (
          <button className='secondary-action' onClick={() => run((s, t) => fund(s.book, crypto.randomUUID(), 'quote', t))}>
            Get quote
          </button>
        )}
        {f && f.state !== 'credited' && (
          <button className='primary-action' onClick={() => run((s, t) => fund(s.book, f.id, f.state === 'pending' ? 'check' : 'confirm', t))}>
            {f.state === 'pending' ? 'Check top-up' : 'Confirm simulated top-up'}
          </button>
        )}
      </details>
      {status}
      <h3>My artists</h3>
      {book.orders
        .filter(o => o.status !== 'refunded')
        .map(o => (
          <p key={o.id}>
            {o.recipient} · {cash(o.price)} ·{' '}
            {o.status === 'active' ? date(o.start) + ' – ' + date(o.end) : o.status === 'received' ? 'Received · awaiting access' : 'Held · awaiting payment'}
          </p>
        ))}
      {book.purchases.map(p => {
        const artist = offers.find(o => o.artist === p.artist && o.runtime === p.runtime);
        const track = artist?.releases.find(r => r.id === p.release);
        return (
          <p key={p.runtime + p.release}>
            {artist?.name} · {track?.title} · Purchased for {cash(p.price)}
            {!track?.active && ' · Currently unavailable'}
          </p>
        );
      })}
      {renewable.length > 0 && (
        <p>
          Renew all individually at current prices · {cash(total)}.{' '}
          {total > book.credit ? 'Choose which artist to renew or add credit.' : 'Each renewal needs your confirmation.'}
        </p>
      )}
      {offers.map(o => {
        const last = periods(book, o).slice(-1)[0];
        const release = o.releases.find(r => r.active);
        return (
          <div className='month-line' key={o.artist}>
            <div>
              <strong>{o.name}</strong> · {cash(o.price)} / month
              <p>
                {state.following.includes(o.artist) ? 'Following · ' : ''}
                {!last ? 'Discover' : last.status !== 'active' ? 'Payment under review' : (last.end > now ? 'Active until ' : 'Expired ') + date(last.end)}
              </p>
            </div>
            {active.includes(o) && (
              <button
                className='secondary-action'
                aria-pressed={state.reminders.includes(o.artist)}
                onClick={() =>
                  run(s => {
                    s.reminders = toggle(s.reminders, o.artist);
                  })
                }
              >
                {state.reminders.includes(o.artist) ? 'Stop reminder' : 'Remind me here'}
              </button>
            )}
            {!release && last && last.status !== 'active' && (
              <button
                className='secondary-action'
                onClick={() =>
                  run(
                    (s, t) => {
                      if (last.status === 'pending') reconcile(s.book, { ...last, finality: 'final' });
                      else activate(s.book, o, last.id, t);
                    },
                    last.status === 'pending' ? 'Payment received. Check availability.' : 'Selection withdrawn. Credit returned.'
                  )
                }
              >
                {last.status === 'pending' ? 'Check payment' : 'Check availability'}
              </button>
            )}
            <button className='secondary-action' disabled={!release} onClick={() => release && open(o.name, o.runtime + ':' + release.id)}>
              View {o.name}
            </button>
          </div>
        );
      })}
      {offers.map(o => (
        <Studio key={o.artist} offer={o} state={state} />
      ))}
      <DevelopmentSupport state={state} />
      <details>
        <summary>Rehearsal clock · {date(now)}</summary>
        <button
          className='secondary-action'
          onClick={() =>
            run(s => {
              s.offset += 86400000;
            })
          }
        >
          Advance one day
        </button>
        <button
          className='secondary-action'
          onClick={() =>
            run((s, t) => {
              const next = Math.min(...s.book.orders.filter(o => o.status === 'active' && o.end > t).map(o => o.end));
              if (!Number.isFinite(next)) throw Error('No active month.');
              s.offset += Math.max(0, next - t - 15000);
            })
          }
        >
          Jump to 15 seconds before expiry
        </button>
      </details>
    </section>
  );
}
