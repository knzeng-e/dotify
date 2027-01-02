import { describe, expect, it, vi } from 'vitest';
import { zeroAddress, zeroHash, type Hash } from 'viem';
import { runContribution, recoverSavedContribution, saveNativeContributionBlock, contributionStorageKey, type ContributionIntent } from './contributionFlow';
import { ContributionRevertedError, contributionId, type ContributionReceipt } from './contributions';
import { SupportNotSubmittedError } from '../payments/supportPayment';
import { createProductCdmRuntimeWriter } from '../runtime/productCdmRuntimeAdapter';
import type { NativeContributionBlock } from '../runtime/runtimePorts';

function fixture() {
  const data = new Map<string, string>();
  const storage = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
    removeItem: (key: string) => {
      data.delete(key);
    }
  };
  const hash = `0x${'1'.repeat(64)}` as Hash;
  const intent: ContributionIntent = {
    network: 42,
    sender: zeroAddress,
    runtime: zeroAddress,
    amount: 10n,
    proof: '0x',
    context: { contentHash: zeroHash, intentId: hash, room: zeroHash, host: zeroAddress, expiresAt: 1000n },
    quote: { digest: hash, campaign: zeroHash, attestor: zeroAddress, recipients: [zeroAddress], amounts: [10n], roles: [0] }
  };
  const receipt: ContributionReceipt = {
    id: contributionId(intent.sender, hash),
    runtime: zeroAddress,
    contentHash: zeroHash,
    sender: zeroAddress,
    amount: 10n,
    host: zeroAddress,
    room: zeroHash,
    campaign: zeroHash,
    timestamp: 1000,
    transactionHash: hash,
    shares: []
  };
  const wallet = vi.fn(async () => hash);
  return {
    intent,
    storage,
    receipt,
    wallet,
    send: vi.fn(async (beginSubmission: () => void) => {
      beginSubmission();
      return wallet();
    }),
    confirm: vi.fn(async () => receipt),
    recover: vi.fn(async () => undefined as ContributionReceipt | undefined),
    currentAccount: () => true
  };
}
describe('persistent contributions', () => {
  it('only journals at wallet handoff, even during a slow Room reconfirmation', async () => {
    const input = fixture();
    const key = contributionStorageKey(input.intent);
    const wallet = vi.fn(async () => input.receipt.transactionHash);
    const seen: (string | null)[] = [];
    const result = await runContribution({
      ...input,
      send: async beginSubmission => {
        seen.push(input.storage.getItem(key));
        await Promise.resolve();
        seen.push(input.storage.getItem(key));
        beginSubmission();
        seen.push(input.storage.getItem(key));
        return wallet();
      }
    });
    expect(seen.slice(0, 2)).toEqual([null, null]);
    expect(seen[2]).toContain(input.receipt.id);
    expect(wallet).toHaveBeenCalledOnce();
    expect(result.status).toBe('confirmed');
  });
  it('never sends if another tab made a reservation during the Room recheck', async () => {
    const input = fixture();
    const key = contributionStorageKey(input.intent);
    const existing = JSON.stringify({ id: zeroHash, amount: '17' });
    const wallet = vi.fn(async () => input.receipt.transactionHash);
    const result = await runContribution({
      ...input,
      send: async beginSubmission => {
        input.storage.setItem(key, existing);
        beginSubmission();
        return wallet();
      }
    });
    expect(wallet).not.toHaveBeenCalled();
    expect(result).toMatchObject({ status: 'uncertain', id: zeroHash });
    expect(input.storage.getItem(key)).toBe(existing);
  });
  it('a stale payer loses the right to hand off without leaving a pending journal', async () => {
    const input = fixture();
    const key = contributionStorageKey(input.intent);
    let active = true;
    const wallet = vi.fn(async () => input.receipt.transactionHash);
    const result = await runContribution({
      ...input,
      currentAccount: () => active,
      send: async beginSubmission => {
        active = false;
        beginSubmission();
        return wallet();
      }
    });
    expect(wallet).not.toHaveBeenCalled();
    expect(result.status).toBe('failed');
    expect(input.storage.getItem(key)).toBeNull();
  });

  it.each(['submit', 'recover'])('keeps the paying listener’s review available when navigation retires the %s observer', async mode => {
    const input = fixture();
    const scope = input.intent;
    const key = contributionStorageKey(scope);
    let active = true;
    const check = {
      ...input,
      scope,
      currentAccount: () => active,
      confirm: vi.fn(async () => {
        active = false;
        return input.receipt;
      })
    };
    if (mode === 'recover') {
      await runContribution({ ...input, confirm: vi.fn().mockRejectedValue(new Error('Still pending')) });
      await recoverSavedContribution(check);
    } else await runContribution(check);
    expect(input.send).toHaveBeenCalledOnce();
    expect(check.confirm).toHaveBeenCalledOnce();
    expect(input.storage.getItem(key)).toContain(input.receipt.transactionHash);
    expect(input.storage.getItem(key)).not.toContain('announcement');
    expect(input.storage.getItem(contributionStorageKey({ ...scope, sender: `0x${'2'.repeat(40)}` }))).toBeNull();
    expect(input.storage.getItem(contributionStorageKey({ ...scope, context: { contentHash: input.receipt.transactionHash } }))).toBeNull();
    const result = await recoverSavedContribution({ ...input, scope });
    expect(result).toMatchObject({ status: 'confirmed', receipt: input.receipt });
    expect(input.storage.getItem(key)).toBeNull();
    expect(input.send).toHaveBeenCalledOnce();
  });
  it.each([true, false])('shares a pending check with the returning payer only while they are still here (watching %s)', async watching => {
    const input = fixture();
    const scope = input.intent;
    const key = contributionStorageKey(scope);
    let awake = true;
    const submit = runContribution({
      ...input,
      currentAccount: () => awake,
      confirm: async () => {
        awake = false;
        return input.receipt;
      }
    });
    const receipt = recoverSavedContribution({ ...input, scope, currentAccount: () => watching });
    const results = await Promise.all([submit, receipt]);
    expect(results[0]).toMatchObject({ status: 'confirmed' });
    expect(input.send).toHaveBeenCalledOnce();
    expect(input.confirm).not.toHaveBeenCalled();
    expect(input.storage.getItem(key) === null).toBe(watching);
  });
  it('persists the finalized native block and reuses it on recovery without sending again', async () => {
    const input = fixture();
    const nativeBlock = { number: 123, hash: input.receipt.transactionHash, index: 2 };
    const send = vi.fn(async (beginSubmission: () => void) => {
      beginSubmission();
      return { hash: input.receipt.transactionHash, nativeBlock };
    });
    input.confirm.mockRejectedValueOnce(new Error('read-back interrupted'));
    expect((await runContribution({ ...input, send })).status).toBe('uncertain');
    expect((await recoverSavedContribution({ ...input, scope: input.intent })).status).toBe('confirmed');
    expect(input.confirm).toHaveBeenLastCalledWith(input.receipt.transactionHash, input.receipt.id, nativeBlock);
    expect(send).toHaveBeenCalledTimes(1);
  });
  it.each([
    ['missing', undefined],
    ['invalid number', { number: -1, hash: zeroHash, index: 0 }],
    ['invalid index', { number: 123, hash: zeroHash, index: -1 }],
    ['invalid hash', { number: 123, hash: 'invalid', index: 0 }]
  ])('keeps the Product hash with %s block metadata and recovers without another send', async (_label, block) => {
    const input = fixture();
    const tx = vi.fn(async () => ({ ok: true as const, value: { ok: true, txHash: input.receipt.transactionHash, block } }));
    const writer = createProductCdmRuntimeWriter({
      nativeTokenDecimals: 10,
      contracts: { getDirectoryContract: () => ({}), getFactoryContract: () => ({}), getRuntimeContract: () => ({ musicGiftContribute: { tx } }) }
    });
    const send = vi.fn(async (beginSubmission: () => void) => {
      let nativeBlock: NativeContributionBlock | undefined;
      const hash = await writer.contributionCall!(
        input.intent.runtime,
        'musicGiftContribute',
        [],
        undefined,
        block => {
          nativeBlock = block;
        },
        undefined,
        async () => beginSubmission()
      );
      return { hash, nativeBlock };
    });
    const confirm = vi.fn(async (_hash: Hash, _id: Hash, nativeBlock?: NativeContributionBlock) => {
      if (!nativeBlock) throw new Error('This Product transaction needs its receipt block.');
      return input.receipt;
    });
    expect(await runContribution({ ...input, send, confirm })).toMatchObject({ status: 'uncertain', hash: input.receipt.transactionHash });
    const saved = JSON.parse(input.storage.getItem(contributionStorageKey(input.intent))!);
    expect(saved.hash).toBe(input.receipt.transactionHash);
    expect(saved.nativeBlock).toBeUndefined();
    expect(await recoverSavedContribution({ ...input, scope: input.intent, confirm })).toMatchObject({
      status: 'uncertain',
      hash: input.receipt.transactionHash
    });
    expect(input.recover).not.toHaveBeenCalled();
    saveNativeContributionBlock(input.intent, 123, input.storage);
    expect(await recoverSavedContribution({ ...input, scope: input.intent, confirm })).toMatchObject({ status: 'confirmed' });
    expect(confirm).toHaveBeenLastCalledWith(input.receipt.transactionHash, input.receipt.id, { number: 123 });
    expect(send).toHaveBeenCalledTimes(1);
    expect(tx).toHaveBeenCalledTimes(1);
    expect(input.storage.getItem(contributionStorageKey(input.intent))).toBeNull();
  });
  it('adds a block hint to an older native payment without changing its amount, ID or hash', async () => {
    const input = fixture();
    input.confirm.mockRejectedValueOnce(new Error('missing native block'));
    await runContribution(input);
    const original = JSON.parse(input.storage.getItem(contributionStorageKey(input.intent))!);
    saveNativeContributionBlock(input.intent, 123, input.storage);
    expect(JSON.parse(input.storage.getItem(contributionStorageKey(input.intent))!)).toEqual({ ...original, nativeBlock: { number: 123 } });
    await expect(recoverSavedContribution({ ...input, scope: input.intent })).resolves.toMatchObject({ status: 'confirmed' });
    expect(input.send).toHaveBeenCalledTimes(1);
    expect(input.confirm).toHaveBeenLastCalledWith(input.receipt.transactionHash, input.receipt.id, { number: 123 });
  });
  it('recovers after reload without resubmitting, even if the requested amount changed', async () => {
    const input = fixture();
    input.confirm.mockRejectedValueOnce(new Error('timeout'));
    const interrupted = await runContribution(input);
    expect(interrupted).toMatchObject({
      status: 'uncertain',
      message: expect.stringContaining('still being checked'),
      technicalMessage: 'timeout'
    });
    expect(input.storage.getItem(contributionStorageKey(input.intent))).toContain(input.receipt.transactionHash);
    expect((await runContribution({ ...input, intent: { ...input.intent, amount: 99n } })).receipt?.amount).toBe(10n);
    expect(input.send).toHaveBeenCalledTimes(1);
  });
  it('never resends an uncertain transaction without a hash', async () => {
    const input = fixture();
    input.wallet.mockRejectedValueOnce(new Error('host disconnected'));
    await runContribution(input);
    await runContribution(input);
    expect(input.send).toHaveBeenCalledTimes(1);
    expect(input.recover).toHaveBeenCalledTimes(1);
    input.recover.mockResolvedValueOnce(input.receipt);
    expect((await runContribution(input)).status).toBe('confirmed');
  });
  it('preserves the original host timeout through empty read-back, later RPC errors and reload', async () => {
    const input = fixture();
    const timeout = 'Transaction timed out after 300s. The transaction may still be processing on-chain.';
    input.wallet.mockRejectedValueOnce(new Error(timeout));
    const expected = { status: 'uncertain', technicalMessage: timeout, id: input.receipt.id, hash: undefined };
    expect(await runContribution(input)).toMatchObject(expected);
    expect(await runContribution(input)).toMatchObject(expected);
    input.recover.mockRejectedValueOnce(new Error('Read RPC unavailable'));
    const recovery = { scope: input.intent, storage: input.storage, confirm: input.confirm, recover: input.recover, currentAccount: input.currentAccount };
    expect(await recoverSavedContribution(recovery)).toMatchObject({ ...expected, latestCheckMessage: 'Read RPC unavailable' });
    expect(await recoverSavedContribution(recovery)).toMatchObject(expected);
    expect(input.send).toHaveBeenCalledTimes(1);
    input.recover.mockResolvedValueOnce(input.receipt);
    expect((await recoverSavedContribution(recovery)).status).toBe('confirmed');
    expect(input.storage.getItem(contributionStorageKey(input.intent))).toBeNull();
  });
  it('retains a pending payment when persisting its diagnostic fails', async () => {
    const input = fixture();
    const setItem = vi.fn(input.storage.setItem);
    setItem.mockImplementationOnce(input.storage.setItem).mockImplementationOnce(() => {
      throw new Error('storage unavailable');
    });
    input.wallet.mockRejectedValueOnce(new Error('host timeout'));
    expect(await runContribution({ ...input, storage: { ...input.storage, setItem } })).toMatchObject({
      status: 'uncertain',
      technicalMessage: 'host timeout'
    });
    expect(input.storage.getItem(contributionStorageKey(input.intent))).not.toBeNull();
    await runContribution(input);
    expect(input.send).toHaveBeenCalledTimes(1);
  });
  it('recovers a saved contribution after reload using only its account and work scope', async () => {
    const input = fixture();
    input.wallet.mockRejectedValueOnce(new Error('host disconnected after submission'));
    expect((await runContribution(input)).status).toBe('uncertain');
    const scope = {
      network: input.intent.network,
      sender: input.intent.sender,
      runtime: input.intent.runtime,
      context: { contentHash: input.intent.context.contentHash }
    };
    expect(
      (await recoverSavedContribution({ scope, storage: input.storage, confirm: input.confirm, recover: input.recover, currentAccount: input.currentAccount }))
        .status
    ).toBe('uncertain');
    input.recover.mockResolvedValueOnce(input.receipt);
    expect(
      (await recoverSavedContribution({ scope, storage: input.storage, confirm: input.confirm, recover: input.recover, currentAccount: input.currentAccount }))
        .status
    ).toBe('confirmed');
    expect(input.send).toHaveBeenCalledTimes(1);
    expect(input.storage.getItem(contributionStorageKey(input.intent))).toBeNull();
  });
  it('reports a proved finality failure and releases the saved reservation', async () => {
    const input = fixture();
    input.confirm.mockRejectedValueOnce(new ContributionRevertedError());
    expect(await runContribution(input)).toMatchObject({ status: 'failed', message: expect.stringContaining('finalized') });
    expect(input.storage.getItem(contributionStorageKey(input.intent))).toBeNull();
  });
  it('clears a proven pre-submit failure but not an ambiguous failure', async () => {
    const input = fixture();
    input.wallet.mockRejectedValueOnce(new SupportNotSubmittedError(new Error('insufficient funds')));
    expect((await runContribution(input)).status).toBe('failed');
    expect(input.storage.getItem(contributionStorageKey(input.intent))).toBeNull();
  });
  it('does not submit when the pending reservation cannot be persisted', async () => {
    const input = fixture();
    const storage = {
      ...input.storage,
      setItem: () => {
        throw new Error('storage unavailable');
      }
    };
    expect((await runContribution({ ...input, storage })).status).toBe('failed');
    expect(input.wallet).not.toHaveBeenCalled();
  });
  it('refuses an account change and a mismatched receipt', async () => {
    const input = fixture();
    expect((await runContribution({ ...input, currentAccount: () => false })).status).toBe('failed');
    expect(input.send).not.toHaveBeenCalled();
    input.confirm.mockResolvedValueOnce({ ...input.receipt, amount: 9n });
    expect((await runContribution(input)).status).toBe('uncertain');
    expect(input.storage.getItem(contributionStorageKey(input.intent))).not.toBeNull();
  });
  it('scopes recovery by chain, payer, runtime and work', () => {
    const { intent } = fixture();
    const original = contributionStorageKey(intent);
    expect(contributionStorageKey({ ...intent, network: 43 })).not.toBe(original);
    expect(contributionStorageKey({ ...intent, context: { ...intent.context, contentHash: intent.context.intentId } })).not.toBe(original);
  });
  it('keeps an intent pending when a receipt belongs to another runtime or work', async () => {
    for (const patch of [{ runtime: '0x1000000000000000000000000000000000000000' as const }, { contentHash: `0x${'ff'.repeat(32)}` as Hash }]) {
      const input = fixture();
      input.confirm.mockResolvedValueOnce({ ...input.receipt, ...patch });
      expect((await runContribution(input)).status).toBe('uncertain');
      expect(input.storage.getItem(contributionStorageKey(input.intent))).not.toBeNull();
    }
  });
});

it('journals the returned reference before notifying the UI or awaiting its receipt, without sending twice', async () => {
  const f = fixture();
  let finish!: (receipt: ContributionReceipt) => void;
  const confirm = vi.fn(async () => {
    return new Promise<ContributionReceipt>(resolve => {
      finish = resolve;
    });
  });
  const onSubmitted = vi.fn(() => {
    expect(JSON.parse(f.storage.getItem(contributionStorageKey(f.intent))!).hash).toBe(f.receipt.transactionHash);
  });
  const pending = runContribution({ ...f, confirm, onSubmitted });
  await vi.waitFor(() => expect(onSubmitted).toHaveBeenCalledWith(f.receipt.transactionHash));
  const duplicate = runContribution(f);
  finish(f.receipt);
  expect((await pending).status).toBe('confirmed');
  await duplicate;
  expect(f.send).toHaveBeenCalledTimes(1);
});
