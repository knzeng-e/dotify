import { getAddress } from 'viem';
import { describe, expect, it } from 'vitest';
import { matchesPreparedRelease, parsePreparedRelease, preparedReleaseForm } from './preparedReleaseRecovery';
import { preparedReleaseFixture as fixture } from './preparedReleaseRecovery.fixture';
import { normalizeReleaseMetadata } from '../catalog/releaseMetadata';
import { dotToPlanck } from '../../shared/utils/format';

const parse = (value: unknown) => parsePreparedRelease(value, fixture.manifest, fixture.owner, fixture.chainId);
const context = {
  owner: fixture.owner,
  runtimeAddress: fixture.runtimeAddress,
  chainId: fixture.chainId,
  contentHash: fixture.manifest.track.contentHash,
  connected: true
};
describe('prepared release recovery', () => {
  it('restores exactly the admitted pilot fields and cover, with the original price and no payment or upload', () => {
    const release = parse(structuredClone(fixture))!;
    expect(release).toEqual(fixture);
    const form = preparedReleaseForm(release);
    expect(form.title).toBe('Bulletin pilot - 8s');
    expect(form.artistName).toBe('Thot Nzeng');
    expect(form.priceDot).toBe('1.21');
    expect(form.royaltyBps).toBe(10000);
    expect(form.additionalRoyaltySplits).toEqual([]);
    expect(release.manifest.assets.coverCID).toContain('/cover/640.webp');
    expect({
      ...release.manifest,
      track: {
        ...release.manifest.track,
        title: form.title,
        artistName: form.artistName,
        description: form.description,
        accessMode: form.accessMode,
        priceDot: form.priceDot,
        durationSeconds: form.durationSeconds
      },
      editorial: normalizeReleaseMetadata(form.releaseMetadata),
      royalties: [{ recipient: fixture.owner, bps: form.royaltyBps }],
      settlement: { target: 'evm', royaltyBps: form.royaltyBps, pricePlanck: dotToPlanck(form.priceDot).toString() }
    }).toEqual(fixture.manifest);
  });
  it('checks exact native precision for the known network without imposing it on another chain', () => {
    const value = structuredClone(fixture);
    value.manifest.track.priceDot = '.00000000001';
    value.manifest.settlement.pricePlanck = '10000000';
    expect(parse(value)).toBeNull();
    value.chainId = 31_337;
    expect(parsePreparedRelease(value, value.manifest, value.owner, value.chainId)?.manifest).toEqual(value.manifest);
  });
  it.each(['.00000000010', '.5', '1.', ' 1. ', '0001.20', '1.230000000000000000'])('keeps the approved spelling of an exact Classic price %s', price => {
    const value = structuredClone(fixture);
    value.manifest.track.priceDot = price;
    value.manifest.settlement.pricePlanck = dotToPlanck(price).toString();
    const recovered = parse(value);
    expect(recovered?.manifest).toEqual(value.manifest);
    expect(preparedReleaseForm(recovered!).priceDot).toBe(price);
  });

  it.each([
    ['0', '0'],
    ['0.5000000000000000000', '500000000000000000'],
    ['4' + '0'.repeat(20), '4' + '0'.repeat(38)],
    ['.5', '0500000000000000000']
  ])('rejects a nonpayable or inconsistent Classic amount %s', (price, amount) => {
    const value = structuredClone(fixture);
    value.manifest.track.priceDot = price;
    value.manifest.settlement.pricePlanck = amount;
    expect(parse(value)).toBeNull();
  });

  it.each(['\0', '\ud800', '\udfff'])('rejects a public credit that cannot be reproduced by the catalog (%j)', control => {
    const value = structuredClone(fixture);
    value.manifest.track.artistName += control + 'a';
    expect(parse(value)).toBeNull();
  });

  it.each(['0x' + '00'.repeat(20), fixture.runtimeAddress])('refuses a recipient the runtime cannot pay %s', recipient => {
    const value = structuredClone(fixture);
    value.manifest.royalties[0].recipient = getAddress(recipient);
    expect(parse(value)).toBeNull();
  });
  it('ignores malformed, unsupported or differently scoped snapshots instead of partially applying them', () => {
    const variants = [null, {}, { ...fixture, chainId: 1 }, { ...fixture, owner: '0x' + '11'.repeat(20) }, { ...fixture, runtimeAddress: 'bad' }];
    const mutate = (change: (m: typeof fixture.manifest) => void) => {
      const c = structuredClone(fixture);
      change(c.manifest);
      variants.push(c);
    };
    mutate(m => {
      m.track.contentHash = '0x' + '11'.repeat(32);
    });
    mutate(m => {
      m.assets.audioCID = 'other';
    });
    mutate(m => {
      m.assets.keyVersion = 'dotify-content-key-v3';
    });
    mutate(m => {
      m.assets.coverCID = 'https://untrusted.example/track.webp';
    });
    mutate(m => {
      m.track.priceDot = '-1';
    });
    mutate(m => {
      m.settlement.pricePlanck = '0';
    });
    mutate(m => {
      m.royalties[0].recipient = 'not an address';
    });
    mutate(m => {
      m.royalties[0].bps = 10001;
    });
    mutate(m => {
      m.editorial.genres = [' duplicate ', 'duplicate'];
    });
    mutate(m => {
      m.track.requiredPersonhood = 'DIM2';
    });
    mutate(m => {
      m.evm = { contractAddress: fixture.runtimeAddress, txHash: 'unreviewed' };
    });
    for (const value of variants) expect(parse(value)).toBeNull();
  });
  it('rejects a stale offer after wallet, runtime, chain, audio or connection changes', () => {
    expect(matchesPreparedRelease(fixture, context)).toBe(true);
    for (const changed of [{ owner: 'other' }, { runtimeAddress: null }, { chainId: 1 }, { contentHash: 'other' }, { connected: false }])
      expect(matchesPreparedRelease(fixture, { ...context, ...changed })).toBe(false);
  });
});

it('retains a compact prepared metadata reference and refuses layout/key drift', () => {
  const value = structuredClone(fixture);
  value.manifest.assets.audioCID = `dotify:enc:v3:key-v2:bulletin-pack-v1://${fixture.manifest.assets.audioCID}`;
  expect(parsePreparedRelease(value, value.manifest, fixture.owner, fixture.chainId)?.manifest.assets.audioCID).toBe(value.manifest.assets.audioCID);
  const altered = structuredClone(value);
  altered.manifest.assets.audioCID = altered.manifest.assets.audioCID.replace('pack-v1', 'pack-v2');
  expect(parsePreparedRelease(altered, altered.manifest, fixture.owner, fixture.chainId)).toBeNull();
  const wrongKey = structuredClone(value);
  wrongKey.manifest.assets.keyVersion = 'dotify-content-key-v3';
  expect(parsePreparedRelease(wrongKey, wrongKey.manifest, fixture.owner, fixture.chainId)).toBeNull();
});
