import { describe, expect, it, vi } from 'vitest';
import { buildClassicAccessVerifiedFeedback, buildClassicSupportFacts } from '../features/access/accessPromise';
import type { CatalogTrack, TransactionFeedback } from '../shared/types';
import { localizedNotice, localizedPaymentFeedback, useNoticeCopy } from './transactions';

const track = {
  title: 'Access {amount}',
  artist: 'Amount',
  priceDot: '1.01',
  royaltySplits: [] as CatalogTrack['royaltySplits']
} as CatalogTrack;
const asset = { symbol: 'PAS' };
const facts = [
  { label: 'Track', value: track.title },
  { label: 'Artist', value: track.artist },
  { label: 'Paying as', value: 'Access' },
  ...buildClassicSupportFacts(track, asset, 'confirmed')
];

describe('payment feedback', () => {
  it('keeps external reasons and provider diagnostics outside the payment dictionary', () => {
    const t = useNoticeCopy.forLanguage('fr');
    const notice = { id: 'a', tone: 'info' as const, title: 'Room ended', message: 'Host left the room' };
    expect(localizedNotice(t, notice).message).toBe('L’hôte a quitté la salle.');
    expect(localizedNotice(t, { ...notice, message: 'Amount' }).message).toBe('Amount');
    const diagnostics = { ...notice, title: 'Candidate unavailable', message: 'Track' };
    expect(localizedNotice(t, diagnostics)).toBe(diagnostics);
    const failure: TransactionFeedback = { tone: 'error', title: 'Payment setup failed', message: 'Access' };
    expect(localizedPaymentFeedback(failure, 'fr').message).toBe('Access');
  });
  it('keeps the exact quote, track, wallet name, account and proof intact', () => {
    const feedback: TransactionFeedback = {
      ...buildClassicAccessVerifiedFeedback(track, '0x1234', asset),
      facts,
      technicalFacts: [{ label: 'Runtime identity', value: '0xab…cd', code: true, copyValue: '0xabcd', copyLabel: 'Copy runtime identity' }]
    };
    const translated = localizedPaymentFeedback(feedback, 'fr');
    expect(translated.title).toBe('Accès confirmé');
    expect(translated.message).toContain('« Access {amount} »');
    expect(translated.facts?.slice(0, 4)).toEqual([
      { label: 'Titre', value: track.title },
      { label: 'Artiste', value: 'Amount' },
      { label: 'Compte utilisé', value: 'Access' },
      { label: 'Montant', value: '1,01 PAS' }
    ]);
    expect(translated.technicalFacts?.[0]).toMatchObject({ value: '0xab…cd', code: true, copyValue: '0xabcd', copyLabel: 'Copier l’adresse sur le réseau' });
    expect(translated.txHash).toBe(feedback.txHash);
    expect(localizedPaymentFeedback(feedback, 'en')).toBe(feedback);
    expect(feedback.title).toBe('Access verified');
    expect(feedback.facts?.[0].label).toBe('Track');
  });

  it('keeps payment consent and access recovery separate from localization', () => {
    const run = vi.fn();
    const feedback: TransactionFeedback = {
      tone: 'error',
      title: 'Listening access not verified',
      message: 'Listening is not verified yet. Check again without sending another payment.',
      recoveryAction: { label: 'Check access again', run }
    };
    const translated = localizedPaymentFeedback(feedback, 'fr');
    expect(translated.tone).toBe('error');
    expect(translated.message).toContain('sans refaire le paiement');
    expect(translated.recoveryAction).toEqual({ label: 'Vérifier à nouveau l’accès', run });
    expect(run).not.toHaveBeenCalled();
    const publication: TransactionFeedback = { ...feedback, operationKind: 'publication' };
    expect(localizedPaymentFeedback(publication, 'fr')).toBe(publication);
  });

  it('uses the quoted amount in an approval and separates estimated fees in a shortfall', () => {
    const approval: TransactionFeedback = {
      title: 'Confirm in your wallet',
      tone: 'pending',
      facts,
      message: 'Review 1.01 PAS for “Access {amount}” in the confirmation request.'
    };
    const totals = [
      { label: 'Known total', value: '1.012 PAS (estimated)' },
      { label: 'Network fee', value: '0.002 PAS (estimated)' },
      { label: 'Available balance', value: '0.1 PAS' }
    ];
    expect(
      localizedPaymentFeedback({ ...approval, facts: [...facts, ...totals] }, 'fr')
        .facts?.slice(-3)
        .map(fact => fact.value)
    ).toEqual(['1,012 PAS (estimation)', '0,002 PAS (estimation)', '0,1 PAS']);
    expect(approval.facts?.find(fact => fact.label === 'Amount')?.value).toBe('1.01 PAS');
    expect(localizedPaymentFeedback(approval, 'fr').message).toContain('1,01 PAS pour « Access {amount} »');
    const low: TransactionFeedback = {
      title: 'Add PAS to continue',
      tone: 'error',
      message:
        'Your available balance is 0.1 PAS. This payment needs at least 1.01 PAS, plus the network fee. Add funds to the paying account. No payment was sent.'
    };
    expect(localizedPaymentFeedback(low, 'fr').message).toContain('0,1 PAS. Il faut au moins 1,01 PAS plus les frais de réseau');
  });
});
