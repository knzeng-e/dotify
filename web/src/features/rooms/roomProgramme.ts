import type { CatalogTrack } from '../../shared/types';

export type ProgrammeEntry = { recordingId: string; title: string; creditedArtist: string; monthUTC: string; selections: number };
/** A host's explicit programme entry. Retain only public catalog fields and a monthly count. */
export function addProgrammeSelection(rows: ProgrammeEntry[], track: Pick<CatalogTrack, 'id' | 'title' | 'artist'>, now: Date): ProgrammeEntry[] {
  const monthUTC = now.toISOString().slice(0, 7);
  const known = rows.find(row => row.recordingId === track.id && row.monthUTC === monthUTC);
  if (known) return rows.map(row => (row === known ? { ...row, selections: row.selections + 1 } : row));
  return [...rows, { recordingId: track.id, title: track.title, creditedArtist: track.artist, monthUTC, selections: 1 }];
}
export function programmeReport(entries: ProgrammeEntry[]) {
  return {
    schema: 'dotify.room-programme.v1',
    status: 'prepared',
    measure: 'host-declared-selections',
    entries: entries.map(({ recordingId, title, creditedArtist, monthUTC, selections }) => ({ recordingId, title, creditedArtist, monthUTC, selections }))
  };
}
