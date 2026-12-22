import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, expect, it, vi } from 'vitest';
import { UiFeedbackProvider } from '../../app/providers/UiFeedbackProvider';
import type { CatalogTrack } from '../../shared/types';
import { FavoriteButton, FavoritesProvider } from './Favorites';

const track = { id: 'release-1', title: 'Echo' } as CatalogTrack;

function renderHeart(compact: boolean) {
  return renderToStaticMarkup(
    <UiFeedbackProvider>
      <FavoritesProvider>
        <FavoriteButton track={track} compact={compact} />
      </FavoritesProvider>
    </UiFeedbackProvider>
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

it('keeps the dock and the player in sync by release id, including same-title recordings', () => {
  const getItem = vi.fn().mockReturnValue(JSON.stringify([track.id]));
  vi.stubGlobal('localStorage', { getItem });
  for (const compact of [false, true]) {
    const html = renderHeart(compact);
    expect(html).toContain('aria-label="Favorite Echo on this device"');
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain('title="Remove from favorites"');
  }
  expect(getItem).toHaveBeenCalledWith('dotify.favorites.v1');
  getItem.mockReturnValue(JSON.stringify(['release-2']));
  expect(renderHeart(true)).toContain('aria-pressed="false"');
});

it('still offers a local heart when browser storage is blocked', () => {
  vi.stubGlobal('localStorage', {
    getItem() {
      throw new Error('Storage disabled');
    }
  });
  expect(renderHeart(false)).toContain('aria-pressed="false"');
});

it('does not expose a broken control outside the listener shell', () => {
  expect(renderToStaticMarkup(<FavoriteButton track={track} compact />)).toBe('');
});
