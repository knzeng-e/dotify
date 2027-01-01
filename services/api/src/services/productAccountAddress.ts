// Shared by signature verification and by offline monitor policy checks.
// Keep this independent of API configuration, session state and RPC.
import { keccak_256 } from '@noble/hashes/sha3';

export const PRODUCT_PUBLIC_KEY_BYTES = 32;
const H160_BYTES = 20;
const EVM_DERIVED_MARKER = 0xee;

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map(byte => byte.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * True when the 32-byte account id is a pallet-revive EVM-derived account
 * (a 20-byte H160 padded with 0xee). Such an account is not a native
 * sr25519 keypair, so it can never legitimately produce a Product signature.
 */
export function isEvmDerivedAccountId(publicKey: Uint8Array): boolean {
  return publicKey.slice(H160_BYTES).every(byte => byte === EVM_DERIVED_MARKER);
}

/**
 * Match Product SDK / pallet-revive AccountId32 -> H160 derivation:
 * native Substrate accounts use keccak256(publicKey), last 20 bytes; accounts
 * already derived from H160 strip the trailing 0xee padding.
 */
export function deriveProductAccountH160(publicKey: Uint8Array): `0x${string}` {
  if (publicKey.length !== PRODUCT_PUBLIC_KEY_BYTES) {
    throw new Error(`Expected ${PRODUCT_PUBLIC_KEY_BYTES}-byte Product public key`);
  }

  const addressBytes = isEvmDerivedAccountId(publicKey) ? publicKey.slice(0, H160_BYTES) : keccak_256(publicKey).slice(PRODUCT_PUBLIC_KEY_BYTES - H160_BYTES);
  return `0x${bytesToHex(addressBytes)}`;
}
