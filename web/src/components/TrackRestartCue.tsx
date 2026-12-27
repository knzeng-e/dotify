import { RotateCcw } from 'lucide-react';
import { usePlayerCopy } from '../i18n/player';

export function TrackRestartCue() {
  const t = usePlayerCopy();
  return (
    <span className='track-restart-cue' role='status'>
      <RotateCcw size={20} aria-hidden='true' />
      <span>{t('Back to the start')}</span>
    </span>
  );
}
