import { useAppCopy } from '../i18n/app';
import { Bookmark } from 'lucide-react';
import { useState } from 'react';
import { isChosenDisplayName, sanitizeDisplayName } from '../features/identity/walletIdentity';
import { useSessionContext } from '../app/providers';

export function ListeningProfile({ onFavorites }: { onFavorites: () => void }) {
  const t = useAppCopy();
  const session = useSessionContext();
  const [draft, setDraft] = useState<string | null>(null);
  const name = draft ?? (isChosenDisplayName(session.displayName) ? session.displayName : '');
  return (
    <div className='listening-profile'>
      <button className='secondary-action' type='button' onClick={onFavorites}>
        <Bookmark size={18} />
        {t('My favorites')}
      </button>
      <form
        onSubmit={event => {
          event.preventDefault();
          if (!isChosenDisplayName(name)) return;
          setDraft(null);
          session.updateDisplayName(name);
        }}
      >
        <label htmlFor='listener-alias'>{session.roomId ? t('Your nickname in this room') : t('Your nickname in rooms')}</label>
        <input id='listener-alias' className='field' autoComplete='off' placeholder={t('e.g. Lou')} value={name} onChange={e => setDraft(e.target.value)} />
        <button className='secondary-action' disabled={!isChosenDisplayName(name) || sanitizeDisplayName(name) === session.displayName}>
          {t('Save name')}
        </button>
      </form>
    </div>
  );
}
