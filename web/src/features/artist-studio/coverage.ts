type Unit = { operations: number; bytes: number };
type Files = { total: number; retained: number; scheduled: number; prepaid: number };
export type TrackCoverage = {
  head: number;
  grantEnd: number | null;
  expires: number | null;
  bytes: number;
  shared: number;
  files: Record<'audio' | 'cover' | 'metadata', Files>;
  all: Files;
  budget: { titles: number; distinct: number; until: number; first: Unit; later: Unit; reserve: Unit; reviewGrant: boolean } | null;
};
const integer = (n: number, min = 0) => Number.isSafeInteger(n) && n >= min;
function counts(v: Files) {
  return (
    v &&
    integer(v.total, 1) &&
    v.total <= 8192 &&
    integer(v.retained) &&
    integer(v.scheduled) &&
    integer(v.prepaid) &&
    v.total >= v.retained &&
    v.retained >= v.scheduled &&
    v.scheduled >= v.prepaid
  );
}
function unit(v: Unit) {
  return v && integer(v.operations) && integer(v.bytes, v.operations) && (v.operations > 0 || v.bytes === 0);
}
export function validCoverage(raw: unknown, status: string, until: number | null): raw is TrackCoverage {
  if (!raw || typeof raw !== 'object') return false;
  const { head, grantEnd, expires, bytes, shared, files, all, budget } = raw as TrackCoverage;
  if (
    !integer(head, 1) ||
    (grantEnd !== null && !integer(grantEnd, 1)) ||
    !counts(all) ||
    !integer(bytes, all.total) ||
    !integer(shared) ||
    shared > all.total ||
    (expires === null ? all.retained !== 0 : !integer(expires, head + 1) || !all.retained)
  )
    return false;
  const parts = [files?.audio, files?.cover, files?.metadata];
  if (!parts.every(counts)) return false;
  for (const key of ['total', 'retained', 'scheduled', 'prepaid'] as const) {
    if (parts.some(v => v[key] > all[key]) || all[key] > parts.reduce((s, v) => s + v[key], 0)) return false;
  }
  if (status === 'scheduled' && (all.total !== all.scheduled || !grantEnd || grantEnd <= head)) return false;
  if (status === 'approval' && all.scheduled === all.total) return false;
  if (budget === null) return true;
  return !!(
    budget &&
    until &&
    grantEnd &&
    grantEnd > head &&
    integer(budget.titles, 1) &&
    budget.titles <= 64 &&
    integer(budget.distinct, all.total) &&
    budget.distinct <= 8192 &&
    integer(budget.until, until) &&
    budget.until <= 8640000000000000 &&
    unit(budget.first) &&
    budget.first.operations <= budget.distinct &&
    unit(budget.later) &&
    unit(budget.reserve) &&
    budget.reserve.operations >= budget.distinct &&
    budget.reserve.bytes >= bytes &&
    typeof budget.reviewGrant === 'boolean'
  );
}
