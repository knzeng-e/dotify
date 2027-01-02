import { expect, it } from 'vitest';
import type { CatalogTrack } from '../../shared/types';
import type { RuntimeTrackRegistration } from '../runtime/runtimePorts';
import { useStudioCopy } from '../../i18n/studioViews';
import { publicationVisibility, catalogVisibilityFeedback, nextVisibilityDelay } from './usePublicationConfirmation';
import { publicationTiming } from './PublicationClock';
const hash = `0x${'11'.repeat(32)}` as const;
const runtime = '0x0000000000000000000000000000000000000001';
const account = '0x00000000000000000000000000000000000000aa';
const registration: RuntimeTrackRegistration = {
  contentHash: hash,
  title: 'After  rain',
  artistName: 'Maya',
  description: 'With friends',
  audioRef: 'dotify:enc:v3:key-v2:ipfs://Qm' + 'a'.repeat(44),
  imageRef: 'ipfs://Cover',
  metadataRef: 'ipfs://Metadata',
  artistContractRef: `dotify:self-certified:${hash}`,
  accessMode: 1,
  pricePlanck: 500000000000000000n,
  requiredPersonhood: 0,
  royaltyRecipients: [account, runtime],
  royaltyShares: [7000, 1000]
};
const approved = { runtime, registration, account } as const;
const item: CatalogTrack = {
  id: `${runtime}:${hash}`,
  hash,
  active: true,
  source: 'artist',
  artistAddress: account,
  zone: 'Registry',
  durationLabel: 'ready',
  bulletinRef: '',
  encrypted: true,
  title: registration.title,
  artist: registration.artistName,
  description: registration.description,
  audioRef: registration.audioRef,
  imageRef: registration.imageRef,
  metadataRef: registration.metadataRef,
  artistContractRef: registration.artistContractRef,
  accessMode: 'classic',
  priceDot: '0.5',
  pricePlanck: registration.pricePlanck,
  personhoodLevel: 'DIM1',
  royaltyBps: 8000,
  royaltySplits: [
    { label: 'Artist', recipient: account, bps: 7000 },
    { label: 'Producer', recipient: runtime, bps: 1000 }
  ]
};

it('requires exactly one matching active recording, tolerating the same hash on another runtime', () => {
  const unrelated = { ...item, id: `0x0000000000000000000000000000000000000002:${hash}` };
  const duplicate = { ...item, id: item.id.toUpperCase() };
  expect(publicationVisibility([], approved)).toBe('absent');
  expect(publicationVisibility([unrelated], approved)).toBe('absent');
  expect(publicationVisibility([unrelated, duplicate], approved)).toBe('visible');
  expect(publicationVisibility([{ ...item, priceDot: '0.500' }], approved)).toBe('visible');
  expect(publicationVisibility([item, duplicate], approved)).toBe('different');
  expect(publicationVisibility([item, { ...duplicate, artistAddress: runtime }], approved)).toBe('different');
  expect(publicationVisibility([{ ...duplicate, active: false }, item], approved)).toBe('different');
  expect(publicationVisibility([item, { ...duplicate, audioRef: 'different' }], approved)).toBe('different');
});

it.each([
  { hash: '0x01' },
  { artistAddress: runtime },
  { artistAddress: undefined },
  { active: false },
  { active: undefined },
  { source: 'seed' },
  { audioRef: registration.audioRef.toLowerCase() },
  { encrypted: false },
  { artistContractRef: 'dotify:self-certified:0x01' },
  { artistContractRef: undefined },
  { imageRef: 'ipfs://cover' },
  { metadataRef: 'ipfs://edited' },
  { title: 'After rain' },
  { artist: 'Another credit' },
  { description: 'A later edit' },
  { accessMode: 'free' },
  { pricePlanck: undefined },
  { pricePlanck: registration.pricePlanck + 1n },
  { priceDot: '0.500000000000000001' },
  { priceDot: '0.5000000000000000000' },
  { priceDot: '' },
  { royaltyBps: 9000 },
  { royaltySplits: item.royaltySplits.slice(1) },
  { royaltySplits: item.royaltySplits.map(split => ({ ...split, recipient: runtime })) },
  { royaltySplits: item.royaltySplits.map(split => ({ ...split, bps: 4000 })) }
] satisfies Partial<CatalogTrack>[])('keeps approval pending when the catalog differs (%o)', patch => {
  expect(publicationVisibility([{ ...item, ...patch }], approved)).toBe('different');
});

it('cannot treat unrecognized audio as a protected recording even when its reference matches', () => {
  const audioRef = 'dotify:enc:v3:key-v2:ipfs://missing';
  expect(publicationVisibility([{ ...item, audioRef }], { ...approved, registration: { ...registration, audioRef } })).toBe('different');
});

it('matches only the exact generated cover marker and the reviewed verification threshold', () => {
  const imageRef = `dotify:cover:${hash}`;
  const human = { ...approved, registration: { ...registration, imageRef, accessMode: 0, requiredPersonhood: 2, pricePlanck: 0n } };
  const row: CatalogTrack = { ...item, imageRef, accessMode: 'human-free', pricePlanck: 0n, priceDot: '0', personhoodLevel: 'DIM2' };
  expect(publicationVisibility([row], human)).toBe('visible');
  for (const other of ['', 'dotify:cover:0x01', 'data:image/svg+xml;utf8,fallback']) {
    expect(publicationVisibility([{ ...row, imageRef: other }], human)).toBe('different');
  }
  expect(publicationVisibility([{ ...row, personhoodLevel: 'DIM1' }], human)).toBe('different');
});

it('gives a specific read-only next step in either language without copying the recording into the message', () => {
  const fr = useStudioCopy.forLanguage('fr');
  for (const mismatch of [false, true]) {
    const waiting = catalogVisibilityFeedback({ tone: 'pending', title: '', message: '' }, false, { approvedAt: 0, next: 5000 }, () => {}, mismatch);
    expect(waiting.message).toContain('Check again without resubmitting.');
    expect(fr.known(waiting.message)).toContain('Vérifie à nouveau sans renvoyer la demande.');
    expect(waiting.message.includes('doesn’t match')).toBe(mismatch);
    expect(waiting.tone).toBe('pending');
    expect(waiting.message).not.toContain('ipfs://');
  }
});

it('keeps confirmed approval distinct from catalogue visibility without losing its proof', () => {
  const check = () => {};
  const base = {
    operationKind: 'publication' as const,
    operationId: 'publication:test',
    tone: 'pending' as const,
    title: 'Waiting',
    message: '',
    txHash: hash
  };
  const delayed = catalogVisibilityFeedback(base, true, { approvedAt: 0, next: 75_000 }, check);
  expect(delayed).toMatchObject({
    tone: 'pending',
    title: 'Publication approved',
    publicationCheck: { approvedAt: 0, next: 75_000 },
    publicationVisibility: 'delayed',
    txHash: hash,
    recoveryAction: { run: check, disabled: false }
  });
  expect(delayed.steps?.slice(0, 3).every(step => step.status === 'complete')).toBe(true);
  expect(delayed.steps?.[3].status).not.toBe('complete');
  expect(catalogVisibilityFeedback(base, false, { approvedAt: 0, next: 'reading' }, check).recoveryAction?.disabled).toBe(true);
});

it('spreads automatic checks across a slow catalog update without polling indefinitely', () => {
  const delays = Array.from({ length: 27 }, (_, i) => nextVisibilityDelay(i + 1)!);
  expect(delays.slice(0, 11)).toEqual(Array(11).fill(5000));
  expect(delays[11]).toBe(15_000);
  expect(delays.reduce((total, delay) => total + delay, 0)).toBe(595_000);
  expect(nextVisibilityDelay(28)).toBeNull();
});

it('reports elapsed time and the next read, including sleep and clock changes', () => {
  const scheduled = { approvedAt: 1_000, next: 76_000 };
  expect(publicationTiming(scheduled, 62_100)).toEqual({ elapsed: '1:01', label: 'Next check in 14s' });
  expect(publicationTiming(scheduled, 99_000)).toEqual({ elapsed: '1:38', label: 'Checking the catalog…' });
  expect(publicationTiming({ ...scheduled, next: 'paused' }, 0)).toEqual({ elapsed: '0:00', label: 'Automatic checks paused' });
});
