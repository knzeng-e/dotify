import { Download, Minus } from 'lucide-react';
import type { CatalogTrack } from '../shared/types';
import { useSessionContext } from '../app/providers';
import { programmeReport } from '../features/rooms/roomProgramme';
import { downloadJson } from '../shared/utils/downloadJson';

export function RoomProgramme({ track }: { track: CatalogTrack | null }) {
  const { programme } = useSessionContext();
  return (
    <details className='studio-technical room-programme'>
      <summary>Private Room programme</summary>
      <p>
        Keep a setlist for your own usage report. Add each selection you want to count. The file groups them by month and excludes audience and payment details.
      </p>
      <button className='secondary-action' type='button' disabled={!track} onClick={() => track && programme.add(track)}>
        {track ? 'Add “' + track.title + '”' : 'Choose a catalog track'}
      </button>
      {programme.rows.length > 0 && (
        <>
          <ul>
            {programme.rows.map((row, index) => (
              <li key={row.recordingId + row.monthUTC}>
                <span>
                  <strong>{row.title}</strong>
                  <small>
                    {row.creditedArtist} · {row.monthUTC} UTC · {row.selections} {row.selections === 1 ? 'selection' : 'selections'}
                  </small>
                </span>
                <button
                  className='icon-action'
                  type='button'
                  aria-label={'Remove one selection of ' + row.title + ' for ' + row.monthUTC}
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
            <Download size={16} /> Save programme
          </button>
        </>
      )}
      <p>Save before leaving the Room. This draft records your selections. It does not measure individual listening or file a declaration with a society.</p>
    </details>
  );
}
