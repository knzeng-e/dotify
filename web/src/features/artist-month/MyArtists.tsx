import { useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, ChevronDown, ChevronRight, MapPin, Wallet } from 'lucide-react';
import { Dialog } from '../../components/Dialog';
import { activate, amount, cash, fund, periods, reconcile, reserve, supportDevelopment } from './month';
import { artistPortrait, pilotNow, usePilot, type Pilot } from './pilot';
import { date, toggle, useOperation } from './controls';
import { Studio } from './StudioRehearsal';
import './month.css';
type Visit = (name: string, trackId: string) => void;

export function SceneDirectory({ open }: { open: Visit }) {
  const state = usePilot();
  const [browse, setBrowse] = useState(false);
  const listings = state?.offers.filter(o => o.publicScene === 'Libreville' && o.releases.some(r => r.active)) ?? [];
  return (
    <section className='artist-month scene-directory'>
      <div className='month-line'>
        <div>
          <h3>
            <MapPin size={19} aria-hidden='true' /> Explore a scene
          </h3>
          <p>Rehearsal · Artists choose their scene. No location needed.</p>
        </div>
        <button type='button' className='secondary-action' aria-expanded={browse} onClick={() => setBrowse(!browse)}>
          Libreville <ChevronDown size={16} aria-hidden='true' />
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

function ListeningCredit({ state }: { state: Pilot }) {
  const { run, status } = useOperation();
  const [value, setValue] = useState('5');
  const { book } = state;
  const f = book.funding;
  const units = amount(value);
  return (
    <section className='listening-credit'>
      <h3>
        <Wallet size={22} aria-hidden='true' /> Listening credit
      </h3>
      <strong className='available-credit'>{cash(book.credit)}</strong>
      <p>Main purse · {cash(book.main)}</p>
      <div className='credit-transfer'>
        <label>
          <span>Amount in CASH</span>
          <input className='field' autoComplete='off' inputMode='decimal' value={value} onChange={e => setValue(e.target.value)} />
        </label>
        <button
          className='choice-action'
          disabled={!units || units > book.main}
          onClick={() => run(s => reserve(s.book, units), 'Credit reserved. No artist was paid.')}
        >
          <ArrowDownLeft size={17} aria-hidden='true' />
          Reserve credit
        </button>
        <button
          className='choice-action choice-alternate'
          disabled={!units || units > book.credit}
          onClick={() => run(s => reserve(s.book, -units), 'Returned to your main purse.')}
        >
          <ArrowUpRight size={17} aria-hidden='true' />
          Return credit
        </button>
      </div>
      <p className='credit-hint'>
        {!units
          ? 'Enter a positive amount with up to two decimals.'
          : units > Math.max(book.main, book.credit)
            ? 'Enter an amount within your available balance.'
            : 'Return unused credit at any time. No automatic transfers.'}
      </p>
      {status}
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
    </section>
  );
}

function ArtistCollection({ state, open }: { state: Pilot; open: Visit }) {
  const { book, offers } = state;
  const { run, status } = useOperation();
  const now = pilotNow();
  const active = offers.filter(o => periods(book, o).some(p => p.status === 'active' && p.end > now && p.start <= now));
  const renewable = active.filter(o => {
    const latest = periods(book, o).slice(-1)[0];
    return latest?.status === 'active' && latest.start <= now && o.releases.some(r => r.active && r.mode === 'subscription');
  });
  const total = renewable.reduce((a, o) => a + o.price, 0);
  return (
    <section className='month-collection'>
      <h3>My artists</h3>
      <p>Follow for free or choose how to listen.</p>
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
          <div className='month-line artist-listing' key={o.artist}>
            <img src={artistPortrait(o.artist)} alt='' width='48' height='48' />
            <div>
              <strong>{o.name}</strong>
              <p>{cash(o.price)} / month</p>
              <p>
                {state.following.includes(o.artist) ? (last ? 'Following · ' : 'Following') : ''}
                {!last ? '' : last.status !== 'active' ? 'Payment under review' : (last.end > now ? 'Active until ' : 'Expired ') + date(last.end)}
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
              View {o.name} <ChevronRight size={16} aria-hidden='true' />
            </button>
          </div>
        );
      })}
      {status}
    </section>
  );
}

export function MyArtists({ open }: { open: Visit }) {
  const state = usePilot();
  const { run, status } = useOperation();
  if (!state) return null;
  const { offers } = state;
  const now = pilotNow();
  return (
    <section className='artist-month month-dashboard'>
      <p className='eyebrow'>Product rehearsal · fictional accounts and funds</p>
      <div className='month-columns'>
        <ListeningCredit state={state} />
        <ArtistCollection state={state} open={open} />
      </div>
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
        {status}
      </details>
    </section>
  );
}
