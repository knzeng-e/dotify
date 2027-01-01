import { ExternalLink } from 'lucide-react';
import { useId } from 'react';
import { usePlayerCopy } from '../i18n/player';
import { DotifyMark } from './DotifyMark';
import styles from './RoomJoinFeedback.module.css';

type RoomJoinFeedbackProps = {
  error: string | null;
  standalone: boolean;
  onTryAnother: () => void;
  onBack: () => void;
  onOpenBrowser?: () => void;
};

export function RoomJoinFeedback({ error, standalone, onTryAnother, onBack, onOpenBrowser }: RoomJoinFeedbackProps) {
  const t = usePlayerCopy();
  const heading = useId();
  return (
    <section
      className={standalone ? `content-grid player-view-grid ${styles.standalone}` : styles.inline}
      aria-labelledby={heading}
      data-testid='room-join-feedback'
    >
      {standalone && <DotifyMark />}
      <h2 id={heading}>{error ? t('Couldn’t join the room') : <span role='status'>{t('Joining the room…')}</span>}</h2>
      {error && (
        <p data-testid='session-error' role='alert'>
          {t.known(error)}
        </p>
      )}
      <div className={styles.actions}>
        {error && onOpenBrowser && (
          <button type='button' className='primary-action' onClick={onOpenBrowser}>
            <ExternalLink size={16} aria-hidden='true' />
            {t('Open Dotify in browser')}
          </button>
        )}
        {error && (
          <button type='button' className={onOpenBrowser ? 'secondary-action' : 'primary-action'} aria-haspopup='dialog' onClick={onTryAnother}>
            {t('Try another room')}
          </button>
        )}
        <button type='button' className='secondary-action' onClick={onBack}>
          {t('Back to Music')}
        </button>
      </div>
    </section>
  );
}
