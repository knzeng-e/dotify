import sample from './sample.json';

// This is a fixed, local story. No identity, file, grant or transaction belongs
// in the simulation. Only the two choices and a page in the story survive.
const storageKey = 'dotify:studio:funding-rehearsal:v1';
export type Replay = {
  months: 6 | 12;
  interrupted: boolean;
  stage: 'review' | 'short' | 'topped-up' | 'missing' | 'checked' | 'resume' | 'complete';
};
export type Action = 'approve' | 'check' | 'show-receipt' | 'restart' | 6 | 12 | 'smooth' | 'interrupt' | 'short' | 'top-up';

const initial: Replay = { months: 6, interrupted: false, stage: 'review' };
export const operations = sample.stores + sample.prepayments;
export const secondsPerBlock = 6;
const cycleMinutes = Math.round((sample.retention * secondsPerBlock) / 60);
export const cycleTime = { hours: Math.floor(cycleMinutes / 60), minutes: cycleMinutes % 60 };

export function nextReplay(state: Replay, action: Action): Replay {
  switch (state.stage) {
    case 'review':
    case 'short':
    case 'topped-up':
      if (action === 6 || action === 12) {
        // A simulated top-up applies only to the estimate the artist saw.
        if (state.months === action) return state;
        return { ...state, months: action, stage: state.stage === 'topped-up' ? 'short' : state.stage };
      }
      if (action === 'smooth' || action === 'interrupt') return { ...state, interrupted: action === 'interrupt', stage: 'review' };
      if (action === 'short') return { ...state, interrupted: false, stage: 'short' };
      if (state.stage === 'short') return action === 'top-up' ? { ...state, stage: 'topped-up' } : state;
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

export function reviewPlan({ months, interrupted, stage }: Replay) {
  const resumed = interrupted && (stage === 'resume' || stage === 'complete');
  // The generated forecasts already exclude the first block's settled debits.
  const forecast = resumed ? (months === 6 ? sample.resumedSix : sample.resumedTwelve) : months === 6 ? sample.six : sample.twelve;
  const stores = sample.stores - (resumed ? 1 : 0);
  const prepayments = sample.prepayments - (resumed ? 1 : 0);
  return {
    months,
    resumed,
    short: stage === 'short',
    start: resumed ? new Date(Date.parse(sample.start) + 86_400_000).toISOString().slice(0, 10) : sample.start,
    review: resumed ? (months === 6 ? sample.laterSixMonths : sample.laterYear) : months === 6 ? sample.sixMonths : sample.year,
    stores,
    prepayments,
    storeBytes: sample.storeBytes - (resumed ? sample.firstBytes : 0),
    startingQuota: stores + prepayments + sample.reserveBlocks,
    forecast
  };
}

export function loadReplay(): Replay | null {
  try {
    const raw = window.sessionStorage.getItem(storageKey);
    if (raw === null) return initial;
    const { months, interrupted, stage } = JSON.parse(raw);
    if ((months !== 6 && months !== 12) || typeof interrupted !== 'boolean') return null;
    const scenarioStage = interrupted ? stage === 'missing' || stage === 'checked' || stage === 'resume' : stage === 'short' || stage === 'topped-up';
    if (stage === 'review' || stage === 'complete' || scenarioStage) {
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
