import { act, StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { useVisibleRefresh } from './useVisibleRefresh';

it('does one remote read per visible visit even with a Strict Mode setup and teardown', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const ownerDocument = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  vi.stubGlobal('document', ownerDocument);
  vi.stubGlobal('window', Object.assign(new EventTarget(), { document: ownerDocument, HTMLIFrameElement: class {} }));
  const container = Object.assign(new EventTarget(), { nodeType: 1, tagName: 'DIV', ownerDocument });
  const root = createRoot(container as unknown as HTMLElement);
  const refresh = vi.fn(async (scope: string) => {
    void scope;
  });
  function Probe({ scope }: { scope: string }) {
    useVisibleRefresh(() => refresh(scope), scope);
    return null;
  }
  try {
    await act(async () =>
      root.render(
        <StrictMode>
          <Probe scope='a' />
        </StrictMode>
      )
    );
    expect(refresh).toHaveBeenCalledExactlyOnceWith('a');
    ownerDocument.visibilityState = 'hidden';
    await act(async () =>
      root.render(
        <StrictMode>
          <Probe scope='b' />
        </StrictMode>
      )
    );
    expect(refresh).toHaveBeenCalledTimes(1);
    ownerDocument.visibilityState = 'visible';
    await act(async () => {
      ownerDocument.dispatchEvent(new Event('visibilitychange'));
    });
    expect(refresh).toHaveBeenCalledTimes(2);
    expect(refresh).toHaveBeenLastCalledWith('b');
  } finally {
    act(() => root.unmount());
    vi.unstubAllGlobals();
  }
});
