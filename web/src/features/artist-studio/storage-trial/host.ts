import { trialApproval } from './approval';
import { awaitSignature, declinedByArtist } from '../hostDecision';
import { bytesToHex, hexToBytes } from 'viem';
import { CID } from 'multiformats/cid';
import { createProductSignerManager } from '../../runtime/productRuntimeSigner';
import { requireProductTransactionHost } from '../../productHost/productTransactionHost';
import { connectProductHostIdentity, resolveProductHostConfig } from '../../productHost/productHost';
import { hashBytes } from '../../../shared/utils/hash';
import { expectedCall, network, number, product, requireTrial, trialGraph, digest, type Item } from './fixture';
import { assertMetadata, binary, checkReceipt, sameBytes, signedOperation } from './verify';
import { recoverReceipt } from './receipt';
import { approvedStep, nextStep, type Entry, type Scope, type Snapshot, type TrialPort } from './session';

function positive(v: unknown) {
  requireTrial(number(v) && v > 0);
  return v;
}
function unsigned(v: unknown) {
  requireTrial(typeof v === 'bigint' && v >= 0n && v <= (1n << 64n) - 1n);
  return v;
}
export function counters(input: unknown) {
  const g = input as Record<string, unknown>;
  const grantEnd = positive(g.expires_at);
  const a = g.transactions_allowance,
    u = g.transactions_used;
  requireTrial(number(a) && number(u) && a >= u);
  const limit = unsigned(g.bytes_allowance),
    used = unsigned(g.bytes_used),
    permanent = unsigned(g.bytes_permanent_used);
  requireTrial(limit >= used && limit >= permanent);
  return { ops: a - u, store: limit - used, renew: limit - permanent, grantEnd };
}
export function lookupItem(
  item: Item,
  head: number,
  position: unknown,
  rows: unknown,
  retention: number,
  registration: unknown,
  account: string,
  eligible: unknown
): Entry | null {
  if (position === undefined) {
    requireTrial(registration === undefined);
    return null;
  }
  requireTrial(Array.isArray(position) && position.length === 2);
  const [height, index] = position;
  requireTrial(number(height) && height <= head && number(index) && Array.isArray(rows) && rows.length <= 4096 && rows[index]);
  const entry = rows[index];
  requireTrial(
    binary(entry.content_hash) === item.digest &&
      entry.hashing?.type === 'Blake2b256' &&
      (entry.cid_codec === BigInt(item.codec) || entry.cid_codec === item.codec) &&
      entry.size === item.data.length
  );
  const expires = height + retention;
  requireTrial(number(expires));
  if (expires <= head) {
    requireTrial(registration === undefined);
    return null;
  }
  if (registration === undefined) {
    requireTrial(typeof eligible === 'boolean');
    return { height, position: index, expires, registration: 'none', eligible };
  }
  const reg = registration as Record<string, unknown>;
  requireTrial(typeof reg.account === 'string' && typeof reg.paid === 'boolean' && typeof reg.recurring === 'boolean');
  return {
    height,
    position: index,
    expires,
    registration: reg.account !== account || !reg.recurring ? 'other' : reg.paid ? 'prepaid' : 'ongoing',
    eligible: false
  };
}
export async function trialHost(s: Scope, signal: AbortSignal): Promise<TrialPort> {
  signal.throwIfAborted();
  const config = resolveProductHostConfig(import.meta.env);
  requireTrial(config.productId === product && /^0x[0-9a-f]{40}$/.test(s.owner));
  const expected = s.owner as `0x${string}`;
  await requireProductTransactionHost();
  const [sdk, desc, address] = await Promise.all([
    import('@parity/product-sdk/chain'),
    import('@parity/product-sdk-descriptors/devnet-bulletin'),
    import('@parity/product-sdk/address')
  ]);
  const publicKey = hexToBytes(s.publicKey);
  requireTrial(address.deriveH160(publicKey).toLowerCase() === s.owner);
  const account = address.ss58Encode(publicKey, 42);
  const checkAccount = async () => {
    signal.throwIfAborted();
    const active = await connectProductHostIdentity(config);
    signal.throwIfAborted();
    requireTrial(active.evmAddress.toLowerCase() === s.owner && active.productPublicKey.toLowerCase() === s.publicKey);
  };
  await checkAccount();
  const client = await sdk.createChainClient({ chains: { bulletin: desc.devnet_bulletin } });
  try {
    const raw = client.raw.bulletin,
      spec = await raw.getChainSpecData();
    requireTrial(spec.genesisHash === network);
    // The installed devnet descriptor predates the DataRenewal pallet. Use
    // only this Host-routed chain, with live metadata pinned before every call.
    const api = raw.getUnsafeApi();
    const tip = async (owner: AbortSignal) => {
      owner.throwIfAborted();
      const at = await raw.getFinalizedBlock();
      owner.throwIfAborted();
      requireTrial(digest(at.hash) && number(at.number));
      const metadata = await raw.getMetadata(at.hash, owner);
      await assertMetadata(metadata);
      owner.throwIfAborted();
      return { metadata, hash: at.hash, number: at.number };
    };
    const graph = trialGraph(s.id);
    const readAt = async (owner: AbortSignal, tipInfo: Awaited<ReturnType<typeof tip>>): Promise<Snapshot> => {
      owner.throwIfAborted();
      const at = tipInfo.hash,
        head = tipInfo.number,
        opts = { at, signal: owner };
      const storage = api.query.TransactionStorage,
        renewal = api.query.DataRenewal;
      const calls = api.apis.BulletinTransactionStorageApi;
      const [life, auth, available, spent, nonce] = await Promise.all([
        storage.RetentionPeriod.getValue(opts),
        calls.account_authorization(account, opts),
        api.constants.DataRenewal.MaxPermanentStorageSize(),
        renewal.PermanentStorageUsed.getValue(opts),
        api.apis.AccountNonceApi.account_nonce(account, opts)
      ]);
      const retention = positive(life),
        shared = unsigned(available) - unsigned(spent);
      requireTrial(number(nonce) && shared >= 0n);
      const inventory: Snapshot['inventory'] = {};
      // Only the five fixed trial blocks. Read them together so the wallet
      // check does not need fifteen serial round trips to the Host.
      await Promise.all(
        graph.map(async item => {
          owner.throwIfAborted();
          const [position, record] = await Promise.all([
            storage.TransactionByContentHash.getValue(item.digest, opts),
            renewal.Renewals.getValue(item.digest, opts)
          ]);
          let rows: unknown, eligible: unknown;
          if (position !== undefined) {
            owner.throwIfAborted();
            requireTrial(Array.isArray(position) && number(position[0]) && position[0] <= head);
            rows = await storage.Transactions.getValue(position[0], opts);
            owner.throwIfAborted();
            if (record === undefined) eligible = await calls.can_renew(account, { type: 'ContentHash', value: item.digest }, opts);
          }
          inventory[item.digest] = lookupItem(item, head, position, rows, retention, record, account, eligible);
        })
      );
      return { head, at, genesis: spec.genesisHash, publicKey: s.publicKey, nonce, retention, inventory, shared, ...counters(auth) };
    };
    return {
      async inspect(owner) {
        await checkAccount();
        const read = await readAt(owner, await tip(owner));
        await checkAccount();
        owner.throwIfAborted();
        return read;
      },
      destroy: () => client.destroy(),
      async receipt(intent, submission, read, owner) {
        await checkAccount();
        const item = graph.find(candidate => candidate.digest === intent.hash);
        requireTrial(item);
        // PAPI releases an older block after its last read. A later body
        // or metadata lookup would then require archive support. Keep the
        // tip and at most seven other blocks only for this check.
        const held = new Map<string, () => void>();
        const hold = (hash: string) => {
          owner.throwIfAborted();
          if (!held.has(hash)) held.set(hash, raw.hodlBlock(hash));
        };
        let receipt;
        try {
          hold(read.at);
          receipt = await recoverReceipt(
            account,
            item,
            intent,
            submission,
            read,
            {
              blockAt: height => api.query.System.BlockHash.getValue(height, { at: read.at, signal: owner }),
              nonceAt: at => {
                hold(at);
                return api.apis.AccountNonceApi.account_nonce(account, { at, signal: owner });
              },
              header: at => raw.getBlockHeader(at, owner),
              metadata: at => raw.getMetadata(at, owner),
              body: at => raw.getBlockBody(at, owner),
              events: at => api.query.System.Events.getValue({ at, signal: owner })
            },
            owner
          );
        } finally {
          for (const release of held.values()) release();
        }
        owner.throwIfAborted();
        await checkAccount();
        owner.throwIfAborted();
        return receipt;
      },
      async send({ choice, book, read, onSubmitting }, owner) {
        let submitted = false;
        try {
          owner.throwIfAborted();
          const authorize = (snapshot: Snapshot) => {
            const now = Date.now();
            return approvedStep(choice, nextStep(s, book, snapshot, now), snapshot, now);
          };
          const { intent, item } = authorize(read);
          const manager = await createProductSignerManager({ publicKey: s.publicKey, evmAddress: expected, productId: product });
          try {
            const signer = manager.getSigner();
            requireTrial(signer && bytesToHex(signer.publicKey) === s.publicKey);
            await checkAccount();
            const before = await tip(owner);
            requireTrial(
              before.number >= read.head &&
                before.number - choice.intent.after <= 10 &&
                (before.number !== read.head || before.hash === read.at) &&
                (await api.apis.AccountNonceApi.account_nonce(account, { at: before.hash, signal: owner })) === intent.nonce
            );
            const tx =
              intent.op === 'store'
                ? api.tx.TransactionStorage.store_with_cid_config({
                    data: item.data,
                    cid: { codec: BigInt(item.codec), hashing: { type: 'Blake2b256', value: undefined } }
                  })
                : intent.op === 'enable'
                  ? api.tx.DataRenewal.enable_auto_renew({ content_hash: item.digest })
                  : api.tx.DataRenewal.disable_auto_renew({ content_hash: item.digest });
            requireTrial(sameBytes(await tx.getEncodedData(), expectedCall(intent.op, item)));
            await checkAccount();
            authorize(read);
            owner.throwIfAborted();
            let encoded: Uint8Array;
            try {
              const signed = await awaitSignature(owner, choice.expires, stillOpen => {
                const { scoped, options } = trialApproval(signer, {
                  publicKey: s.publicKey,
                  intent,
                  item,
                  before,
                  check() {
                    requireTrial(stillOpen() && !signal.aborted);
                    authorize(read);
                  }
                });
                return tx.create(scoped, options);
              });
              requireTrial(signed instanceof Uint8Array && signed.length <= 4096);
              encoded = Uint8Array.from(signed);
            } catch (e) {
              if (declinedByArtist(e)) {
                owner.throwIfAborted();
                await checkAccount();
                owner.throwIfAborted();
                return 'declined';
              }
              throw e;
            }
            signedOperation(before.metadata, encoded, account, intent, item);
            // Renewal can spend allowance without changing the artist nonce.
            // Recompute the same ask from a single fresh finalized view, then
            // check identity and the original review deadline after all reads.
            authorize(read);
            await checkAccount();
            const latest = await tip(owner);
            requireTrial(
              sameBytes(before.metadata, latest.metadata) &&
                latest.number >= before.number &&
                latest.number - choice.intent.after <= 10 &&
                (latest.number !== before.number || latest.hash === before.hash)
            );
            const fresh = await readAt(owner, latest);
            const current = await raw.getFinalizedBlock();
            requireTrial(current.number === fresh.head && current.hash === fresh.at);
            await checkAccount();
            // An account lookup may wait for the user while renewals consume
            // quota. Do not send against a view from before that interaction.
            const settled = await raw.getFinalizedBlock();
            requireTrial(settled.number === fresh.head && settled.hash === fresh.at);
            authorize(fresh);
            owner.throwIfAborted();
            const txHash = hashBytes(encoded);
            onSubmitting({ tx: txHash, head: fresh.head, at: fresh.at });
            authorize(fresh);
            owner.throwIfAborted();
            submitted = true;
            const result = await raw.submit(encoded);
            owner.throwIfAborted();
            requireTrial(result.txHash === txHash);
            const receipt = checkReceipt(intent, account, result);
            requireTrial(receipt.height > fresh.head);
            const body = await raw.getBlockBody(receipt.at, owner);
            owner.throwIfAborted();
            requireTrial(sameBytes(body[receipt.index], encoded));
            return receipt;
          } finally {
            manager.destroy();
          }
        } catch (e) {
          if (!submitted) return 'not-sent';
          throw e;
        }
      }
    };
  } catch (e) {
    client.destroy();
    throw e;
  }
}

// Explicit independent read, without an external HTTP fallback or the
// application playback cache. No keys or private catalog paths are used.
export async function retrieveGraph(s: Scope, signal: AbortSignal) {
  const { createBulletinHostBlockReader, bulletinHostMediaDeps } = await import('../../catalog/bulletinHostMedia');
  const read = createBulletinHostBlockReader(bulletinHostMediaDeps);
  for (const item of trialGraph(s.id)) {
    const bytes = await read(CID.parse(item.cid), signal);
    requireTrial(sameBytes(item.data, bytes));
  }
}
