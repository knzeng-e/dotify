import { usePlayerCopy } from '../i18n/player';
import { SkipBack, SkipForward } from 'lucide-react';
import { useLayoutEffect, type RefObject } from 'react';
import type { TrackSwipeScene } from '../features/player/useTrackSwipe';
import { CoverImage } from './CoverImage';
import { paintRoomLight } from './RoomOrbit';

interface SleeveProps {
  current: { id: string; imageRef?: string; title: string };
  scene: TrackSwipeScene | null;
  canSkip: boolean;
  light?: RefObject<HTMLCanvasElement>;
  surface: RefObject<HTMLDivElement>;
}

/** Keep each cover keyed to its song. The second sleeve can become the first
 * without a screenshot, an extra player or a second download on release. */
export function PlayerSleeves({ current, scene, canSkip, light, surface }: SleeveProps) {
  const t = usePlayerCopy();
  const cards = scene ? [scene.from, scene.to] : [current];

  // An image decoded underneath the outgoing one may already have fired
  // load. The room's lighting follows only the committed selection.
  useLayoutEffect(() => {
    if (!light?.current || scene?.phase !== 'throw') return;
    const image = surface.current?.querySelector<HTMLImageElement>('img[data-current-cover]');
    if (image?.complete) paintRoomLight(light.current, image);
  }, [scene, light, surface]);

  return (
    <>
      {cards.map((card, index) => {
        const active = card.id === current.id;
        return (
          <CoverImage
            key={card.id}
            data-current-cover={active || undefined}
            className={scene ? (index === 0 ? 'sleeve-front' : 'sleeve-under') : undefined}
            onLoad={active && light ? event => paintRoomLight(light.current, event.currentTarget) : undefined}
            src={card.imageRef}
            alt=''
            fallbackLabel={card.title}
            loading='eager'
            draggable={false}
            fetchPriority={active ? 'high' : 'low'}
            sizes='(max-width: 760px) calc(100vw - 40px), 440px'
          />
        );
      })}
      {canSkip && (
        <span className='track-swipe-hint' aria-hidden='true'>
          <span>
            <SkipBack size={18} /> {t('Previous')}
          </span>
          <span>
            {t('Next')} <SkipForward size={18} />
          </span>
        </span>
      )}
    </>
  );
}
