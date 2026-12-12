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
  const reason = member(payload, 'reason');
  const kind = tag(reason);
  if (kind === 'Denied' || kind === 'Unsupported') return kind;
  if (kind !== 'Domain') return undefined;
  const domain = member(reason, 'value');
  if (tag(domain) !== domainVersion) return undefined;
  const failure = tag(member(domain, 'value'));
  if (domainVersion === 'V1') return failure === 'PaymentNotFound' ? failure : undefined;
  return failure && ['Rejected', 'InsufficientBalance', 'InvalidAmount', 'AlreadyExists'].includes(failure) ? failure : undefined;
}
