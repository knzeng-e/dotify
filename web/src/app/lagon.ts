// Decide once, before mounting the playback providers. Packaged links always use Lagon.
export const lagonEnabled = !(
  import.meta.env.DEV && typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('ui') === 'classic'
);
