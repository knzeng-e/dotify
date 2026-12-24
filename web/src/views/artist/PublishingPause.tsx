import { ShieldAlert } from 'lucide-react';

/** Keep the full diagnostic available when publishing cannot be verified. */
export function PublishingPause({ reason }: { reason: string }) {
  return (
    <div className='artist-publication-quarantine'>
      <div role='status'>
        <strong>
          <ShieldAlert size={17} aria-hidden='true' />
          New profiles and releases are paused
        </strong>
        <p>Dotify couldn’t verify publishing on this network. You can still listen, open rooms and manage existing releases.</p>
      </div>
      {reason && (
        <details>
          <summary>Technical details</summary>
          <p>{reason}</p>
        </details>
      )}
    </div>
  );
}
