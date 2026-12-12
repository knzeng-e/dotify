function member(object: unknown, key: string): unknown {
  return object && typeof object === 'object' ? Reflect.get(object, key) : undefined;
}

function tag(value: unknown): string | undefined {
  const name = member(value, 'tag');
  return typeof name === 'string' ? name : undefined;
}

function cashHostFailureTag(reason: unknown, domainVersion: 'V1' | 'V2'): string | undefined {
  const kind = tag(reason);
  if (kind === 'Denied' || kind === 'Unsupported') return kind;
  if (kind !== 'Domain') return undefined;
  const domain = member(reason, 'value');
  if (tag(domain) !== domainVersion) return undefined;
  const failure = tag(member(domain, 'value'));
  if (domainVersion === 'V1') return failure === 'PaymentNotFound' ? failure : undefined;
  return failure && ['Rejected', 'InsufficientBalance', 'InvalidAmount', 'AlreadyExists'].includes(failure) ? failure : undefined;
}

/** Product SDK request errors put the decoded TrUAPI value directly in Error.cause. */
export function cashRequestFailureTag(error: unknown): string | undefined {
  return cashHostFailureTag(member(error, 'cause'), 'V2');
}

/** A TrUAPI status subscription exposes its decoded interruption in SubscriptionError.reason. */
export function cashStatusFailureTag(error: unknown): string | undefined {
  return cashHostFailureTag(member(error, 'reason'), 'V1');
}
