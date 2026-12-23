/** A local illustration, never a published release or an uploaded cover. */
export function StudioSleeve({ name }: { name: string }) {
  return (
    <div className='studio-sleeve' aria-hidden='true'>
      <div className='studio-vinyl' />
      <div className='studio-jacket'>
        <span dir='auto'>{name.trim()}</span>
      </div>
    </div>
  );
}
