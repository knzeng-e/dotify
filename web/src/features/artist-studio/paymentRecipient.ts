import { isAddress, zeroAddress } from 'viem';

// MusicRoyalties recipients must be payable accounts. The artist's own
// smart runtime cannot send a royalty to itself.
export function paymentRecipientError(address: string, runtime?: string | null): string | null {
  if (!isAddress(address)) return 'Enter the full payment address this person gave you.';
  if (address === zeroAddress || address.toLowerCase() === runtime?.toLowerCase())
    return 'This address can’t receive a share. Use the recipient’s payment address.';
  return null;
}
