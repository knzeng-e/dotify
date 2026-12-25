import { useStudioCopy } from '../../i18n/studioViews';
import { ShieldAlert } from 'lucide-react';

/** Keep the full diagnostic available when publishing cannot be verified. */
export function PublishingPause({ reason }: { reason: string }) {
  const t = useStudioCopy();
  return (
    <div className='artist-publication-quarantine'>
      <div role='status'>
        <strong>
          <ShieldAlert size={17} aria-hidden='true' />
          {t('New profiles and publishing are paused')}
        </strong>
        <p>{t('Dotify couldn’t verify publishing on this network. You can still listen, open rooms and manage existing tracks.')}</p>
      </div>
      {reason && (
        <details>
          <summary>{t('Technical details')}</summary>
          <p>{t.known(reason)}</p>
        </details>
      )}
    </div>
  );
}
