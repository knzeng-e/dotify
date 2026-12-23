import { useId, useState } from 'react';
import { ChevronRight, Globe, Link2, Radar, X } from 'lucide-react';
import type { useNearby } from '../features/rooms/useNearby';
import type { useRoomPreviewHost } from '../features/rooms/useRoomPreviewHost';
import { DiscoveryChoice, RoomPreviewChoice, NearbyRadius, type DiscoveryMode } from './NearbyVisibility';
import { Dialog } from './Dialog';
import { ProductNearbyFallback } from './ProductNearbyFallback';

/** Host publication is always an explicit choice, independently of scanning. */
export function NearbyControls({ nearby, previewHost }: { nearby: ReturnType<typeof useNearby>; previewHost?: ReturnType<typeof useRoomPreviewHost> }) {
  const id = useId();
  const dismiss = () => setOpen(false);
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<DiscoveryMode>('link');
  const [radius, setRadius] = useState(5);
  const { session, state } = nearby;
  if (!session) return null;
  const selection = session.selection();
  const activeMode: DiscoveryMode = selection.source?.kind === 'worldwide' ? 'everyone' : selection.source ? 'nearby' : 'link';
  const busy = state.phase === 'locating' || state.phase === 'checking';
  const unavailable = ['stale', 'denied', 'disconnected'].includes(state.phase);
  const label = activeMode === 'everyone' ? 'Worldwide' : activeMode === 'nearby' ? `Nearby · ${selection.radius} km` : 'Link only';
  const Icon = activeMode === 'everyone' ? Globe : activeMode === 'nearby' ? Radar : Link2;
  const edit = () => {
    setMode(activeMode);
    setRadius(selection.radius);
    setOpen(true);
  };
  const apply = () => {
    setOpen(false);
    if (mode === 'link' || mode !== activeMode || (mode === 'nearby' && radius !== selection.radius)) previewHost?.setEnabled(false);
    if (mode === 'link') session.stop();
    else if (mode !== activeMode || (mode === 'nearby' && radius !== selection.radius) || unavailable) {
      // Cancel a pending grant before changing mode; late replies cannot publish.
      session.stop();
      void session.start({ kind: mode === 'everyone' ? 'worldwide' : 'device' }, radius);
    }
  };
  return (
    <section className='nearby-panel-host discovery-host' aria-label='Room visibility'>
      <button className='discovery-host-trigger' type='button' onClick={edit} aria-haspopup='dialog'>
        <Icon size={22} aria-hidden='true' />
        <span>
          <small>Who can find this room?</small>
          <strong>
            {state.revocationPending
              ? 'Updating visibility…'
              : state.phase === 'locating'
                ? 'Finding your area…'
                : busy
                  ? 'Updating visibility…'
                  : unavailable && activeMode !== 'link'
                    ? `${label} · unavailable`
                    : label}
          </strong>
        </span>
        <ChevronRight size={19} aria-hidden='true' />
      </button>
      {state.message && (
        <p className='nearby-status' role='status'>
          {state.message}
        </p>
      )}
      {unavailable && activeMode !== 'link' && (
        <button className='text-action' type='button' onClick={() => void session.start(selection.source!, selection.radius)}>
          Retry visibility
        </button>
      )}
      {previewHost && activeMode !== 'link' && state.phase === 'active' && !state.revocationPending && (
        <RoomPreviewChoice
          checked={previewHost.enabled}
          onChange={previewHost.setEnabled}
          status={
            previewHost.status === 'unavailable'
              ? 'Previews are unavailable. You can still share your link.'
              : previewHost.count
                ? previewHost.count + ' previewing now'
                : previewHost.status === 'sharing'
                  ? 'Live preview available'
                  : 'Starts when the music plays.'
          }
        />
      )}
      {state.locationIssue === 'host-unavailable' && <ProductNearbyFallback />}
      {open && (
        <Dialog className='discovery-sheet' labelledBy={`${id}-title`} onClose={dismiss} historyDismiss>
          <header className='discovery-sheet-heading'>
            <div>
              <span className='discovery-eyebrow'>ROOM VISIBILITY</span>
              <h2 id={`${id}-title`}>Who can find this room?</h2>
            </div>
            <button className='icon-button' type='button' onClick={dismiss} aria-label='Close visibility settings'>
              <X size={21} />
            </button>
          </header>
          <DiscoveryChoice value={mode} labelledBy={`${id}-title`} onChange={setMode} />
          {mode === 'nearby' && <NearbyRadius value={radius} onChange={setRadius} label='Visibility range' />}
          <p className='nearby-hint'>
            {mode === 'nearby'
              ? 'Your area updates while Dotify is on screen. In the background, your room stays visible around its last area while connected.'
              : mode === 'everyone'
                ? 'Anyone can see your room and join. Your location is not shared.'
                : state.revocationPending
                  ? 'Removal is not confirmed yet. The room may remain discoverable for up to 90 seconds.'
                  : 'Only people with your link or room code can find you.'}
          </p>
          {mode !== 'link' && <p className='nearby-hint'>The artist can also find your public room, wherever they are.</p>}
          <button type='button' className='primary-action discovery-done' onClick={apply}>
            Done
          </button>
        </Dialog>
      )}
    </section>
  );
}
