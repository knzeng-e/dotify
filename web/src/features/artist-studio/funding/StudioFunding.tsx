import { useLayoutEffect, useRef, useState } from 'react';
import { ArrowRight, FlaskConical, Upload } from 'lucide-react';
import { useFundingCopy } from './copy';
import { Simulation } from './Simulation';
import './funding.css';

type Props = {
  realUpload: boolean;
  busy: boolean;
  onChooseUpload: (real: boolean) => void;
};

export default function StudioFunding({ realUpload, busy, onChooseUpload }: Props) {
  const t = useFundingCopy();
  const [simulating, setSimulating] = useState(false);
  const title = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => title.current?.focus(), [realUpload, simulating]);

  if (realUpload) {
    return (
      <div className='funding-selected'>
        <h2 tabIndex={-1} ref={title}>
          {t('Dotify · real upload')}
        </h2>
        <button className='text-action' type='button' disabled={busy} onClick={() => onChooseUpload(false)}>
          {t('Change storage choice')}
        </button>
      </div>
    );
  }
  if (simulating) return <Simulation onExit={() => setSimulating(false)} />;

  return (
    <section className='funding-panel' aria-labelledby='funding-question'>
      <h2 ref={title} tabIndex={-1} id='funding-question'>
        {t('Whose storage allowance?')}
      </h2>
      <div className='funding-options'>
        <button
          className='secondary-action'
          type='button'
          aria-labelledby='funding-service'
          aria-describedby='funding-service-info'
          onClick={() => onChooseUpload(true)}
        >
          <Upload aria-hidden />
          <span>
            <strong id='funding-service'>{t('Dotify · real upload')}</strong>
            <span id='funding-service-info'>{t('Choose files for your draft. Dotify handles storage.')}</span>
          </span>
          <ArrowRight aria-hidden />
        </button>
        <button
          className='secondary-action'
          type='button'
          aria-labelledby='funding-example'
          aria-describedby='funding-example-info'
          disabled={busy}
          onClick={() => setSimulating(true)}
        >
          <FlaskConical aria-hidden />
          <span>
            <strong id='funding-example'>{t('My artist account · local simulation')}</strong>
            <span id='funding-example-info'>{t('Try a fictional recording. Your draft stays separate.')}</span>
          </span>
          <ArrowRight aria-hidden />
        </button>
      </div>
      {busy && <p role='status'>{t('An upload is in progress. Return to Dotify to follow it.')}</p>}
    </section>
  );
}
