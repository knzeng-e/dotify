import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Address } from 'viem';

// Loading a runtime is deliberately deferred outside Studio and You. A
// different account must never inherit the last visit's runtime in the meantime.
export function useArtistIdentity(scope: string) {
  const visit = useMemo(() => ({ scope }), [scope]);
  const active = useRef<typeof visit | null>(visit);
  const [resolved, setResolved] = useState<{ visit: typeof visit; address: Address } | null>(null);

  useLayoutEffect(() => {
    active.current = visit;
    return () => {
      active.current = null;
    };
  }, [visit]);

  function isCurrent() {
    return active.current === visit;
  }
  function setAddress(address: Address | null) {
    if (isCurrent()) setResolved(address ? { visit, address } : null);
  }
  return { address: resolved?.visit === visit ? resolved.address : null, setAddress, isCurrent };
}
