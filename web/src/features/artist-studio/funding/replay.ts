import sample from './sample.json';

// This is a fixed, local story. No identity, file, grant or transaction belongs
// in the simulation. Only the two choices and a page in the story survive.
const storageKey = 'dotify:studio:funding-rehearsal:v1';
export type Replay = {
  months: 6 | 12;
  interrupted: boolean;
  stage: 'review' | 'missing' | 'checked' | 'resume' | 'complete';
};
export type Action = 'approve' | 'check' | 'show-receipt' | 'restart' | 6 | 12 | 'smooth' | 'interrupt';

const initial: Replay = { months: 6, interrupted: false, stage: 'review' };
export const operations = sample.stores + sample.prepayments;

export function nextReplay(state: Replay, action: Action): Replay {
  switch (state.stage) {
    case 'review':
      if (action === 6 || action === 12) return { ...state, months: action };
      if (action === 'smooth' || action === 'interrupt') return { ...state, interrupted: action === 'interrupt' };
      if (action === 'approve') return { ...state, stage: state.interrupted ? 'missing' : 'complete' };
      break;
    case 'missing':
      if (action === 'check') return { ...state, stage: 'checked' };
      break;
    case 'checked':
      // Observing the same missing reply never advances or repeats a send.
      if (action === 'show-receipt') return { ...state, stage: 'resume' };
      break;
    case 'resume':
      if (action === 'approve') return { ...state, stage: 'complete' };
      break;
    case 'complete':
      if (action === 'restart') return initial;
  }
  return state;
}

export function reviewDates({ months, interrupted, stage }: Replay) {
  const later = interrupted && (stage === 'resume' || stage === 'complete');
  return {
    start: later ? new Date(Date.parse(sample.start) + 86_400_000).toISOString().slice(0, 10) : sample.start,
    review: later ? (months === 6 ? sample.laterSixMonths : sample.laterYear) : months === 6 ? sample.sixMonths : sample.year
  };
}

export function loadReplay(): Replay | null {
  try {
    const raw = window.sessionStorage.getItem(storageKey);
    if (raw === null) return initial;
    const { months, interrupted, stage } = JSON.parse(raw);
    if ((months !== 6 && months !== 12) || typeof interrupted !== 'boolean') return null;
    if (stage === 'review' || stage === 'complete' || (interrupted && (stage === 'missing' || stage === 'checked' || stage === 'resume'))) {
      return { months, interrupted, stage };
    }
  } catch {
    // A blocked tab or malformed entry is not a new simulation.
  }
  return null;
}

export function saveReplay(state: Replay): boolean {
  try {
    window.sessionStorage.setItem(storageKey, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}
