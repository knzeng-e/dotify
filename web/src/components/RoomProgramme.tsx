import { useConversationCopy } from '../i18n/conversation';
import { Download, Minus } from 'lucide-react';
import type { CatalogTrack } from '../shared/types';
import { useSessionContext } from '../app/providers';
import { programmeReport } from '../features/rooms/roomProgramme';
import { downloadJson } from '../shared/utils/downloadJson';

export function RoomProgramme({ track }: { track: CatalogTrack | null }) {
  const t = useConversationCopy();
  const { programme } = useSessionContext();
  return (
    <details className='studio-technical room-programme'>
      <summary>{t('Private Room programme')}</summary>
      <p>
        {t(
          'Keep a setlist for your own usage report. Add each selection you want to count. The file groups them by month and excludes audience and payment details.'
        )}
      </p>
      <button className='secondary-action' type='button' disabled={!track} onClick={() => track && programme.add(track)}>
        {track ? t('Add “{title}”', { title: track.title }) : t('Choose a catalog track')}
      </button>
      {programme.rows.length > 0 && (
        <>
          <ul>
            {programme.rows.map((row, index) => (
              <li key={row.recordingId + row.monthUTC}>
                <span>
                  <strong>{row.title}</strong>
                  <small>
                    {row.creditedArtist} · {row.monthUTC} UTC · {row.selections} {row.selections === 1 ? t('selection') : t('selections')}
                  </small>
                </span>
                <button
                  className='icon-action'
                  type='button'
                  aria-label={t('Remove one selection of {title} for {month}', { title: row.title, month: row.monthUTC })}
                  onClick={() => programme.subtract(index)}
                >
                  <Minus size={16} />
                </button>
              </li>
            ))}
          </ul>
          <button
            className='secondary-action'
            type='button'
            onClick={() => downloadJson('dotify-room-programme.json', JSON.stringify(programmeReport(programme.rows), null, 2))}
          >
            <Download size={16} /> {t('Save programme')}
          </button>
        </>
      )}
      <p>
        {t('Save before leaving the Room. This draft records your selections. It does not measure individual listening or file a declaration with a society.')}
      </p>
    </details>
  );
}
