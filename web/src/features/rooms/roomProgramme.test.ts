import { expect, it } from 'vitest';
import { addProgrammeSelection, programmeReport } from './roomProgramme';

it('counts explicit selections by recording and UTC month and exports only catalog fields', () => {
  const track = {
    id: 'public-recording',
    title: 'Studio session',
    artist: 'Stage name',
    localUrl: 'private-audio',
    artistAddress: 'private-field'
  };
  const december = new Date('2026-12-31T23:59:59Z');
  const first = addProgrammeSelection([], track, december);
  const two = addProgrammeSelection(first, track, december);
  const both = addProgrammeSelection(two, track, new Date('2027-01-01T00:00:00Z'));
  expect(programmeReport(both)).toEqual({
    schema: 'dotify.room-programme.v1',
    status: 'prepared',
    measure: 'host-declared-selections',
    entries: [
      { recordingId: 'public-recording', title: 'Studio session', creditedArtist: 'Stage name', monthUTC: '2026-12', selections: 2 },
      { recordingId: 'public-recording', title: 'Studio session', creditedArtist: 'Stage name', monthUTC: '2027-01', selections: 1 }
    ]
  });
  expect(first[0].selections).toBe(1);
});
