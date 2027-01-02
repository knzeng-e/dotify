import { useCallback, useLayoutEffect, useRef, type Dispatch, type SetStateAction } from 'react';
import type { TransactionFeedback } from '../../shared/types';

type Notice = { feedback: TransactionFeedback; valid?: () => boolean };

// One status per artist and network in this mounted session. A payment may
// borrow the shared dialog. Returning the status cannot restart a task.
export function usePublicationFeedback(
  scope: string,
  active: TransactionFeedback | null | undefined,
  setFeedback: Dispatch<SetStateAction<TransactionFeedback | null>>
) {
  const saved = useRef(new Map<string, Notice>());
  const previous = useRef({ scope, active });
  useLayoutEffect(() => {
    const changed = previous.current.scope !== scope;
    const outgoing = previous.current.active;
    previous.current = { scope, active: changed && active?.operationKind === 'publication' ? null : active };
    if (changed) {
      // Remove the outgoing account's proof before paint. Retire actions
      // tied to an upload visit even if the same account reconnects.
      for (const [key, notice] of saved.current) if (notice.valid) saved.current.delete(key);
      setFeedback(current => (current?.operationKind === 'publication' ? null : current));
    }
    const notice = saved.current.get(scope);
    if (!notice) return;
    const id = notice.feedback.operationId;
    if (notice.valid && !notice.valid()) {
      saved.current.delete(scope);
      setFeedback(current => (current?.operationId === id ? null : current));
      return;
    }
    if (active !== null) return;
    if (!changed && outgoing?.operationKind === 'publication' && outgoing.operationId === id && outgoing.tone !== 'pending') {
      // The artist closed this result. A pending observation can only be minimized.
      saved.current.delete(scope);
      return;
    }
    setFeedback(current => current ?? { ...notice.feedback, resumeMinimized: true });
  });

  const clearFeedback = useCallback(() => saved.current.delete(scope), [scope]);
  const present = useCallback(
    (feedback: TransactionFeedback, valid?: () => boolean) => {
      const action = feedback.recoveryAction;
      const notice = { feedback, valid };
      // A stale event (e.g. a second tap on the previous Check button)
      // cannot use the next draft's visit, even for the same recording.
      if (valid && action) {
        notice.feedback = {
          ...feedback,
          recoveryAction: {
            ...action,
            run: () => {
              if (saved.current.get(scope) === notice && valid()) action.run();
            }
          }
        };
      }
      saved.current.set(scope, notice);
      if (previous.current.scope !== scope) return;
      setFeedback(current => {
        if (current && current.operationId !== feedback.operationId) return current;
        return current?.resumeMinimized ? { ...notice.feedback, resumeMinimized: true } : notice.feedback;
      });
    },
    [scope, setFeedback]
  );
  return { clearFeedback, present };
}
