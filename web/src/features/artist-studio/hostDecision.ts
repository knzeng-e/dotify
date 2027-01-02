// The installed Product Host wraps a TrUAPI createTransaction error as
// Error.cause. A denied permission, disconnection or free-form reason says
// nothing about the choice the artist made.
function tagged(value: unknown, tag: string): value is { tag: string; value?: unknown } {
  return typeof value === 'object' && value !== null && 'tag' in value && value.tag === tag;
}

export function declinedByArtist(error: unknown): boolean {
  const cause = error instanceof Error && 'cause' in error ? error.cause : undefined;
  return tagged(cause, 'Domain') && tagged(cause.value, 'V2') && tagged(cause.value.value, 'Rejected');
}

// Only for a signature which returns to this caller before any send. An
// already-open Host dialog may outlive us. Never race a submission against
// this timer or start another prompt from the timeout path.
export async function awaitSignature<T>(signal: AbortSignal, expires: number, request: (stillOpen: () => boolean) => Promise<T>): Promise<T> {
  const start = Date.now();
  let open = true;
  const stopped = () => new Error('Signing request no longer active');
  const current = () => {
    const now = Date.now();
    return open && !signal.aborted && Number.isSafeInteger(expires) && start <= now && now < expires;
  };
  if (!current()) throw stopped();
  let end!: () => void;
  const closing = new Promise<never>((_, reject) => {
    end = () => {
      open = false;
      reject(stopped());
    };
  });
  signal.addEventListener('abort', end, { once: true });
  const timer = setTimeout(end, expires - start);
  try {
    // Attach the rejection handler before calling the external signer. A
    // synchronous abort followed by a throw must not escape as an unhandled
    // rejection, and a late success can never be used by a second visit.
    const result = await Promise.race([
      closing,
      Promise.resolve().then(() => {
        if (!current()) throw stopped();
        return request(current);
      })
    ]);
    if (!current()) throw stopped();
    return result;
  } catch (error) {
    if (!current()) throw stopped();
    throw error;
  } finally {
    open = false;
    signal.removeEventListener('abort', end);
    clearTimeout(timer);
  }
}
