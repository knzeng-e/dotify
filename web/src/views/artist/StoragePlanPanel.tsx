import { useId, useState } from 'react';
import { useStudioCopy } from '../../i18n/studioViews';
import type { StoragePlan } from '../../features/artist-studio/storagePlan';

export function StoragePlanPanel({
  plan,
  hash,
  busy,
  save
}: {
  plan: StoragePlan;
  hash: string;
  busy: boolean;
  save: (action: 'reserve' | 'extend' | 'release', months: 6 | 12) => void;
}) {
  const t = useStudioCopy();
  const reviewId = useId();
  const [duration, setDuration] = useState<6 | 12>(6);
  const date = (n: number) => new Intl.DateTimeFormat(t.locale, { dateStyle: 'long', timeZone: 'UTC' }).format(n);
  const { held, previousUntil } = plan;
  if (held) {
    if (held.hash !== hash) return <p>{t('Another draft is on hold for up to 24 hours. Return to it or wait for the hold to expire.')}</p>;
    return (
      <div className='storage-choice'>
        {held.accepted ? (
          <>
            <p>{t('New review date · {date}', { date: date(held.until) })}</p>
            <p>{t('Check back after the next update.')}</p>
          </>
        ) : (
          <>
            <p id={reviewId}>
              {t('Draft reserved until {date} (local time). Dotify handles the upload.', {
                date: new Intl.DateTimeFormat(t.locale, { dateStyle: 'medium', timeStyle: 'short' }).format(held.holdUntil!)
              })}{' '}
              {t('Releasing this hold won’t affect renewals for other tracks.')}
            </p>
            <button
              type='button'
              aria-describedby={reviewId}
              className='secondary-action compact-action'
              disabled={busy}
              onClick={() => save('release', held.months)}
            >
              {t('Release draft hold')}
            </button>
          </>
        )}
      </div>
    );
  }
  const option = plan.options.find(o => o.months === duration);
  if (!option) return null;
  return (
    <div className='storage-choice'>
      <div role='group' aria-label={t('Storage period')}>
        {plan.options.map(o => (
          <button
            type='button'
            key={o.months}
            className='secondary-action compact-action'
            disabled={busy}
            aria-pressed={duration === o.months}
            onClick={() => setDuration(o.months)}
          >
            {t('{months} months', { months: o.months })}
          </button>
        ))}
      </div>
      <p>{t('Through {date} · about {count} renewals', { date: date(option.until), count: option.cycles })}</p>
      {option.forecast && (
        <p>
          {t('Renewal estimate with one extra cycle · {size} MB across {operations} operations.', {
            size: new Intl.NumberFormat(t.locale, { maximumFractionDigits: 2 }).format(Math.ceil(option.forecast.bytes / 10000) / 100),
            operations: new Intl.NumberFormat(t.locale).format(option.forecast.operations)
          })}
        </p>
      )}
      <p>
        {previousUntil
          ? t('The extra time starts on your review date. Your allowance stays the same.')
          : t('Dotify handles the upload and holds the starting budget. Approve renewals separately in your wallet.')}
      </p>
      <p id={reviewId} aria-live='polite' aria-atomic='true' data-review={option.reviewGrant}>
        {option.reviewGrant === undefined
          ? t('We can’t confirm your allowance for {months} months yet. Check again after the next update.', { months: duration })
          : option.reviewGrant
            ? t('Your allowance may not cover {months} months. Review it with Dotify.', { months: duration })
            : t('Your current allowance looks sufficient for {months} months.', { months: duration })}
      </p>
      <button
        type='button'
        aria-describedby={reviewId}
        className='secondary-action compact-action'
        disabled={busy}
        onClick={() => save(previousUntil ? 'extend' : 'reserve', duration)}
      >
        {previousUntil ? t('Extend my plan') : t('Reserve for 24 hours')}
      </button>
    </div>
  );
}
