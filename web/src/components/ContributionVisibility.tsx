import { Eye, MessageCircle } from 'lucide-react';

type VisibilityProps = {
  symbol: string;
  kind: 'gift' | 'tip';
  room: boolean;
  share: boolean;
  onShare?: (value: boolean) => void;
};

export function ContributionVisibility({ symbol, kind, room, share, onShare }: VisibilityProps) {
  return (
    <aside className='contribution-visibility' aria-label='Payment visibility'>
      <div>
        <Eye size={18} aria-hidden='true' />
        <p>
          <strong>Public payment in {symbol}</strong>
          <small>
            The network records your paying account, amount, and recipients.{kind === 'tip' && ' The receipt identifies this track.'}
            {room &&
              ' The Room service checks the track. If host sharing is configured or you request a chat post, the service also sees your paying account and amount. A host share adds a Room reference to the receipt.'}
          </small>
        </p>
      </div>
      {room &&
        (onShare ? (
          <label>
            <input type='checkbox' checked={share} onChange={event => onShare(event.target.checked)} />
            <span>
              <strong>Share this tip in Room chat</strong>
              <small>Post “Someone supported this track” with the track title after confirmation.</small>
            </span>
          </label>
        ) : (
          <div>
            <MessageCircle size={18} aria-hidden='true' />
            <strong>{share ? 'A support message will appear in Room chat' : 'Room chat announcement off'}</strong>
          </div>
        ))}
    </aside>
  );
}
