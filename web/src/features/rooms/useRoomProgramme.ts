import { useState } from 'react';
import type { CatalogTrack } from '../../shared/types';
import { addProgrammeSelection, type ProgrammeEntry } from './roomProgramme';

export function useRoomProgramme(room: string | null, account: string | null, network: number | null) {
  const scope = room ? JSON.stringify([room, account, network]) : '';
  const [draft, setDraft] = useState<{ scope: string; rows: ProgrammeEntry[] }>({ scope, rows: [] });
  // Clearing during a scope transition prevents a quick rejoin from reopening the old draft.
  if (scope !== draft.scope) setDraft({ scope, rows: [] });
  const rows = draft.scope === scope ? draft.rows : [];
  function add(track: CatalogTrack) {
    if (!scope) return;
    const date = new Date();
    setDraft(current => (current.scope === scope ? { ...current, rows: addProgrammeSelection(current.rows, track, date) } : current));
  }
  function subtract(index: number) {
    setDraft(current =>
      current.scope !== scope
        ? current
        : { ...current, rows: current.rows.flatMap((row, i) => (i !== index ? [row] : row.selections > 1 ? [{ ...row, selections: row.selections - 1 }] : [])) }
    );
  }
  return { rows, add, subtract };
}
