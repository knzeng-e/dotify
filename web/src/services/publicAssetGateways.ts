// Public read configuration shared by the IPFS resolver and artwork cache.
// A URL supplied by an artist or Room never changes this list.
export const API_URL = (import.meta.env.VITE_DOTIFY_API_URL as string | undefined)?.replace(/\/$/, '');
export const PINATA_PUBLIC_GATEWAY = 'https://gateway.pinata.cloud';
export const GATEWAY = (import.meta.env.VITE_PINATA_GATEWAY as string | undefined)?.trim() || PINATA_PUBLIC_GATEWAY;
export const READ_GATEWAYS = (import.meta.env.VITE_IPFS_READ_GATEWAYS as string | undefined)
  ?.split(',')
  .map(gateway => gateway.trim())
  .filter(Boolean);

const FALLBACK_GATEWAYS = ['https://ipfs.io', 'https://dweb.link', 'https://devnet-ipfs.api.polkadotcommunity.foundation'];
const RETIRED_GATEWAY_HOSTS = new Set(['bulletin-kubo.tservices.es', 'paseo-ipfs.polkadot.io']);

export function isRetiredGateway(url: string): boolean {
  try {
    return RETIRED_GATEWAY_HOSTS.has(new URL(url).hostname.toLowerCase());
  } catch {
    return false;
  }
}

export const PUBLIC_GATEWAYS = [GATEWAY, PINATA_PUBLIC_GATEWAY, ...(READ_GATEWAYS ?? []), ...FALLBACK_GATEWAYS].filter(gateway => !isRetiredGateway(gateway));
