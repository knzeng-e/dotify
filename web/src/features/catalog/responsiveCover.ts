export const RESPONSIVE_COVER_WIDTHS = [64, 160, 320, 640] as const;

export type ResponsiveCoverSources = {
  srcSet: string;
};

function variantUrl(url: string, width: number) {
  return url.replace(/\/640\.webp(?=([?#]|$))/, `/${width}.webp`);
}

/** Once laid out, both the shared cache and native recovery should request
 * the same exact variant. Keep the existing 2x density budget. */
export function measuredCoverSources(sources: string[], width: number, pixelRatio: number): string[] {
  const target = (width || 320) * Math.min(pixelRatio || 1, 2);
  const variant = RESPONSIVE_COVER_WIDTHS.find(candidate => candidate >= target) ?? 640;
  return sources.map(url => variantUrl(url, variant));
}

/**
 * New cover uploads use a stable directory layout. Legacy single-CID covers
 * return null and continue through the existing gateway/fallback path.
 */
export function responsiveCoverSources(primaryUrl: string | undefined): ResponsiveCoverSources | null {
  if (!primaryUrl || !/\/(?:cover\/)?640\.webp(?:[?#].*)?$/.test(primaryUrl)) return null;
  return {
    srcSet: RESPONSIVE_COVER_WIDTHS.map(width => `${variantUrl(primaryUrl, width)} ${width}w`).join(', ')
  };
}

/** Earlier directory pins stripped their common cover/ root. Try only the
 * known variant at the same immutable CID; never search another artist/CID. */
export function coverGatewaySources(urls: string[]): string[] {
  return urls.flatMap(url => {
    // The Bulletin relay only accepts canonical cover/ paths. Flat pins
    // predate Bulletin and are a compatibility path for ordinary IPFS.
    if (url.includes('/api/assets/ipfs/')) return [url];
    const flat = url.replace(/(\/ipfs\/[^/]+)\/cover\/(640\.webp)(?=([?#]|$))/, '$1/$2');
    return flat === url ? [url] : [url, flat];
  });
}
