import { useState } from 'react';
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
  const [duration, setDuration] = useState<6 | 12>(6);
  const date = (n: number) => new Intl.DateTimeFormat(t.locale, { dateStyle: 'long', timeZone: 'UTC' }).format(n);
  const { held, previousUntil } = plan;
  if (held) {
    if (held.hash !== hash) return <p>{t('Another draft is on hold for up to 24 hours. Return to it or wait for the hold to expire.')}</p>;
    return (
      <div className='storage-choice'>
        <p>{t('Planned through {date}.', { date: date(held.until) })}</p>
        {held.accepted ? (
          <p>{t('Check back after the next update.')}</p>
        ) : (
          <>
            <p>
              {t('Reserved until {date}. The music service still handles this upload.', {
                date: new Intl.DateTimeFormat(t.locale, { dateStyle: 'medium', timeStyle: 'short' }).format(held.holdUntil!)
              })}
            </p>
            <button type='button' className='secondary-action compact-action' disabled={busy} onClick={() => save('release', held.months)}>
              {t('Release hold')}
            </button>
          </>
        )}
      </div>
    );
  }
  const option = plan.options.find(o => o.months === duration);
  if (!option) return null;
  const grantDays = Math.floor(((option.reviewBlock - option.observedBlock) * 6) / 86400);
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
      <p>{t('Check your allowance again in about {days} days.', { days: Math.max(1, grantDays - 1) })}</p>
      <p>
        {previousUntil
          ? t('The extra time starts on your review date. Renewal still depends on your allowance.')
          : t('We’ll hold this budget for 24 hours. Dotify still handles the upload. Your wallet approves renewal separately.')}
      </p>
      <button type='button' className='secondary-action compact-action' disabled={busy} onClick={() => save(previousUntil ? 'extend' : 'reserve', duration)}>
        {previousUntil ? t('Extend my plan') : t('Reserve this budget')}
      </button>
    </div>
  );
}
