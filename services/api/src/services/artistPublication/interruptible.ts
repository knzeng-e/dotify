import { withDeadline } from '../deadline.js';

// Only for observations or a local codec. Never race journal writes,
// signing or submission against an abort that could hide a side effect.
export function interruptible<T>(owner: AbortSignal, ms: number, run: (signal: AbortSignal) => Promise<T>) {
  return withDeadline(owner, ms, async signal => {
    let abort!: () => void;
    const interrupted = new Promise<never>((_, reject) => {
      abort = () => reject(signal.reason);
      signal.addEventListener('abort', abort, { once: true });
    });
    try {
      const result = await Promise.race([run(signal), interrupted]);
      signal.throwIfAborted();
      return result;
    } finally {
      signal.removeEventListener('abort', abort);
    }
  });
}
