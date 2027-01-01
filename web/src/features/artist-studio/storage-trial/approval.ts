import type { SignerManager } from '@parity/product-sdk/wallet';
import { bytesToHex } from 'viem';
import { digest, expectedCall, network, number, requireTrial, type Digest, type Item } from './fixture';
import type { Intent } from './session';

type TrialRequest = {
  publicKey: string;
  intent: Intent;
  item: Item;
  before: { number: number; hash: Digest; metadata: Uint8Array };
  check: () => void;
};

// The client encodes the call again at its best block. Compare that request
// with the artist's choice before allowing a prompt. A retained function
// may remain callable even after the manager has been destroyed.
export function trialApproval(signer: NonNullable<ReturnType<SignerManager['getSigner']>>, { publicKey, intent, item, before, check }: TrialRequest) {
  const callData = bytesToHex(expectedCall(intent.op, item));
  const metadata = bytesToHex(before.metadata);
  const options = Object.freeze({
    nonce: intent.nonce,
    tip: 0n,
    mortality: Object.freeze({ mortal: true, period: 64, at: Object.freeze({ number: before.number, hash: before.hash }) })
  });
  let asked = false;
  const scoped = new Proxy(signer, {
    apply(target, receiver, args) {
      check();
      requireTrial(!asked && bytesToHex(target.publicKey) === publicKey);
      const [payload, opts, , mocked] = args;
      const context = payload.context;
      requireTrial(
        opts === options &&
          mocked === false &&
          payload.version === 1 &&
          payload.signer === null &&
          payload.txExtVersion === null &&
          Array.isArray(payload.extensions) &&
          payload.extensions.length === 0 &&
          payload.callData === callData &&
          context.genesisHash === network &&
          context.metadata === metadata &&
          number(context.bestBlockHeight) &&
          context.bestBlockHeight >= before.number &&
          context.bestBlockHeight - intent.after <= 10 &&
          digest(context.bestBlockHash) &&
          (context.bestBlockHeight !== before.number || context.bestBlockHash === before.hash)
      );
      asked = true;
      return Reflect.apply(target, receiver, args);
    }
  });
  return { scoped, options };
}
