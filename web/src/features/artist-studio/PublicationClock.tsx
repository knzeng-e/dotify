import { useStudioCopy } from '../../i18n/studio';
import { Clock3 } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { TransactionFeedback } from '../../shared/types';

type Schedule = NonNullable<TransactionFeedback['publicationCheck']>;

export function publicationTiming({ approvedAt, next }: Schedule, now: number, t = useStudioCopy.forLanguage('en')) {
  const elapsed = Math.max(0, Math.floor((now - approvedAt) / 1000));
  const seconds = typeof next === 'number' ? Math.ceil((next - now) / 1000) : 0;
  return {
    elapsed: `${Math.floor(elapsed / 60)}:${String(elapsed % 60).padStart(2, '0')}`,
    label: next === 'paused' ? t('Automatic checks paused') : seconds > 0 ? t('Next check in {seconds}s', { seconds }) : t('Checking the catalog…')
  };
}

// Keep the one-second clock out of the shared provider. No live-region
// announcement for each tick, only the operation's meaningful state changes.
export function PublicationClock({ schedule, compact = false }: { schedule: Schedule; compact?: boolean }) {
  const t = useStudioCopy();
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (schedule.next === 'paused') return;
    const tick = () => {
      if (!document.hidden) setNow(Date.now());
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    document.addEventListener('visibilitychange', tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [schedule]);
  const timing = publicationTiming(schedule, now, t);
  return (
    <span className='publication-clock' data-compact={compact} role='timer' aria-live='off'>
      <strong>
        {!compact && <Clock3 size={16} aria-hidden='true' />}
        {timing.label}
      </strong>
      {!compact && schedule.next !== 'paused' && (
        <span>
          {timing.elapsed} {t('since approval')}
        </span>
      )}
    </span>
  );
}
