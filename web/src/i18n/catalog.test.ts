import { describe, expect, it } from 'vitest';
import { buildAccessGate, buildClassicAccessReceipt } from '../features/access/accessPromise';
import { listeningTerms } from '../features/catalog/listeningTerms';
import { releaseDateLabel } from '../features/catalog/releaseMetadata';
import { cashProbeDescriptions } from '../features/productHost/cashStatusProbe';
import { coinPaymentProbeDescriptions } from '../features/productHost/coinPaymentProbe';
import type { CatalogTrack } from '../shared/types';
import { localizedAccessMessage, localizedCatalogDiagnostic, localizedListeningTerms, splitLabel, useCatalogCopy } from './catalog';

const fr = useCatalogCopy.forLanguage('fr');
const en = useCatalogCopy.forLanguage('en');
const release: CatalogTrack = {
  id: 'runtime:hash',
  zone: 'test',
  hash: '0xabcd',
  description: '',
  audioRef: '',
  imageRef: '',
  metadataRef: '',
  bulletinRef: '',
  durationLabel: '',
  encrypted: true,
  personhoodLevel: 'DIM1',
  royaltyBps: 10000,
  active: true,
  artist: 'Primary recipient',
  title: 'Free {amount} & {title}',
  source: 'artist',
  accessMode: 'classic',
  priceDot: '0.500000000000000001',
  pricePlanck: 500000000000000001n,
  royaltySplits: []
};
const nativePaymentAsset = { symbol: 'PAS' };
const amount = release.priceDot + ' PAS';
const frenchAmount = '0,500000000000000001 PAS';
const access = { [release.id]: false };

describe('catalog language', () => {
  it('does not present a device check as personhood or offer enrollment in either language', () => {
    const track: CatalogTrack = { ...release, accessMode: 'human-free' };
    const terms = listeningTerms(track, access, 'PAS', true, false);
    expect(localizedListeningTerms(fr, terms).short).toBe('Vérification Polkadot');
    for (const connected of [false, true]) {
      const gate = buildAccessGate({ track, connected, nativePaymentAsset });
      expect(localizedAccessMessage(en, gate)).toBe(gate.message);
      expect(localizedAccessMessage(fr, gate)).toContain(connected ? 'pas encore proposée dans Dotify' : 'tes éventuels achats');
    }
  });

  it('adapts the labels without changing the price, room restrictions or independent purchase recovery', () => {
    const denied = listeningTerms(release, access, 'PAS', true, false);
    expect(localizedListeningTerms(en, denied)).toBe(denied);
    expect(localizedListeningTerms(fr, denied)).toEqual({ ...denied, short: frenchAmount, description: 'Accès requis · ' + frenchAmount });
    const artist = listeningTerms(release, access, 'PAS', true, false, false, true);
    expect(localizedListeningTerms(fr, artist)).toEqual({ ...artist, short: 'Ton titre', description: 'Ton titre' });
    const guest = listeningTerms(release, access, 'PAS', true, true);
    expect(localizedListeningTerms(fr, guest)).toMatchObject({ canPlay: false, description: 'Écoute solo, ' + frenchAmount });
    const recorded = listeningTerms(release, access, 'PAS', true, false, true);
    expect(localizedListeningTerms(fr, recorded)).toEqual({
      ...recorded,
      short: 'Paiement enregistré',
      description: 'Paiement enregistré · Accès à confirmer'
    });
  });

  it('keeps native quotes exact and treats release titles and artist names as literal text', () => {
    const receipt = buildClassicAccessReceipt(release, nativePaymentAsset);
    expect(receipt.supportAmount).toBe(amount);
    for (const connected of [true, false]) {
      const gate = buildAccessGate({ track: release, connected, nativePaymentAsset });
      expect(localizedAccessMessage(en, gate, amount)).toBe(gate.message);
      expect(localizedAccessMessage(fr, gate, amount)).toContain('« Free {amount} & {title} » coûte ' + frenchAmount);
      expect(gate.actionType).toBe(connected ? 'payment' : 'signin');
    }
    expect(splitLabel(fr, receipt.recipients[0].label, release.artist)).toBe('Primary recipient');
    expect(splitLabel(fr, 'Collaborator 2')).toBe('Collaborateur 2');
    expect(splitLabel(fr, 'Free')).toBe('Free');
  });

  it('uses the chosen date language and keeps year-only or authored labels intact', () => {
    expect(releaseDateLabel('2026-12-25', fr.locale)).toBe('25 décembre 2026');
    expect(releaseDateLabel('2026-12-25', en.locale)).toBe('December 25, 2026');
    expect(releaseDateLabel('2026', fr.locale)).toBe('2026');
    expect(releaseDateLabel('Summer 2026', fr.locale)).toBe('Summer 2026');
  });

  it('covers every fixed CASH and merchant compatibility finding', () => {
    for (const message of [...Object.values(cashProbeDescriptions), ...Object.values(coinPaymentProbeDescriptions)]) {
      expect(en.known(message)).toBe(message);
      expect(fr.known(message)).not.toBe(message);
    }
  });

  it('translates only recognized internal diagnostics on channels shared with external wallets', () => {
    const changed = 'The split changed. No payment was sent. Check the recipients and amounts before confirming.';
    expect(localizedCatalogDiagnostic(fr, changed)).toBe(
      'La répartition a changé. Aucun paiement envoyé. Vérifie les bénéficiaires et les montants avant de confirmer.'
    );
    expect(localizedCatalogDiagnostic(en, changed)).toBe(changed);
    expect(localizedCatalogDiagnostic(fr, changed + ' (wallet)')).toBe(changed + ' (wallet)');
    expect(localizedCatalogDiagnostic(fr, 'The network changed.')).toBe('Le réseau a changé.');
    expect(localizedCatalogDiagnostic(en, 'The network changed.')).toBe('The network changed.');
    for (const external of ['Free', 'Your track', 'The network changed. 0x10', 'constructor', '__proto__']) {
      expect(localizedCatalogDiagnostic(fr, external)).toBe(external);
    }
  });
});
