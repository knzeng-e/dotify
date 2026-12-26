import { act, useLayoutEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { useArtistIdentity } from './useArtistIdentity';

it('drops a late artist lookup even after returning to the same wallet or network', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const ownerDocument = new EventTarget();
  vi.stubGlobal('window', Object.assign(new EventTarget(), { document: ownerDocument, HTMLIFrameElement: class {} }));
  const container = Object.assign(new EventTarget(), { nodeType: 1, tagName: 'DIV', ownerDocument });
  const root = createRoot(container as unknown as HTMLElement);
  let current!: ReturnType<typeof useArtistIdentity>;
  function Probe({ scope }: { scope: string }) {
    const next = useArtistIdentity(scope);
    useLayoutEffect(() => {
      current = next;
    });
    return null;
  }
  async function visit(scope: string) {
    await act(async () => root.render(<Probe scope={scope} />));
    return current;
  }
  const runtime = '0x1111111111111111111111111111111111111111';
  try {
    const first = await visit('network.1/A');
    act(() => first.setAddress(runtime));
    expect((await visit('network.1/A')).address).toBe(runtime);
    const second = await visit('network.1/B');
    expect(second.address).toBeNull();
    expect(first.isCurrent()).toBe(false);
    const returning = await visit('network.1/A');
    expect(returning.address).toBeNull();
    act(() => {
      first.setAddress(runtime);
      second.setAddress(runtime);
    });
    expect(current.address).toBeNull();
    act(() => returning.setAddress(runtime));
    expect(current.address).toBe(runtime);
    expect((await visit('network.2/A')).address).toBeNull();
    expect(returning.isCurrent()).toBe(false);
  } finally {
    act(() => root.unmount());
    vi.unstubAllGlobals();
  }
  expect(current.isCurrent()).toBe(false);
});
