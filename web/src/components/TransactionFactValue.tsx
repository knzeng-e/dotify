import { useStudioCopy } from '../i18n/studio';
import { ExternalLink } from 'lucide-react';
import { useState, type MouseEvent } from 'react';
import { openProductHostExternalUrl, usesProductHostNavigation } from '../features/productHost/productHost';
import type { TransactionFeedbackFact } from '../shared/types';

export function TransactionFactValue({ fact }: { fact: TransactionFeedbackFact }) {
  const t = useStudioCopy();
  const [failedHref, setFailedHref] = useState<string>();
  // Only these system fields carry interface copy. A title, beneficiary or
  // address can be identical to an English term and must stay verbatim.
  const isStatus = [
    'Track storage',
    'Artist account',
    'Artist space record',
    'Signing transport',
    'Polkadot connection',
    'Artist track limit request',
    'Request for another track',
    'For Dotify support',
    'Bulletin storage'
  ].includes(fact.label);
  const expiry = fact.label === 'Authorization expiry' && fact.value.match(/^Block (.+) or later$/);
  const value = fact.code ? (
    <code>{fact.value}</code>
  ) : expiry ? (
    t('Block {block} or later', { block: expiry[1] })
  ) : isStatus ? (
    t.known(fact.value)
  ) : (
    fact.value
  );
  if (!fact.href) return <span className='transaction-fact-value'>{value}</span>;

  const href = fact.href;
  async function openInHost(event: MouseEvent<HTMLAnchorElement>) {
    if (!usesProductHostNavigation()) return;
    event.preventDefault();
    setFailedHref(undefined);
    try {
      const result = await openProductHostExternalUrl(href);
      if (!result.ok) setFailedHref(href);
    } catch {
      setFailedHref(href);
    }
  }

  return (
    <span className='transaction-fact-value'>
      <a className='transaction-fact-link' href={href} target='_blank' rel='noreferrer' onClick={event => void openInHost(event)}>
        {value} <ExternalLink size={12} aria-hidden='true' />
      </a>
      {failedHref === href && <small role='status'>{t('Polkadot could not open this link. You can copy it from the link menu.')}</small>}
    </span>
  );
}
