import { lazy } from 'react';
import { isLoopbackRpcUrl } from '../../../shared/config/deploymentSafety';

// Keep the entire fixture, including its styles, out of production builds.
export const StudioFunding =
  import.meta.env.DEV &&
  import.meta.env.VITE_DOTIFY_ARTIST_FUNDING_REHEARSAL === 'true' &&
  typeof window !== 'undefined' &&
  isLoopbackRpcUrl(window.location.href)
    ? lazy(() => import('./StudioFunding'))
    : null;
