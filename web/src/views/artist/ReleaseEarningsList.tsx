import { useStudioCopy } from '../../i18n/studioViews';
import { ChevronRight } from 'lucide-react';
import { CoverImage } from '../../components/CoverImage';
import type { ReleaseEarnings } from '../../features/artist-studio/earnings';
import { formatWeiAsDot } from '../../shared/utils/format';
import type { CatalogTrack } from '../../shared/types';

export function ReleaseEarningsList({
  rows,
  known,
  symbol,
  onOpen
}: {
  rows: ReleaseEarnings[];
  known: boolean;
  symbol: string;
  onOpen: (track: CatalogTrack) => void;
}) {
  const t = useStudioCopy();
  return (
    <div className='earnings-release-list' data-known={known}>
      {known && (
        <div className='earnings-release-columns' aria-hidden='true'>
          <span>{t('Track')}</span>
          <span>{t('Generated')}</span>
          <span>{t('Your receipts')}</span>
          <span />
        </div>
      )}
      {rows.map(row => (
        <button className='earnings-release-row' type='button' key={row.track.id} onClick={() => onOpen(row.track)}>
          <span className='earnings-release-title'>
            <CoverImage src={row.track.imageRef} alt='' fallbackLabel={row.track.title} />
            <span>
              <strong>{row.track.title}</strong>
              <small>
                {row.track.active === false ? t('Inactive') : t('Published')}
                {known ? t(' · {count} payment{plural}', { count: row.payments, plural: row.payments === 1 ? '' : 's' }) : ''}
              </small>
            </span>
          </span>
          {known && (
            <>
              <span className='earnings-release-amount'>
                <small>{t('Generated')}</small>
                {`${t.decimal(formatWeiAsDot(row.generatedWei))} ${symbol}`}
              </span>
              <span className='earnings-release-amount'>
                <small>{t('Your receipts')}</small>
                {`${t.decimal(formatWeiAsDot(row.receivedWei))} ${symbol}`}
              </span>
            </>
          )}
          <ChevronRight size={17} aria-hidden='true' />
        </button>
      ))}
    </div>
  );
}
