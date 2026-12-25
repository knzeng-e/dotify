import { useCallback, useRef, useState } from 'react';

// A status and a busy button are private to the submitting account and
// network. Late completions can only settle their own in-memory entry.
type Editor = { status?: string; registering?: boolean };

export function usePublicationSession(scope: string) {
  const [editors, setEditors] = useState<ReadonlyMap<string, Editor>>(() => new Map());
  const active = useRef(new Set<string>());
  const patch = useCallback((change: Editor) => setEditors(previous => new Map(previous).set(scope, { ...previous.get(scope), ...change })), [scope]);
  const setRightsStatus = useCallback((status: string) => patch({ status }), [patch]);
  const editor = editors.get(scope);
  return {
    rightsStatus: editor?.status ?? 'No audio file selected',
    setRightsStatus,
    isRegistering: Boolean(editor?.registering),
    begin() {
      // Also guard a second click before React has rendered the first one.
      if (active.current.has(scope)) return null;
      active.current.add(scope);
      patch({ registering: true });
      return () => {
        active.current.delete(scope);
        patch({ registering: false });
      };
    }
  };
}
