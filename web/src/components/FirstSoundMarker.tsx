import { useState } from 'react';
import { Ear, X } from 'lucide-react';
import { getAudioStartupTelemetrySnapshot } from '../features/catalog/audioStartupTelemetry';
import { cancelFirstSoundAttempt, currentFirstSoundAttempt, finishFirstSoundAttempt } from '../features/catalog/firstSoundEvidence';
import { createCopy } from '../i18n/language';
import './firstSoundMarker.css';

const useMarkerCopy = createCopy({
  'I hear it': 'J’entends la musique',
  'Record error': 'Relever l’erreur',
  'Cancel measurement': 'Annuler la mesure',
  'First sound test': 'Test du premier son',
  'No matching result. If you changed tracks, start a new test.': 'Aucun résultat pour cet essai. Après un changement de titre, relance le test.'
});

// Only mounted in an explicitly enabled QA build after leaving the setup panel.
// Do not count a browser playing event as the listener's confirmation.
export default function FirstSoundMarker() {
  const t = useMarkerCopy();
  const [attempt, setAttempt] = useState(currentFirstSoundAttempt);
  const [pending, setPending] = useState(false);
  if (!attempt) return null;
  const expectsFailure = attempt.expectedOutcome === 'error';
  function record(abandon: boolean) {
    const now = Date.now();
    if (currentFirstSoundAttempt()?.id !== attempt?.id) {
      setAttempt(null);
      return;
    }
    const result = abandon ? cancelFirstSoundAttempt() : finishFirstSoundAttempt(getAudioStartupTelemetrySnapshot(), now, !expectsFailure);
    if (result) setAttempt(null);
    else setPending(true);
  }
  return (
    <aside className='first-sound-marker' aria-label={t('First sound test')}>
      <button type='button' onClick={() => record(false)}>
        <Ear size={18} aria-hidden />
        {expectsFailure ? t('Record error') : t('I hear it')}
      </button>
      <button type='button' aria-label={t('Cancel measurement')} onClick={() => record(true)}>
        <X size={18} aria-hidden />
      </button>
      {pending && <small role='status'>{t('No matching result. If you changed tracks, start a new test.')}</small>}
    </aside>
  );
}
