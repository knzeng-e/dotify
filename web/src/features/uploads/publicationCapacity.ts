import type { TransactionFeedback } from '../../shared/types';

type BulletinAccount = { account: string; genesis: string };
type PublicationCapacity =
  | (BulletinAccount & { kind: 'bulletin-authorization'; minimumExpiryBlock: number })
  | (BulletinAccount & { kind: 'bulletin-quota'; transactions: number; storageBytes: string; renewalBytes: string; retainedOnly?: true })
  | { kind: 'release-slots'; scope?: 'artist' }
  | { kind: 'upload-window' }
  // Only the audio authorization step can confirm the file hasn't been sent on this attempt.
  | { kind: 'preflight-unavailable' };

function capacityTitle(capacity: PublicationCapacity): string {
  switch (capacity.kind) {
    case 'bulletin-authorization':
      return 'Music storage needs authorization';
    case 'bulletin-quota':
      return 'More space is needed for music';
    case 'release-slots':
      return capacity.scope === 'artist' ? 'Your artist account has reached its track limit' : 'No space for new tracks';
    case 'upload-window':
      return 'The upload limit has been reached';
    case 'preflight-unavailable':
      return 'Dotify couldn’t check available space';
  }
}

export class PublicationCapacityError extends Error {
  constructor(readonly capacity: PublicationCapacity) {
    super(capacityTitle(capacity));
    this.name = 'PublicationCapacityError';
  }
}

function nonnegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function byteCount(value: unknown): value is string {
  return typeof value === 'string' && /^(0|[1-9][0-9]{0,38})$/.test(value);
}

export function parsePublicationCapacity(value: unknown): PublicationCapacityError | null {
  if (!value || typeof value !== 'object') return null;
  const { kind, scope, account, genesis, minimumExpiryBlock, transactions, storageBytes, renewalBytes, retainedOnly } = value as Record<string, unknown>;
  if (kind === 'release-slots') return new PublicationCapacityError({ kind, ...(scope === 'artist' && { scope }) });
  if (typeof account !== 'string' || !/^[1-9A-HJ-NP-Za-km-z]{46,50}$/.test(account)) return null;
  if (typeof genesis !== 'string' || !/^0x[0-9a-f]{64}$/.test(genesis)) return null;
  if (kind === 'bulletin-authorization' && nonnegativeInteger(minimumExpiryBlock))
    return new PublicationCapacityError({ kind, account, genesis, minimumExpiryBlock });
  if (
    kind === 'bulletin-quota' &&
    nonnegativeInteger(transactions) &&
    byteCount(storageBytes) &&
    byteCount(renewalBytes) &&
    (transactions > 0 || storageBytes !== '0' || renewalBytes !== '0')
  )
    return new PublicationCapacityError({ kind, account, genesis, transactions, storageBytes, renewalBytes, ...(retainedOnly === true && { retainedOnly }) });
  return null;
}

const AUTHORIZATION_GUIDE = 'https://docs.polkadot.com/reference/apps/infrastructure/bulletin-chain/authorization/';

export function publicationCapacityFeedback(
  error: PublicationCapacityError,
  release: { runtimeAddress: string | null; contentHash: string; audioSent?: boolean }
): Pick<TransactionFeedback, 'title' | 'message' | 'facts' | 'technicalFacts'> {
  const { capacity } = error;
  if (capacity.kind === 'preflight-unavailable')
    return {
      title: error.message,
      message: release.audioSent
        ? 'A previous audio transfer started. Keep this draft open and try again in a moment.'
        : 'Your audio file wasn’t sent this time. Keep this draft open and try again in a moment.'
    };
  if (capacity.kind === 'upload-window')
    return {
      title: error.message,
      message: 'The temporary upload limit will reset. Keep this draft open and try again later, or contact Dotify support if it persists.'
    };
  if (capacity.kind === 'release-slots') {
    const artistAllowance = capacity.scope === 'artist';
    const requestLabel = artistAllowance ? 'Artist track limit request' : 'Request for another track';
    return {
      title: error.message,
      message: artistAllowance
        ? 'Ask the Dotify operator to review the track limit for your artist account. Keep this draft to retry after capacity is granted.'
        : 'Ask the Dotify operator to make room for another track in your artist space, then retry with this draft.',
      technicalFacts: [
        { label: 'Artist space', value: release.runtimeAddress ?? 'Unavailable', code: true },
        { label: 'Audio fingerprint', value: release.contentHash, code: true }
      ],
      facts: [
        {
          label: requestLabel,
          value: 'Artist space and audio fingerprint',
          copyLabel: artistAllowance ? 'Copy track limit request' : 'Copy request for another track',
          copyValue: [
            artistAllowance ? 'Dotify artist release allowance request' : 'Dotify release slot request',
            `Artist space: ${release.runtimeAddress ?? 'Unavailable'}`,
            `Audio fingerprint: ${release.contentHash}`
          ].join('\n')
        }
      ]
    };
  }

  const amounts =
    capacity.kind === 'bulletin-authorization'
      ? [{ label: 'Authorization expiry', value: `Block ${capacity.minimumExpiryBlock.toLocaleString()} or later`, exact: String(capacity.minimumExpiryBlock) }]
      : [
          { label: 'Extra transactions', value: capacity.transactions.toLocaleString(), exact: String(capacity.transactions) },
          { label: 'Extra storage bytes', value: BigInt(capacity.storageBytes).toLocaleString(), exact: capacity.storageBytes },
          { label: 'Extra renewal bytes', value: BigInt(capacity.renewalBytes).toLocaleString(), exact: capacity.renewalBytes }
        ].filter(fact => fact.exact !== '0');
  const request = [
    'Dotify Bulletin music storage request',
    `Network genesis: ${capacity.genesis}`,
    `Public account: ${capacity.account}`,
    ...amounts.map(({ label, exact }) => `${label}: ${exact}`)
  ].join('\n');
  return {
    title: error.message,
    message:
      capacity.kind === 'bulletin-authorization'
        ? 'Dotify needs storage authorization for music. Share the request with our team and keep this draft open. Your wallet needs no top-up.'
        : capacity.retainedOnly
          ? 'Dotify needs to reserve space for earlier tracks first. Share the request with our team, then check this draft again. Your wallet needs no top-up.'
          : 'Dotify needs more storage for tracks. Share the request with our team and retry with this draft when space is available. Your wallet needs no top-up.',
    facts: [{ label: 'For Dotify support', value: 'Storage request', copyLabel: 'Copy storage request', copyValue: request }],
    technicalFacts: [
      { label: 'Music storage account', value: capacity.account, code: true },
      { label: 'Bulletin network genesis', value: capacity.genesis, code: true },
      ...amounts.map(({ label, value }) => ({ label, value })),
      { label: 'Bulletin storage', value: 'How to request authorization', href: AUTHORIZATION_GUIDE }
    ]
  };
}
