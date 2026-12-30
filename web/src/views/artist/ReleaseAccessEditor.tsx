import { useStudioCopy } from '../../i18n/studioViews';
import { useState } from 'react';
import { Save } from 'lucide-react';
import { listeningPriceDraft } from '../../features/artist-studio/releaseForm';
import { listeningOfferIssue } from '../../features/artist-studio/listeningOffer';
import type { AccessMode, CatalogTrack, PersonhoodLevel } from '../../shared/types';
import { ListeningAccessFields } from './ListeningAccessFields';

type Props = {
  personhoodRehearsal?: boolean;
  track: CatalogTrack;
  symbol: string;
  busy: boolean;
  saving: boolean;
  onSave: (track: CatalogTrack, mode: AccessMode, price: string, level: PersonhoodLevel) => void;
};

// A changed release or confirmed policy starts a new draft before any action
// can run. Switching modes within that draft preserves an unsaved price.
export function ReleaseAccessEditor({ track, symbol, busy, saving, personhoodRehearsal = false, onSave }: Props) {
  const t = useStudioCopy();
  const [mode, setMode] = useState(track.accessMode);
  const [price, setPrice] = useState(track.priceDot);
  const [level, setLevel] = useState(track.personhoodLevel ?? 'DIM1');
  const draft = listeningPriceDraft(mode, price, symbol);
  const changed =
    mode !== track.accessMode ||
    (mode === 'human-free' && level !== (track.personhoodLevel ?? 'DIM1')) ||
    (mode === 'classic' && draft.amount !== (track.pricePlanck ?? listeningPriceDraft(mode, track.priceDot, symbol).amount));
  const canSave = track.active !== false && changed && !draft.error && !busy && !listeningOfferIssue(mode, personhoodRehearsal);
  return (
    <form
      className='release-access-editor'
      aria-label={t('Listening access for {title}', { title: track.title })}
      onSubmit={event => {
        event.preventDefault();
        if (canSave) onSave(track, mode, price.trim() || '0', level);
      }}
    >
      <ListeningAccessFields
        personhoodRehearsal={personhoodRehearsal}
        mode={mode}
        price={price}
        level={level}
        symbol={symbol}
        disabled={busy || track.active === false}
        priceError={draft.error}
        onMode={setMode}
        onPrice={setPrice}
        onLevel={setLevel}
      />
      <div className='release-save-row'>
        <span>{t('Previous buyers keep their access when you change these settings.')}</span>
        <button className='primary-action compact-action' type='submit' disabled={!canSave}>
          <Save size={15} />
          {saving ? t('Saving…') : t('Save access')}
        </button>
      </div>
    </form>
  );
}
