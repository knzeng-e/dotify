import { createCopy } from '../../i18n/language';
import type { CatalogTrack } from '../../shared/types';
import { selectionChanges, subscriptionCoverage, type Book, type Offer, type Release, type Terms } from './month';
import { pilotNow, usePilot, type Pilot } from './pilot';

const useCoverageCopy = createCopy({
  'Not in this renewal': 'Hors renouvellement',
  'Withdrawn from the catalog': 'Retiré du catalogue',
  'Now free for everyone': 'Désormais en écoute libre',
  'Now requires Full verification': 'Vérification Full désormais requise',
  'Now requires Lite or Full verification': 'Vérification Lite ou Full désormais requise',
  'Subscription · Active until {date}': 'Abonnement · Actif jusqu’au {date}',
  'Included with your subscription until {date}.': 'Inclus dans ton abonnement jusqu’au {date}.',
  'You can still listen with your copy.': 'Ensuite, tu peux continuer l’écoute avec ton exemplaire.',
  'You can still listen without a subscription.': 'Ensuite, tu peux continuer l’écoute sans abonnement.'
});

type Coverage = ReturnType<typeof subscriptionCoverage>[number];

export function subscriptionDate(ms: number, locale: string) {
  const date = new Date(ms);
  const day = date.toLocaleDateString(locale, { dateStyle: 'medium', timeZone: 'UTC' });
  const time = date.toLocaleTimeString(locale, {
    hour: '2-digit',
    minute: '2-digit',
    second: date.getUTCSeconds() ? '2-digit' : undefined,
    hourCycle: 'h23',
    timeZone: 'UTC'
  });
  return day + (locale === 'fr-FR' ? ' à ' : ', ') + time + ' UTC';
}

export function EndOfCoverage({ coverage }: { coverage: Coverage }) {
  const t = useCoverageCopy();
  const date = subscriptionDate(coverage.end, t.locale);
  return (
    <>
      {t('Included with your subscription until {date}.', { date })}
      {coverage.continues && ' ' + t(coverage.withCopy ? 'You can still listen with your copy.' : 'You can still listen without a subscription.')}
    </>
  );
}

export function SubscriptionCoverage({ book, offer, now, renewal }: { book: Book; offer: Offer; now: number; renewal?: Terms }) {
  const t = useCoverageCopy();
  const coverage = subscriptionCoverage(book, offer, now);
  const leaving = renewal ? selectionChanges(book, offer, renewal) : coverage.filter(item => item.release.mode !== 'subscription').map(item => item.release);
  const status = (release: Release) => {
    if (!release.active) return t('Withdrawn from the catalog');
    if (release.mode === 'free') return t('Now free for everyone');
    if (release.mode === 'human-free') return t(release.level === 2 ? 'Now requires Full verification' : 'Now requires Lite or Full verification');
    const item = coverage.find(c => c.release.id === release.id);
    return item ? <EndOfCoverage coverage={item} /> : t('Not in this renewal');
  };
  const retained = new Map<number, string[]>();
  if (!renewal) {
    for (const { release, end } of coverage) {
      if (release.mode === 'subscription') retained.set(end, [...(retained.get(end) ?? []), release.title]);
    }
  }
  return (
    <>
      {Array.from(retained, ([end, titles]) => (
        <p key={end}>
          <strong>{titles.join(', ')}</strong> · {t('Subscription · Active until {date}', { date: subscriptionDate(end, t.locale) })}
        </p>
      ))}
      {!!leaving.length && (
        <div className='month-ending'>
          {renewal && <strong>{t('Not in this renewal')}</strong>}
          {leaving.map(release => (
            <p key={release.id}>
              <strong>{release.title}</strong> · {status(release)}
            </p>
          ))}
        </div>
      )}
    </>
  );
}

export function reminderLead(pilot: Pilot, artist: string) {
  return pilot.reminders.includes(artist) ? 86_400_000 : 60_000;
}

// A single artist-wide end is insufficient after a selection change or
// when the listener also has a right independent of the month.
export function playbackCoverage(pilot: Pilot, track: CatalogTrack, now: number) {
  const offer = pilot.offers.find(o => o.artist === track.artistAddress && track.id === o.runtime + ':' + track.hash);
  if (!offer) return;
  const coverage = subscriptionCoverage(pilot.book, offer, now);
  const item = coverage.find(c => c.release.id === track.hash);
  if (!item) return;
  const ending = item.end - now <= reminderLead(pilot, offer.artist);
  if (ending || item.release.mode !== 'subscription' || item.continues || coverage.some(c => c.end !== item.end)) return { ...item, ending };
}

export function TrackCoverage({ track }: { track: CatalogTrack }) {
  const pilot = usePilot();
  const item = pilot && playbackCoverage(pilot, track, pilotNow());
  return item ? (
    <small className={item.ending ? 'month-track-coverage is-ending' : 'month-track-coverage'} role={item.ending ? 'status' : undefined}>
      <EndOfCoverage coverage={item} />
    </small>
  ) : null;
}
