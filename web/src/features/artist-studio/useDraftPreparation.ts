import { useLayoutEffect, useMemo, useRef, type Dispatch, type SetStateAction } from 'react';
import type { TransactionFeedback } from '../../shared/types';

// A room or identity transition ends this preparation even if the artist
// switches back before the current file read or storage request settles.
// After requesting a registry signature the approval watcher owns the proof.
export function useDraftPreparation(
  scope: string,
  blocked: boolean,
  file: File | undefined,
  cover: File | null,
  setFeedback: Dispatch<SetStateAction<TransactionFeedback | null>>,
  setStatus: (message: string) => void
) {
  const visit = useMemo(() => ({ scope, blocked, file, cover }), [scope, blocked, file, cover]);
  const active = useRef<typeof visit | null>(visit);
  const preparing = useRef<{ id: string; preflight: AbortController; removing: boolean } | null>(null);
  useLayoutEffect(() => {
    active.current = visit;
    return () => {
      active.current = null;
      const attempt = preparing.current;
      if (!attempt) return;
      preparing.current = null;
      attempt.preflight.abort();
      setFeedback(previous => (previous?.operationId === attempt.id ? null : previous));
      setStatus(
        attempt.removing
          ? 'Dotify could not confirm the deletion. Check the preparation before trying again.'
          : 'Preparation may continue in the background. Review your draft before publishing.'
      );
    };
  }, [visit, setFeedback, setStatus]);

  return {
    ready: () => !blocked && active.current === visit,
    start(id: string, operation: 'prepare' | 'remove' = 'prepare') {
      const preflight = new AbortController();
      preparing.current = { id, preflight, removing: operation === 'remove' };
      return preflight.signal;
    },
    finish(id: string) {
      if (preparing.current?.id === id) preparing.current = null;
    }
  };
}
