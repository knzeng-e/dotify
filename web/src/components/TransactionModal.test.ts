import { describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { TransactionFeedback } from '../shared/types';
import { collectTechnicalProofs, TransactionModal } from './TransactionModal';

const firstHash = `0x${'11'.repeat(32)}` as const;
const secondHash = `0x${'22'.repeat(32)}` as const;

describe('collectTechnicalProofs', () => {
  it('keeps every distinct approval proof while avoiding the duplicated current hash', () => {
    const feedback: TransactionFeedback = {
      tone: 'success',
      title: 'Artist registered',
      message: 'Artist space ready.',
      txHash: secondHash,
      technicalFacts: [{ label: 'Artist account', value: '0x1234', code: true }],
      steps: [
        { label: 'Claim your artist space', detail: 'First approval', status: 'complete', txHash: firstHash },
        { label: 'Make the space findable', detail: 'Second approval', status: 'complete', txHash: secondHash }
      ]
    };

    expect(collectTechnicalProofs(feedback)).toEqual([
      { label: 'Claim your artist space', txHash: firstHash },
      { label: 'Make the space findable', txHash: secondHash }
    ]);
  });

  it('retains a top-level proof when no roadmap step owns it', () => {
    const feedback: TransactionFeedback = {
      tone: 'success',
      title: 'Track published',
      message: 'Visible in Dotify.',
      txHash: firstHash
    };

    expect(collectTechnicalProofs(feedback)).toEqual([{ label: 'Proof reference', txHash: firstHash }]);
  });
});

const status = vi.hoisted(() => ({ feedback: null as TransactionFeedback | null }));
vi.mock('../app/providers/UiFeedbackProvider', () => ({
  useUiFeedback: () => ({
    transactionFeedback: status.feedback,
    setTransactionFeedback: vi.fn(),
    dismissedPublications: new Set<string>(),
    setPublicationDismissed: vi.fn()
  })
}));
vi.mock('./Dialog', () => ({ Dialog: ({ children }: { children: import('react').ReactNode }) => createElement('div', null, children) }));

it('offers a saved publication check but never a pending payment/registration retry', () => {
  const base: TransactionFeedback = {
    operationId: 'publication:test',
    operationKind: 'publication',
    tone: 'pending',
    title: 'Preparation is saved',
    message: 'Still preparing.',
    recoveryAction: { label: 'Check preparation', run: vi.fn(), checkPreparation: true }
  };
  status.feedback = base;
  const html = renderToStaticMarkup(createElement(TransactionModal));
  expect(html).toContain('Check preparation</button>');
  expect(html).toContain('Keep Dotify open to return to this draft.');
  expect(html).not.toContain('Your draft is saved');
  expect(html).not.toContain('publication checks will continue');
  status.feedback = { ...base, recoveryAction: { label: 'Retry registration', run: vi.fn() } };
  expect(renderToStaticMarkup(createElement(TransactionModal))).not.toContain('Retry registration</button>');
  status.feedback = { ...base, txHash: firstHash };
  expect(renderToStaticMarkup(createElement(TransactionModal))).not.toContain('Check preparation</button>');
  status.feedback = { ...base, operationKind: 'payment' };
  expect(renderToStaticMarkup(createElement(TransactionModal))).not.toContain('Check preparation</button>');
});

it('links shortened technical addresses without losing their code styling', () => {
  const href = `https://blockscout-testnet.polkadot.io/address/0x${'11'.repeat(20)}`;
  status.feedback = {
    tone: 'error',
    title: 'Polkadot sign-in needs attention',
    message: 'Retry with this draft.',
    technicalFacts: [{ label: 'Artist account', value: '0x111111...111111', code: true, href }]
  };
  const html = renderToStaticMarkup(createElement(TransactionModal));
  expect(html).toContain(`href="${href}" target="_blank" rel="noreferrer"><code>0x111111...111111</code>`);
});

it('offers a read-only release check after inclusion without payment or publication copy', () => {
  status.feedback = {
    operationId: 'release-update:test',
    operationKind: 'release-update',
    tone: 'pending',
    title: 'Waiting for the catalog',
    message: 'Checking the new settings.',
    recoveryAction: { label: 'Check catalog', run: vi.fn() }
  };
  expect(renderToStaticMarkup(createElement(TransactionModal))).not.toContain('Check catalog</button>');
  status.feedback = { ...status.feedback, txHash: firstHash };
  const html = renderToStaticMarkup(createElement(TransactionModal));
  expect(html).toContain('Check catalog</button>');
  expect(html).not.toContain('cancel the payment');
  expect(html).not.toContain('publication checks');
});
