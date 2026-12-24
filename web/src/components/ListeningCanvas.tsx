import { Eye, Image } from 'lucide-react';
import { useState, type RefObject } from 'react';
import wide from '../assets/lagon/le-fil.webp';
import square from '../assets/lagon/le-fil-square.webp';
import { Dialog } from './Dialog';

function LeFil({ decorative = false }: { decorative?: boolean }) {
  return (
    <picture>
      <source media='(max-width: 768px)' srcSet={square} />
      <img
        src={wide}
        alt={decorative ? '' : 'A thread of light connects three smiling listeners by the sea, on a train and at home.'}
        width={2172}
        height={724}
      />
    </picture>
  );
}

export function ListeningCanvas({ visible, invitationTitle }: { visible: boolean; invitationTitle: RefObject<HTMLHeadingElement> }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      {visible && (
        <>
          <div className='canvas-scene'>
            <LeFil decorative />
          </div>
          <button
            type='button'
            className='canvas-credit'
            aria-haspopup='dialog'
            aria-label='Toile · Le fil — view artwork'
            title='View artwork'
            onClick={event => {
              // WebKit leaves a clicked button unfocused. Give Dialog a return target.
              event.currentTarget.focus({ preventScroll: true });
              setOpen(true);
            }}
          >
            <Image size={15} aria-hidden='true' />
            Toile · <strong>Le fil</strong>
            <Eye size={17} aria-hidden='true' />
          </button>
        </>
      )}
      {/* A new live invitation can replace the banner while someone is reading. */}
      {open && (
        <Dialog className='canvas-dialog' size='wide' historyDismiss labelledBy='canvas-title' fallbackFocus={invitationTitle} onClose={() => setOpen(false)}>
          <LeFil />
          <div className='canvas-story'>
            <span className='lagon-kicker'>Listening canvas</span>
            <h2 id='canvas-title'>Le fil</h2>
            <p>A wave recedes. A train skirts the forest. A window opens over the city. In all three places, the chorus comes back at the same moment.</p>
            <p className='canvas-byline'>Visual study for Dotify · Generated with ImageGen</p>
            <button type='button' className='secondary-action' onClick={() => setOpen(false)}>
              Back
            </button>
          </div>
        </Dialog>
      )}
    </>
  );
}
