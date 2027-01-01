import { createRoot } from 'react-dom/client';
import { useState } from 'react';
import { CoverImage } from '../../src/components/CoverImage';
import { resolveSystemArtwork } from '../../src/features/player/systemArtwork';

function Rehearsal() {
  const [images, setImages] = useState<{ ref: string; width: number; copies?: number; lazy?: boolean; artist: string } | null>(null);
  const [loads, setLoads] = useState(0);
  const [failures, setFailures] = useState(0);
  const [paint, setPaint] = useState<number | null>(null);
  const [native, setNative] = useState('');
  function show(ref: string, width: number, copies = 1, lazy = false, artist = 'Artist') {
    performance.clearMarks();
    performance.mark('show');
    setPaint(null);
    setLoads(0);
    setFailures(0);
    setImages({ ref, width, copies, lazy, artist });
  }
  Object.assign(window, { showCover: show });
  async function compose() {
    const values = await resolveSystemArtwork({ title: 'Music', artist: 'Artist', imageRef: images?.ref }, new AbortController().signal);
    setNative(values[0]?.src.startsWith('data:image/png') ? 'png' : 'url');
  }
  return (
    <div data-ready='true' data-painted={paint} data-native={native} data-loads={loads} data-errors={failures}>
      <button onClick={compose}>Compose artwork</button>
      <div style={{ marginTop: images?.lazy ? '10000px' : '20px' }}>
        {images &&
          Array.from({ length: images.copies ?? 1 }, (_, index) => (
            <CoverImage
              key={index}
              alt={images.artist + ' cover'}
              src={images.ref}
              sizes={images.width + 'px'}
              style={{ display: 'block', width: images.width, height: images.width }}
              loading={images.lazy ? 'lazy' : 'eager'}
              onError={() => setFailures(v => v + 1)}
              onLoad={event => {
                setLoads(v => v + 1);
                const img = event.currentTarget;
                const src = img.currentSrc;
                if (src.startsWith('data:')) return;
                void img
                  .decode()
                  .then(() =>
                    requestAnimationFrame(() =>
                      requestAnimationFrame(() => {
                        if (img.isConnected && img.currentSrc === src) setPaint(Math.round(performance.measure('visible', 'show').duration));
                      })
                    )
                  )
                  .catch(() => {});
              }}
            />
          ))}
      </div>
    </div>
  );
}
createRoot(document.getElementById('root')!).render(<Rehearsal />);
