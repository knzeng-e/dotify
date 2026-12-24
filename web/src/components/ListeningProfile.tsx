import { Bookmark } from 'lucide-react';
import { useState } from 'react';
import { isChosenDisplayName, sanitizeDisplayName } from '../features/identity/walletIdentity';
import { useSessionContext } from '../app/providers';

export function ListeningProfile({ onFavorites }: { onFavorites: () => void }) {
  const session = useSessionContext();
  const [draft, setDraft] = useState<string | null>(null);
  const name = draft ?? session.displayName;
  return (
    <div className='listening-profile'>
      <button className='secondary-action' type='button' onClick={onFavorites}>
        <Bookmark size={18} />
        My favorites
      </button>
      <form
        onSubmit={event => {
          event.preventDefault();
          if (!isChosenDisplayName(name)) return;
          setDraft(null);
          session.updateDisplayName(name);
        }}
      >
        <label htmlFor='listener-alias'>{session.roomId ? 'Your nickname in this room' : 'Your nickname in rooms'}</label>
        <input id='listener-alias' className='field' autoComplete='off' value={name} onChange={e => setDraft(e.target.value)} />
        <button className='secondary-action' disabled={!isChosenDisplayName(name) || sanitizeDisplayName(name) === session.displayName}>
          Save name
        </button>
      </form>
    </div>
  );
}
