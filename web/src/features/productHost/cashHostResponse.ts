function member(object: unknown, key: string): unknown {
  return object && typeof object === 'object' ? Reflect.get(object, key) : undefined;
}

function tag(value: unknown): string | undefined {
  const name = member(value, 'tag');
  return typeof name === 'string' ? name : undefined;
}

/** The SDK wraps request failures in Error.cause. Status interruptions carry the TrUAPI result directly. */
export function cashHostFailureTag(error: unknown, domainVersion: 'V1' | 'V2'): string | undefined {
  const payload = member(error, 'cause') ?? error;
  const reason = member(payload, 'reason') ?? payload;
  if (tag(reason) !== 'Domain') return tag(reason);
  const domain = member(reason, 'value');
  return tag(domain) === domainVersion ? tag(member(domain, 'value')) : undefined;
}
