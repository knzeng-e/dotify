import { useEffect, useRef, useState } from 'react';
import { BadgeCheck, CircleDashed, HandHeart, PenLine } from 'lucide-react';
import { useWalletContext } from '../../app/providers';
import { createCopy } from '../../i18n/language';
import { artistVisitSession } from '../../features/artist-studio/artistVisitSession';
import { readTools } from '../../features/artist-studio/studioTools';
import './studio-tools.css';

const useCopy = createCopy({
  'Your Studio tools': 'Tes outils du Studio',
  'See what you can edit and who manages technical updates. You may need to sign in.':
    'Découvre ce que tu peux modifier et qui gère les mises à jour techniques. Une connexion peut être demandée.',
  'Check my tools': 'Vérifier mes outils',
  'Checking…': 'Vérification…',
  'Check again': 'Vérifier à nouveau',
  'No recent check available. Try again later.': 'Aucune vérification récente. Réessaie un peu plus tard.',
  'You approve technical updates.': 'C’est toi qui valides les mises à jour techniques.',
  'A separate account approves technical updates.': 'Un autre compte valide les mises à jour techniques.',
  'A handover is pending. The current administrator still decides.': 'Un transfert est en attente. L’administrateur actuel garde la main.',
  'Edit titles and stories': 'Modifier les titres et les récits',
  'Editing titles and stories is currently unavailable.': 'Tu ne peux pas modifier les titres et les récits pour le moment.',
  'An update is available for editing titles and stories.': 'Une mise à jour permettrait de modifier les titres et les récits.',
  'Set how support is shared': 'Définir le partage des soutiens',
  'Checked {time} · Block {block}': 'Vérifié à {time} · Bloc {block}',
  Administrator: 'Administration'
});
const url = import.meta.env.VITE_DOTIFY_API_URL?.replace(/\/$/, '');
type Viewer = { account: `0x${string}`; runtime: string; chainId: number };

export function StudioTools({ runtime }: { runtime: string }) {
  const { connectedWallet: wallet, expectedChainId: chainId } = useWalletContext();
  if (!wallet?.evmAddress || !chainId || !url) return null;
  const signer = wallet.keyRequestSigner;
  const key = [
    runtime,
    wallet.evmAddress,
    chainId,
    wallet.method,
    signer?.signatureScheme,
    signer?.signatureScheme === 'product-sr25519-v1' ? signer.productPublicKey : null
  ].join(':');
  return <PrivateTools key={key} runtime={runtime} account={wallet.evmAddress} chainId={chainId} />;
}
function PrivateTools(viewer: Viewer) {
  const t = useCopy();
  const wallet = useWalletContext();
  const active = useRef<AbortController | null>(null);
  const [notice, setNotice] = useState<ReturnType<typeof readTools> | 'busy' | 'unavailable'>(null);
  useEffect(() => () => active.current?.abort(), []);
  useEffect(() => {
    if (!notice || typeof notice === 'string') return;
    const expire = () => {
      if (notice.expiresAt <= Date.now()) setNotice('unavailable');
    };
    const timer = setTimeout(() => setNotice('unavailable'), Math.max(0, notice.expiresAt - Date.now()));
    document.addEventListener('visibilitychange', expire);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', expire);
    };
  }, [notice]);
  async function check() {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setNotice('busy');
    try {
      const token = await artistVisitSession({
        account: viewer.account,
        chainId: viewer.chainId,
        signer: wallet.connectedWallet?.keyRequestSigner,
        getWalletClient: wallet.getActiveWalletClient
      });
      if (controller.signal.aborted) return;
      const response = await fetch(url + '/api/artist/modules', {
        headers: { authorization: 'Bearer ' + token },
        cache: 'no-store',
        redirect: 'error',
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12000)])
      });
      const result = response.ok ? readTools(await response.json(), viewer, Date.now()) : null;
      if (!controller.signal.aborted) setNotice(result ?? 'unavailable');
    } catch {
      if (!controller.signal.aborted) setNotice('unavailable');
    } finally {
      if (active.current === controller) active.current = null;
    }
  }
  return (
    <details
      className='studio-technical studio-profile-settings studio-tools'
      onToggle={event => {
        if (!event.currentTarget.open) {
          active.current?.abort();
          active.current = null;
          setNotice(null);
        }
      }}
    >
      <summary>{t('Your Studio tools')}</summary>
      <div role='status'>
        {!notice && <p>{t('See what you can edit and who manages technical updates. You may need to sign in.')}</p>}
        {notice === 'unavailable' && <p>{t('No recent check available. Try again later.')}</p>}
        {notice && typeof notice === 'object' && (
          <>
            <p>{notice.self ? t('You approve technical updates.') : t('A separate account approves technical updates.')}</p>
            {!notice.self && (
              <p>
                {t('Administrator')} <code>{notice.admin}</code>
              </p>
            )}
            {notice.transferPending && <p>{t('A handover is pending. The current administrator still decides.')}</p>}
            <ul>
              <li>
                {notice.editing ? <PenLine size={17} aria-hidden /> : <CircleDashed size={17} aria-hidden />}
                {notice.editing
                  ? t('Edit titles and stories')
                  : notice.transferPending
                    ? t('Editing titles and stories is currently unavailable.')
                    : t('An update is available for editing titles and stories.')}
              </li>
              <li>
                <HandHeart size={17} aria-hidden />
                {t('Set how support is shared')}
              </li>
            </ul>
            <small>
              {t('Checked {time} · Block {block}', {
                time: new Intl.DateTimeFormat(t.locale, { timeStyle: 'short' }).format(notice.observedAt),
                block: notice.block
              })}
            </small>
          </>
        )}
      </div>
      <button className='secondary-action compact-action' type='button' disabled={notice === 'busy'} onClick={check}>
        <BadgeCheck aria-hidden size={16} /> {notice === 'busy' ? t('Checking…') : notice ? t('Check again') : t('Check my tools')}
      </button>
    </details>
  );
}
