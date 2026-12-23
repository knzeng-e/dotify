import { dotifyNotePath, dotifyOrbit } from '../shared/branding/dotifyMarkGeometry';

/** The shared Dotify mark: six dots around one eighth note. */
export function DotifyMark({ className = 'brand-mark' }: { className?: string }) {
  return (
    <svg className={className} viewBox='0 0 48 48' aria-hidden='true' focusable='false'>
      <g className='brand-mark-orbit'>
        {dotifyOrbit.map(([cx, cy, rx, ry, angle], index) => (
          <ellipse key={index} cx={cx} cy={cy} rx={rx} ry={ry} transform={`rotate(${angle} ${cx} ${cy})`} />
        ))}
      </g>
      <circle className='brand-mark-core' cx='24' cy='24' r='12.75' />
      <path className='brand-mark-note' d={dotifyNotePath} />
    </svg>
  );
}
