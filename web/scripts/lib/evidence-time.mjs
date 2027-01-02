// Date.parse alone also accepts date-only values and rolls invalid days forward.
export function timestamp(v) {
  if (typeof v !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(v)) return null;
  const n = Date.parse(v);
  return Number.isFinite(n) && new Date(n).toISOString() === v.replace(/(\d{2}:\d{2}:\d{2})Z$/, '$1.000Z') ? n : null;
}
