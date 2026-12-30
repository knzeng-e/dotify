import { localizedNearbyStatus, useConversationCopy } from '../i18n/conversation';
import { useId, useState } from 'react';
import { ChevronRight, Globe, Link2, Radar, X } from 'lucide-react';
import type { useNearby } from '../features/rooms/useNearby';
import { DiscoveryChoice, NearbyRadius, type DiscoveryMode } from './NearbyVisibility';
import { Dialog } from './Dialog';
import { ProductNearbyFallback } from './ProductNearbyFallback';

/** Host publication is always an explicit choice, independently of scanning. */
export function NearbyControls({ nearby }: { nearby: ReturnType<typeof useNearby> }) {
  const t = useConversationCopy();
  const id = useId();
  const dismiss = () => setOpen(false);
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<DiscoveryMode>('link');
  const [radius, setRadius] = useState(5);
  const { session, state } = nearby;
  if (!session) return null;
  const selection = session.selection();
  const activeMode: DiscoveryMode = selection.source?.kind === 'worldwide' ? 'everyone' : selection.source ? 'nearby' : 'link';
  const unchanged = mode === activeMode && (mode !== 'nearby' || radius === selection.radius);
  const canRetryRemoval = state.revocationPending && state.revocationRetryable;
  const retryLabel = mode === 'link' ? t('Retry removal') : t('Retry visibility change');
  const busy = state.phase === 'locating' || state.phase === 'checking';
  const unavailable = ['stale', 'denied', 'disconnected'].includes(state.phase);
  const label = activeMode === 'everyone' ? t('Worldwide') : activeMode === 'nearby' ? t('Nearby · {radius} km', { radius: selection.radius }) : t('Link only');
  const Icon = activeMode === 'everyone' ? Globe : activeMode === 'nearby' ? Radar : Link2;
  const edit = () => {
    setMode(activeMode);
    setRadius(selection.radius);
    setOpen(true);
  };
  const apply = () => {
    setOpen(false);
    if (unchanged && state.revocationPending) void session.retryRemoval();
    else if (mode === 'link') session.stop();
    else if (!unchanged || unavailable) {
      // Cancel a pending grant before changing mode; late replies cannot publish.
      if (busy) session.stop();
      void session.start({ kind: mode === 'everyone' ? 'worldwide' : 'device' }, radius);
    }
  };
  return (
    <section className='nearby-panel-host discovery-host' aria-label={t('Room visibility')}>
      <button className='discovery-host-trigger' type='button' onClick={edit} aria-haspopup='dialog'>
        <Icon size={22} aria-hidden='true' />
        <span>
          <small>{t('Who can find this room?')}</small>
          <strong>
            {state.revocationPending
              ? canRetryRemoval
                ? t('Removal unconfirmed')
                : t('Updating visibility…')
              : state.phase === 'locating'
                ? t('Finding your area…')
                : busy
                  ? t('Updating visibility…')
                  : unavailable && activeMode !== 'link'
                    ? t('{label} · unavailable', { label })
                    : label}
          </strong>
        </span>
        <ChevronRight size={19} aria-hidden='true' />
      </button>
      {state.message && (
        <p className='nearby-status' role='status'>
          {localizedNearbyStatus(t, state.message)}
        </p>
      )}
      {unavailable && !state.revocationPending && activeMode !== 'link' && (
        <button className='text-action' type='button' onClick={() => void session.start(selection.source!, selection.radius)}>
          {t('Retry visibility')}
        </button>
      )}
      {state.locationIssue === 'host-unavailable' && <ProductNearbyFallback />}
      {open && (
        <Dialog className='discovery-sheet' labelledBy={`${id}-title`} onClose={dismiss} historyDismiss>
          <header className='discovery-sheet-heading'>
            <div>
              <span className='discovery-eyebrow'>{t('ROOM VISIBILITY')}</span>
              <h2 id={`${id}-title`}>{t('Who can find this room?')}</h2>
            </div>
            <button className='icon-button' type='button' onClick={dismiss} aria-label={t('Close visibility settings')}>
              <X size={21} />
            </button>
          </header>
          <DiscoveryChoice value={mode} labelledBy={`${id}-title`} onChange={setMode} />
          {mode === 'nearby' && <NearbyRadius value={radius} onChange={setRadius} label={t('Visibility range')} />}
          {state.revocationPending && (
            <p className='nearby-hint'>{t('Removal is not confirmed yet. The room may remain discoverable for up to 90 seconds.')}</p>
          )}
          {(mode !== 'link' || !state.revocationPending) && (
            <p className='nearby-hint'>
              {mode === 'nearby'
                ? t('Your area updates while Dotify is on screen. In the background, your room stays visible around its last area while connected.')
                : mode === 'everyone'
                  ? t('Anyone can see your room and join. Your location is not shared.')
                  : t('Only people with your link or room code can find you.')}
            </p>
          )}
          {mode !== 'link' && <p className='nearby-hint'>{t('The artist can also find your public room, wherever they are.')}</p>}
          {unchanged && canRetryRemoval && mode !== 'link' && (
            <p className='nearby-hint'>{t('Once the previous invitation is removed, Dotify will apply your visibility choice.')}</p>
          )}
          <button type='button' className='primary-action discovery-done' onClick={apply}>
            {unchanged && canRetryRemoval ? retryLabel : t('Done')}
          </button>
        </Dialog>
      )}
    </section>
  );
}
