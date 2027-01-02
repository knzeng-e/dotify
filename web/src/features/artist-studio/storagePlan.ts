import { draftReading, trackReading, type Reading } from './trackReading';

type Option = {
  reviewGrant?: boolean;
  months: 6 | 12;
  until: number;
  cycles: number;
  reviewBlock: number;
  observedBlock: number;
  forecast?: { operations: number; bytes: number };
};
type Plan = { hash: string; months: 6 | 12; until: number; accepted: boolean; holdUntil: number | null };
type Choices = { runtime: string; plans: Plan[]; options: Option[]; extensions: Array<{ hash: string; options: Option[] }> };
const digest = /^0x[0-9a-f]{64}$/;
export function readStoragePlan(input: unknown, runtime: string, hash: string, extension: boolean, now: number) {
  const data = input as { observedAt: number; choices: Choices[] };
  const draft = draftReading(input, runtime, now);
  const existing = extension ? trackReading(input, runtime, hash, now) : null;
  if (!draft || draft.status === 'released' || !digest.test(hash) || !Array.isArray(data?.choices) || data.choices.length > 64) return null;
  const mine = data.choices.filter(c => c?.runtime === runtime.toLowerCase());
  if (mine.length !== 1) return null;
  const { plans, options, extensions } = mine[0];
  if (!Array.isArray(plans) || plans.length > 65 || !Array.isArray(extensions) || extensions.length > 64) return null;
  const previousUntil = existing?.until ?? null;
  if (extension && (!existing || !previousUntil)) return null;
  const holds = plans.filter(p => p?.hash === hash || (!extension && p?.accepted === false));
  if (holds.length > 1) return null;
  const held: Plan | undefined = holds[0];
  const future = (n: number) => Number.isSafeInteger(n) && n > now && n <= 8640000000000000;
  if (
    held &&
    (!digest.test(held.hash) ||
      typeof held.accepted !== 'boolean' ||
      (extension && !held.accepted) ||
      (held.months !== 6 && held.months !== 12) ||
      !future(held.until) ||
      (held.accepted ? held.holdUntil !== null : !future(held.holdUntil!)))
  )
    return null;
  const matching = extensions.filter(e => e?.hash === hash);
  if (matching.length > 1) return null;
  const list = extension ? matching[0]?.options : options;
  const ready = extension ? existing?.status === 'scheduled' && existing.reviewWindow : draft.status === 'fits';
  const base = previousUntil ?? data.observedAt;
  const valid = (o: Option, i: number) => {
    if (
      o?.months !== (i === 0 ? 6 : 12) ||
      !future(o.until) ||
      !Number.isSafeInteger(o.cycles) ||
      o.cycles < 1 ||
      !Number.isSafeInteger(o.observedBlock) ||
      o.observedBlock < 1 ||
      !Number.isSafeInteger(o.reviewBlock) ||
      o.reviewBlock <= o.observedBlock ||
      ('reviewGrant' in o &&
        (typeof o.reviewGrant !== 'boolean' ||
          (o.reviewGrant === false && o.reviewBlock <= o.observedBlock + Math.ceil((o.until - data.observedAt) / 6000)))) ||
      (o.forecast !== undefined &&
        (extension ||
          !Number.isSafeInteger(o.forecast?.operations) ||
          o.forecast.operations < o.cycles + 1 ||
          o.forecast.operations % (o.cycles + 1) !== 0 ||
          !Number.isSafeInteger(o.forecast.bytes) ||
          o.forecast.bytes !== draft.bytes * (o.cycles + 1)))
    )
      return false;
    const d = new Date(base),
      day = d.getUTCDate();
    d.setUTCMonth(d.getUTCMonth() + o.months, 1);
    d.setUTCDate(Math.min(day, new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate()));
    return d.getTime() === o.until;
  };
  if (held && (!held.accepted || held.until !== previousUntil)) return { options: [], held, previousUntil, observedAt: data.observedAt };
  if (!ready || !Array.isArray(list) || list.length !== 2 || !list.every(valid)) return null;
  // A single observation prices both periods. A longer commitment
  // cannot cure a shortfall in the shorter one. An older response can
  // omit both flags, which Studio treats as an unavailable estimate.
  const [six, year] = list;
  if (
    six.observedBlock !== year.observedBlock ||
    six.reviewBlock !== year.reviewBlock ||
    (six.reviewGrant === undefined) !== (year.reviewGrant === undefined) ||
    (six.reviewGrant && year.reviewGrant === false)
  )
    return null;
  return { options: list, held: null, previousUntil, observedAt: data.observedAt };
}
export type StoragePlan = NonNullable<ReturnType<typeof readStoragePlan>>;

// A later hold can have the same recording and period. Only the displayed
// draft's exact deadline identifies the reservation the artist chose to free.
export function releaseDeadline(plan: StoragePlan, hash: string, months: 6 | 12) {
  const { held, previousUntil } = plan;
  if (previousUntil !== null || held?.accepted !== false || held.hash !== hash || held.months !== months || !Number.isSafeInteger(held.holdUntil)) return null;
  return held.holdUntil;
}

type Reminder = Pick<Reading, 'observedAt' | 'until' | 'reviewWindow'> & {
  runtime: string;
  status: Reading['status'] | 'grant';
  expiresAt: number;
};

// The same budget is repeated on each active recording. Keep that warning
// separate from title counts and expire it independently of track reminders.
export function storageReminders(data: unknown, now: number): Reminder[] {
  const rows = (data as { tracks: { runtime: string; hash: string }[] })?.tracks;
  if (!Array.isArray(rows) || rows.length > 64) return [];
  const reminders: Reminder[] = [];
  const grants = new Set<string>();
  for (const row of rows) {
    if (typeof row?.runtime !== 'string' || !/^0x[0-9a-f]{40}$/.test(row.runtime) || typeof row.hash !== 'string' || !digest.test(row.hash)) continue;
    const { runtime, hash } = row;
    const read = trackReading(data, runtime, hash, now);
    if (!read) continue;
    const { status, observedAt, until, reviewWindow } = read;
    if (status !== 'ended' && until && until > now && read.coverage?.budget?.reviewGrant && !grants.has(runtime)) {
      grants.add(runtime);
      const expiresAt = estimateDeadline(data, runtime, observedAt);
      if (expiresAt > now) reminders.push({ runtime, observedAt, status: 'grant', until: null, expiresAt });
    }
    if (reviewWindow || status === 'ended' || status === 'recover' || status === 'approval' || status === 'allowance' || status === 'review') {
      const expiresAt = Math.min(observedAt + 600000, until && until > now ? until : Infinity);
      reminders.push({ runtime, observedAt, status, until, reviewWindow, expiresAt });
    }
  }
  const priority = ({ status }: Reminder) => (status === 'recover' ? 0 : status === 'grant' ? 1 : 2);
  return reminders.sort((a, b) => priority(a) - priority(b) || (a.until ?? 0) - (b.until ?? 0));
}

/** A single allowance covers the active titles of this artist. Even a
 * different title reaching its date requires a new portfolio assessment. */
export function estimateDeadline(input: unknown, runtime: string, observedAt: number) {
  const data = input as { tracks?: { runtime: string; until: number | null }[] };
  if (!Array.isArray(data?.tracks)) return observedAt;
  let deadline = observedAt + 600000;
  for (const track of data.tracks) {
    if (typeof track?.runtime !== 'string') return observedAt;
    if (track.runtime.toLowerCase() !== runtime.toLowerCase() || track.until === null) continue;
    if (!Number.isSafeInteger(track.until) || track.until <= 0 || track.until > 8640000000000000) return observedAt;
    if (track.until > observedAt) deadline = Math.min(deadline, track.until);
  }
  return deadline;
}
