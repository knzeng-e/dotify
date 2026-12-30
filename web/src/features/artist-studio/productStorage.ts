import { connectProductHostIdentity, resolveProductHostConfig } from '../productHost/productHost';
import type { ProductKeyRequestSigner } from '../../services/keyService';

type Account = { evmAddress: string; productPublicKey: string };
type Port = {
  identity: () => Promise<Account>;
  request: () => Promise<{ ok: boolean; value?: readonly string[] }>;
};
export type StorageRequest = 'check-again' | 'declined' | 'unavailable' | 'changed' | 'uncertain';

// Never request auto-signing or infer a finalized grant from a Host response.
// The connected identity protects the prompt. The Host selects the storage
// slot independently and may use a different account from the artist.
const host: Port = {
  identity: () => connectProductHostIdentity(resolveProductHostConfig(import.meta.env)),
  async request() {
    const { requestResourceAllocation } = await import('@parity/product-sdk/host');
    if (typeof requestResourceAllocation !== 'function') return { ok: true, value: ['NotAvailable'] };
    return requestResourceAllocation([{ tag: 'BulletinAllowance', value: undefined }]);
  }
};
export async function requestArtistStorage(
  signer: Pick<ProductKeyRequestSigner, 'productPublicKey' | 'address'>,
  signal: AbortSignal,
  port = host
): Promise<StorageRequest> {
  const current = async () => {
    if (signal.aborted) return false;
    const account = await port.identity();
    return (
      !signal.aborted &&
      /^0x[0-9a-f]{64}$/i.test(account.productPublicKey) &&
      account.evmAddress.toLowerCase() === signer.address.toLowerCase() &&
      account.productPublicKey.toLowerCase() === signer.productPublicKey.toLowerCase()
    );
  };
  let prompted = false;
  try {
    if (!(await current())) return 'changed';
    prompted = true;
    const result = await port.request();
    if (!(await current())) return 'changed';
    if (!result.ok || result.value?.length !== 1) return 'uncertain';
    switch (result.value[0]) {
      case 'Allocated':
        return 'check-again';
      case 'Rejected':
        return 'declined';
      case 'NotAvailable':
        return 'unavailable';
      default:
        return 'uncertain';
    }
  } catch {
    return prompted ? 'uncertain' : 'unavailable';
  }
}
