import { describe, expect, it } from 'vitest';
import { coverGatewaySources, measuredCoverSources, responsiveCoverSources } from './responsiveCover';

describe('responsive cover sources', () => {
  it.each([
    [44, 1, 64],
    [44, 2, 160],
    [148, 2, 320],
    [148, 3, 320],
    [310, 2, 640],
    [0, 1, 320],
    [900, 2, 640]
  ])('uses the same measured %ipx at %ix for every cache and native recovery candidate', (width, density, expected) => {
    const relay = 'https://api.example/api/assets/ipfs/bafyexample';
    const gateway = 'https://gateway.example/ipfs/QmCover';
    const sources = coverGatewaySources([`${relay}/cover/640.webp`, `${gateway}/cover/640.webp`]);
    expect(measuredCoverSources(sources, width, density)).toEqual([
      `${relay}/cover/${expected}.webp`,
      `${gateway}/cover/${expected}.webp`,
      `${gateway}/${expected}.webp`
    ]);
  });

  it('derives same-CID image variants without requesting a separate remote placeholder', () => {
    expect(responsiveCoverSources('https://gateway.example/ipfs/bafy/cover/640.webp')).toEqual({
      srcSet:
        'https://gateway.example/ipfs/bafy/cover/64.webp 64w, https://gateway.example/ipfs/bafy/cover/160.webp 160w, https://gateway.example/ipfs/bafy/cover/320.webp 320w, https://gateway.example/ipfs/bafy/cover/640.webp 640w'
    });
  });

  it('preserves query strings when replacing the variant filename', () => {
    const result = responsiveCoverSources('https://gateway.example/ipfs/bafy/cover/640.webp?token=read');
    expect(result?.srcSet).toContain('https://gateway.example/ipfs/bafy/cover/160.webp?token=read 160w');
  });

  it('keeps legacy covers on their compatibility path', () => {
    expect(responsiveCoverSources('https://gateway.example/ipfs/QmLegacy')).toBeNull();
  });
});

it('recovers only the known flat cover path at the same CID', () => {
  const nested = 'https://gateway.example/ipfs/QmCover/cover/640.webp';
  expect(coverGatewaySources([nested])).toEqual([nested, 'https://gateway.example/ipfs/QmCover/640.webp']);
  expect(responsiveCoverSources('https://gateway.example/ipfs/QmCover/640.webp')?.srcSet).toContain('/QmCover/160.webp 160w');
  expect(coverGatewaySources(['https://example.com/cover/640.webp', 'https://gateway.example/ipfs/QmOther/photo.png'])).toEqual([
    'https://example.com/cover/640.webp',
    'https://gateway.example/ipfs/QmOther/photo.png'
  ]);
});

it('keeps Bulletin recovery on the canonical public asset path', () => {
  const relay = 'https://api.example/api/assets/ipfs/bafyexample/cover/640.webp';
  expect(coverGatewaySources([relay])).toEqual([relay]);
});
