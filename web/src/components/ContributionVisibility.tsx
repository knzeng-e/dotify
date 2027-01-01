import { useCatalogCopy } from '../i18n/catalog';
import { Eye, MessageCircle } from 'lucide-react';

type VisibilityProps = {
  symbol: string;
  kind: 'gift' | 'tip';
  room: boolean;
  share: boolean;
  onShare?: (value: boolean) => void;
};

export function ContributionVisibility({ symbol, kind, room, share, onShare }: VisibilityProps) {
  const t = useCatalogCopy();
  return (
    <aside className='contribution-visibility' aria-label={t('Payment visibility')}>
      <div>
        <Eye size={18} aria-hidden='true' />
        <p>
          <strong>{t('Public payment in {symbol}', { symbol })}</strong>
          <small>
            {t('The network records your paying account, amount, and recipients.')}
            {kind === 'tip' && ' ' + t('The receipt identifies this track.')}
            {room &&
              ' ' +
                t(
                  'The Room service checks the track. If host sharing is configured or you request a chat post, the service also sees your paying account and amount. A host share adds a Room reference to the receipt.'
                )}
          </small>
        </p>
      </div>
      {room &&
        (onShare ? (
          <label>
            <input type='checkbox' checked={share} onChange={event => onShare(event.target.checked)} />
            <span>
              <strong>{t('Share this tip in Room chat')}</strong>
              <small>{t('If the tip is confirmed during this visit, Dotify can post the track title without your name or amount.')}</small>
            </span>
          </label>
        ) : (
          <div>
            <MessageCircle size={18} aria-hidden='true' />
            <strong>{share ? t('Chat post requested for this Room visit') : t('Room chat announcement off')}</strong>
          </div>
        ))}
    </aside>
  );
}
