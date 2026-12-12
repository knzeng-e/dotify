// Fixed at boot. Switching views must never replace a provider or restart audio.
export const lagonEnabled =
  import.meta.env.VITE_DOTIFY_LAGON_PREVIEW === '1' ||
  (import.meta.env.DEV && typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('ui') === 'lagon');
