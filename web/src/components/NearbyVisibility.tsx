import { useId } from 'react';
import { Globe, Link2, Radar } from 'lucide-react';
import { PREVIEW_MS } from '../../shared/room-preview.mjs';
import { NEARBY_RADII } from '../../shared/nearby-v2.mjs';

export type RoomVisibilityChoice = { visibleNearby: boolean; worldwide?: boolean; previews?: boolean; radiusKm: number };
export const NEARBY_MAX_RADIUS_KM = NEARBY_RADII[NEARBY_RADII.length - 1];

export function NearbyRadius({
  value,
  onChange,
  label = 'Distance',
  disabled = false
}: {
  value: number;
  onChange: (value: number) => void;
  label?: string;
  disabled?: boolean;
}) {
  const id = useId();

  return (
    <div className='nearby-radius'>
      <div className='nearby-radius-label'>
        <label htmlFor={id}>{label}</label>
        <output htmlFor={id}>About {value} km</output>
      </div>
      <input
        id={id}
        name='nearby-radius'
        type='range'
        min={NEARBY_RADII[0]}
        max={NEARBY_MAX_RADIUS_KM}
        step={1}
        value={value}
        aria-valuetext={`About ${value} kilometres`}
        disabled={disabled}
        onChange={event => onChange(Number(event.target.value))}
      />
      <div className='nearby-radius-marks' aria-hidden='true'>
        {[NEARBY_RADII[0], 25, NEARBY_MAX_RADIUS_KM].map(radius => (
          <span key={radius}>{radius} km</span>
        ))}
      </div>
    </div>
  );
}

export type DiscoveryMode = 'link' | 'nearby' | 'everyone';

const discoveryOptions = [
  { mode: 'link', label: 'Link only', hint: 'People with your link or room code.', Icon: Link2 },
  { mode: 'nearby', label: 'Nearby', hint: 'People around you, within the range you choose.', Icon: Radar },
  { mode: 'everyone', label: 'Everyone', hint: 'Anyone on Dotify sees your name and this track, and can join. No location shared.', Icon: Globe }
] as const;

/** One choice for who can find a room; the three modes exclude each other. */
export function DiscoveryChoice({
  value,
  onChange,
  labelledBy,
  disabled = false,
  unavailable = {}
}: {
  value: DiscoveryMode;
  onChange: (mode: DiscoveryMode) => void;
  labelledBy: string;
  disabled?: boolean;
  unavailable?: Partial<Record<DiscoveryMode, boolean>>;
}) {
  const name = useId();
  return (
    <div className='discovery-choice' role='radiogroup' aria-labelledby={labelledBy}>
      {discoveryOptions.map(({ mode, label, hint, Icon }) => (
        <label key={mode} className='discovery-option' data-selected={value === mode}>
          <input
            type='radio'
            name={name}
            value={mode}
            checked={value === mode}
            disabled={disabled || unavailable[mode]}
            aria-labelledby={`${name}-${mode}-label`}
            aria-describedby={`${name}-${mode}`}
            onChange={() => onChange(mode)}
          />
          <Icon size={18} aria-hidden='true' />
          <span className='discovery-option-label' id={`${name}-${mode}-label`}>
            {label}
          </span>
          <span className='discovery-option-hint' id={`${name}-${mode}`}>
            {hint}
          </span>
        </label>
      ))}
    </div>
  );
}

export function RoomPreviewChoice({ checked, onChange, status }: { checked: boolean; onChange: (next: boolean) => void; status?: string }) {
  const id = useId();
  if (typeof globalThis.RTCPeerConnection !== 'function') return null;
  return (
    <label className='room-preview-choice'>
      <input type='checkbox' checked={checked} aria-labelledby={id} aria-describedby={id + '-info'} onChange={event => onChange(event.currentTarget.checked)} />
      <span>
        <strong id={id}>Allow {PREVIEW_MS / 1000}-second previews</strong>
        <small id={id + '-info'}>People who find this room can sample the music before joining. A direct connection may reveal your IP address to them.</small>
        {checked && status && <small role='status'>{status}</small>}
      </span>
    </label>
  );
}

/** A choice only: permission and publication start after opening the room. */
export function NearbyVisibility({ value, onChange }: { value: RoomVisibilityChoice; onChange: (value: RoomVisibilityChoice) => void }) {
  const id = useId();
  const mode: DiscoveryMode = value.worldwide ? 'everyone' : value.visibleNearby ? 'nearby' : 'link';
  return (
    <section className='nearby-visibility' aria-labelledby={`${id}-title`}>
      <h3 id={`${id}-title`}>Who can find this room?</h3>
      <DiscoveryChoice
        value={mode}
        labelledBy={`${id}-title`}
        onChange={next => onChange({ ...value, visibleNearby: next === 'nearby', worldwide: next === 'everyone', previews: false })}
      />
      {mode !== 'link' && <p className='nearby-hint'>The artist can also find your public room, wherever they are.</p>}
      {mode !== 'link' && <RoomPreviewChoice checked={!!value.previews} onChange={previews => onChange({ ...value, previews })} />}
      {value.visibleNearby && (
        <>
          <NearbyRadius value={value.radiusKm} onChange={radiusKm => onChange({ ...value, radiusKm, previews: false })} label='Visibility range' />
          <p className='nearby-hint'>We will ask for your location when the room opens. Your exact position stays on this device.</p>
        </>
      )}
    </section>
  );
}
