import { Avatar } from './Presence';

// This mirrors the in-room roster only. A partial roster is a count, never
// a set of guessed identities. The header opens the full accessible list.
export function RoomOrbit({ names, total }: { names: string[]; total: number }) {
  const people = names.slice(0, total > 6 ? 5 : 6);
  const remaining = total - people.length;
  const seats = people.length + Number(remaining > 0);
  return (
    <div className='room-orbit' aria-hidden='true'>
      {Array.from({ length: seats }, (_, index) => {
        const angle = (index * 2 * Math.PI) / seats - 0.48;
        return (
          <span key={index} className='room-seat' style={{ left: 50 + 50 * Math.cos(angle) + '%', top: 50 + 50 * Math.sin(angle) + '%' }}>
            {index === people.length ? <span className='room-seat-count'>+{remaining}</span> : <Avatar name={people[index]} size={38} host={index === 0} />}
          </span>
        );
      })}
    </div>
  );
}

// Paint the already decoded cover once. Never request another image or read
// pixels back from a remote gateway. CSS supplies the fallback if unavailable.
export function paintRoomLight(canvas: HTMLCanvasElement | null, image: HTMLImageElement) {
  if (!canvas || !image.naturalWidth) return;
  const context = canvas.getContext('2d');
  context?.clearRect(0, 0, canvas.width, canvas.height);
  context?.drawImage(image, 0, 0, canvas.width, canvas.height);
}
