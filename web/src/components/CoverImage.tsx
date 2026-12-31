import { useEffect, useMemo, useRef, useState, type CSSProperties, type ImgHTMLAttributes } from 'react';
import {
  COVER_GATEWAY_TIMEOUT_MS,
  createCoverFallbackDataUri,
  resolveCoverPresentation,
  shouldArmCoverGatewayTimeout,
  shouldUseLocalCoverFallbackAfterGatewayTimeout
} from '../features/catalog/coverArtwork';
import { coverGatewaySources, measuredCoverSources, responsiveCoverSources } from '../features/catalog/responsiveCover';
import { getGatewayUrlsForAssetRef } from '../services/pinata';
import { artworkCacheKey, discardPublicArtwork, loadPublicArtwork, matchingArtworkSources } from '../services/publicArtworkCache';

type CoverImageProps = Omit<ImgHTMLAttributes<HTMLImageElement>, 'crossOrigin' | 'src'> & {
  src: string | undefined;
  fallbackLabel?: string;
};

type CoverDelivery = { ref: string | undefined } & ({ mode: 'pending' | 'native' } | { mode: 'cached'; url: string });

export function CoverImage({
  src,
  alt = '',
  fallbackLabel,
  loading = 'lazy',
  fetchPriority,
  decoding = 'async',
  sizes,
  onError,
  onLoad,
  className,
  style,
  ...props
}: CoverImageProps) {
  const imageRef = useRef<HTMLImageElement | null>(null);
  const { sources, primaryKey, cacheFirst } = useMemo(() => {
    const sources = coverGatewaySources(getGatewayUrlsForAssetRef(src ?? ''));
    const primaryKey = sources[0] ? artworkCacheKey(sources[0]) : null;
    return { sources, primaryKey, cacheFirst: Boolean(primaryKey && responsiveCoverSources(sources[0])) };
  }, [src]);
  const fallbackSource = useMemo(
    () => createCoverFallbackDataUri(fallbackLabel || alt || 'Dotify', src || fallbackLabel || alt || 'Dotify'),
    [alt, fallbackLabel, src]
  );
  const [delivery, setDelivery] = useState<CoverDelivery>({ ref: src, mode: 'pending' });
  const [measuredSources, setMeasuredSources] = useState<string[] | null>(null);
  const [sourceIndex, setSourceIndex] = useState(0);
  const [loadedSource, setLoadedSource] = useState<string | null>(null);
  const [showLocalFallback, setShowLocalFallback] = useState(false);
  const [lazyLoadRangeSource, setLazyLoadRangeSource] = useState<string | null>(null);

  // Reset before React commits a new selection to this same image. Even one
  // render using the previous cover's native fallback can start a download.
  if (delivery.ref !== src) {
    setDelivery({ ref: src, mode: 'pending' });
    setMeasuredSources(null);
    setSourceIndex(0);
    setLoadedSource(null);
    setShowLocalFallback(false);
    setLazyLoadRangeSource(null);
  }

  useEffect(() => {
    if (loading !== 'lazy') {
      setLazyLoadRangeSource(src ?? null);
      return;
    }

    setLazyLoadRangeSource(null);
    const image = imageRef.current;
    if (!image || typeof IntersectionObserver === 'undefined') {
      setLazyLoadRangeSource(src ?? null);
      return;
    }

    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting || entry.intersectionRatio > 0)) {
        setLazyLoadRangeSource(src ?? null);
        observer.disconnect();
      }
    });
    observer.observe(image);

    return () => observer.disconnect();
  }, [loading, src]);

  const didExhaustSources = sourceIndex >= sources.length;
  const gatewaySource = cacheFirst ? measuredSources?.[sourceIndex] : sources[sourceIndex];
  const warming = cacheFirst && delivery.mode === 'pending' && !showLocalFallback && !didExhaustSources;
  const presentation = resolveCoverPresentation(gatewaySource, fallbackSource, loadedSource, didExhaustSources, showLocalFallback);
  // A native src or srcSet would start a second request even on a disk hit.
  // Keep the same img, alt and layout while the shared immutable read runs.
  const activeSource = warming ? fallbackSource : delivery.mode === 'cached' ? delivery.url : presentation.source;
  // WebKit can fetch the 640px src before applying an updated srcSet.
  const responsive = useMemo(() => (cacheFirst ? null : responsiveCoverSources(activeSource)), [activeSource, cacheFirst]);
  const isInLoadRange = loading !== 'lazy' || lazyLoadRangeSource === (src ?? null);
  const canStartGatewayTimeout = shouldArmCoverGatewayTimeout(loading, isInLoadRange);

  useEffect(() => {
    if (!isInLoadRange || !primaryKey || delivery.mode !== 'pending') return;
    let cancelled = false;
    const candidates = cacheFirst ? measuredCoverSources(sources, imageRef.current?.getBoundingClientRect().width ?? 0, window.devicePixelRatio) : sources;
    if (cacheFirst) setMeasuredSources(candidates);
    const urls = matchingArtworkSources(candidates);
    const finish = (result: CoverDelivery) => {
      if (!cancelled) setDelivery(current => (current.ref === src && current.mode === 'pending' ? result : current));
    };
    void loadPublicArtwork(urls).then(
      url => finish({ ref: src, mode: 'cached', url }),
      // Image loading without CORS remains available through the native path.
      () => finish({ ref: src, mode: 'native' })
    );
    return () => {
      cancelled = true;
    };
  }, [src, sources, isInLoadRange, primaryKey, cacheFirst, delivery.mode]);

  useEffect(() => {
    if (
      delivery.mode === 'cached' ||
      showLocalFallback ||
      !canStartGatewayTimeout ||
      !shouldUseLocalCoverFallbackAfterGatewayTimeout(gatewaySource, loadedSource, didExhaustSources)
    )
      return;

    const timeoutId = window.setTimeout(() => {
      // Start native recovery while a slow Host read can still succeed.
      // Existing native downloads continue without restarting at the deadline.
      setShowLocalFallback(true);
    }, COVER_GATEWAY_TIMEOUT_MS);

    return () => window.clearTimeout(timeoutId);
  }, [canStartGatewayTimeout, didExhaustSources, gatewaySource, loadedSource, delivery.mode, showLocalFallback]);

  const showResponsivePlaceholder = Boolean((cacheFirst || responsive) && loadedSource !== activeSource && activeSource !== fallbackSource);
  // The local artwork is immediate and works offline. Do not fetch a second
  // remote placeholder while the actual cover is already loading: older pins
  // may omit it, adding a 404 and competing with audio for a connection.
  const fallbackBackground = !warming && (presentation.showFallbackBackground || showResponsivePlaceholder) ? `url("${fallbackSource}")` : null;
  const localFallbackStyle: CSSProperties | undefined = fallbackBackground
    ? {
        backgroundImage: fallbackBackground,
        backgroundPosition: 'center',
        backgroundRepeat: 'no-repeat',
        backgroundSize: 'cover'
      }
    : undefined;

  return (
    <img
      {...props}
      {...(fetchPriority && { fetchpriority: fetchPriority })}
      ref={imageRef}
      src={activeSource}
      srcSet={responsive?.srcSet}
      sizes={responsive ? (sizes ?? '320px') : sizes}
      alt={alt}
      className={['cover-image', className].filter(Boolean).join(' ')}
      data-cover-loaded={activeSource === fallbackSource || loadedSource === activeSource || presentation.showFallbackBackground || showResponsivePlaceholder}
      data-cover-fallback={warming || presentation.showFallbackBackground || undefined}
      loading={loading}
      decoding={decoding}
      style={localFallbackStyle ? { ...style, ...localFallbackStyle } : style}
      onLoad={event => {
        if (warming) return;
        if (cacheFirst && delivery.mode === 'pending' && activeSource !== fallbackSource) setDelivery({ ref: src, mode: 'native' });
        setLoadedSource(activeSource);
        setShowLocalFallback(false);
        onLoad?.(event);
      }}
      onError={event => {
        if (warming || (delivery.mode === 'cached' && event.currentTarget.currentSrc && event.currentTarget.currentSrc !== delivery.url)) return;
        onError?.(event);
        if (delivery.mode === 'cached') {
          // Decoding failures or a Host policy rejecting blob URLs must not
          // strand the image on its cached source; resume native loading.
          discardPublicArtwork(delivery.url);
          setDelivery({ ref: src, mode: 'native' });
          setShowLocalFallback(true);
          return;
        }
        if (!didExhaustSources && activeSource !== fallbackSource) setSourceIndex(sourceIndex + 1);
      }}
    />
  );
}
