// Only the separate local Vite rehearsal can instantiate the fixture authority.
// Neither a URL parameter, a catalog entry nor a saved receipt enables it.
export const pilotEnabled = import.meta.env?.DEV && import.meta.env.MODE === 'artist-month';
