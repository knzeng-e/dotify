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
  const preparing = useRef<string | null>(null);
  useLayoutEffect(() => {
    active.current = visit;
    return () => {
      active.current = null;
      const id = preparing.current;
      if (!id) return;
      preparing.current = null;
      setFeedback(previous => (previous?.operationId === id ? null : previous));
      setStatus('Preparation paused. Review your draft before publishing.');
    };
  }, [visit, setFeedback, setStatus]);

  return {
    ready: () => !blocked && active.current === visit,
    start(id: string) {
      preparing.current = id;
    },
    finish(id: string) {
      if (preparing.current === id) preparing.current = null;
    }
  };
}
