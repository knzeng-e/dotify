import { useLayoutEffect, useRef, useState } from 'react';
import { useFundingCopy } from './copy';
import { loadReplay, nextReplay, operations, reviewDates, saveReplay, type Action, type Replay } from './replay';
import sample from './sample.json';

function Estimate() {
  const t = useFundingCopy();
  const amount = (count: number, bytes: number) => t('{count} operations · {size} bytes', { count, size: bytes.toLocaleString(t.locale) });
  return (
    <div className='funding-estimate'>
      <h3>{t('{count} operations for this track', { count: operations })}</h3>
      <p>{t('{stores} for storage, {renewals} for the first renewal.', { stores: sample.stores, renewals: sample.prepayments })}</p>
      <p>{t('{count} operations in all, including {reserve} kept in reserve.', { count: sample.operations, reserve: sample.reserveBlocks })}</p>
      <details>
        <summary>{t('Storage details')}</summary>
        <dl>
          <div>
            <dt>{t('Store audio, cover and track details')}</dt>
            <dd>{amount(sample.stores, sample.storeBytes)}</dd>
          </div>
          <div>
            <dt>{t('Prepay the first renewal')}</dt>
            <dd>{amount(sample.prepayments, sample.storeBytes)}</dd>
          </div>
          <div className='funding-reserve'>
            <dt>{t('Separate reserve for later renewals')}</dt>
            <dd>{amount(sample.reserveBlocks, sample.reserveBytes)}</dd>
          </div>
        </dl>
      </details>
    </div>
  );
}

function Review({ state, choose }: { state: Replay; choose: (action: Action) => void }) {
  const t = useFundingCopy();
  const { start, review } = reviewDates(state);
  const date = (value: string) => new Date(value).toLocaleDateString(t.locale, { dateStyle: 'long', timeZone: 'UTC' });
  const first = state.stage === 'review';
  return (
    <>
      {first ? (
        <fieldset className='funding-picker'>
          <legend>{t('Review after')}</legend>
          <div className='studio-rights-picker'>
            {([6, 12] as const).map(months => (
              <label key={months}>
                <input type='radio' name='funding-duration' checked={state.months === months} onChange={() => choose(months)} />
                <span>{t('{months} months', { months })}</span>
              </label>
            ))}
          </div>
        </fieldset>
      ) : (
        <>
          <p>{t('The receipt confirms the first prepayment. Your previous approval expired after 24 hours. Review the remaining work and the new date.')}</p>
          <strong>
            {t('{stores} storage operations and {prepayments} prepayments left', { stores: sample.stores - 1, prepayments: sample.prepayments - 1 })}
          </strong>
        </>
      )}
      <div className='funding-dates'>
        <span>
          {t('Example start · {date}', { date: date(start) })} · {t('{months} months', { months: state.months })}
        </span>
        <strong aria-live='polite'>{t('Review on {date}', { date: date(review) })}</strong>
        <p>{t('This is a forecast. Later renewals need available allowance and can continue past the review date.')}</p>
      </div>
      {first ? (
        <Estimate />
      ) : (
        <details>
          <summary>{t('Original estimate for the whole track')}</summary>
          <Estimate />
        </details>
      )}
      {first && (
        <fieldset className='funding-picker'>
          <legend>{t('Test scenario')}</legend>
          <div className='studio-rights-picker'>
            <label>
              <input type='radio' name='funding-scenario' checked={!state.interrupted} onChange={() => choose('smooth')} />
              <span>{t('No interruption')}</span>
            </label>
            <label>
              <input type='radio' name='funding-scenario' checked={state.interrupted} onChange={() => choose('interrupt')} />
              <span>{t('Lose the second reply')}</span>
            </label>
          </div>
        </fieldset>
      )}
      <p>{t('Wallet prompts may vary. This choice gives Dotify no permission to sign.')}</p>
    </>
  );
}

// Receives only a local exit action. The service editor, including its inputs
// and callbacks, is unmounted for the entire lifetime of this example.
export function Simulation({ onExit }: { onExit: () => void }) {
  const t = useFundingCopy();
  const [state, setState] = useState(loadReplay);
  const [failed, setFailed] = useState(false);
  const [checks, setChecks] = useState(0);
  const title = useRef<HTMLHeadingElement>(null);
  const stage = state?.stage;
  const waiting = stage === 'missing' || stage === 'checked';
  const screen = waiting ? 'waiting' : stage;
  useLayoutEffect(() => title.current?.focus(), [screen]);

  if (!state)
    return (
      <section className='funding-panel'>
        <h2 tabIndex={-1} ref={title}>
          {t('My artist account · local simulation')}
        </h2>
        <p role='alert'>{t('This tab can’t read the simulation. Check tab storage or open a fresh tab.')}</p>
        <div className='funding-actions'>
          <button type='button' className='secondary-action' onClick={() => setState(loadReplay())}>
            {t('Try again')}
          </button>
          <button type='button' className='text-action' onClick={onExit}>
            {t('Back to choices')}
          </button>
        </div>
      </section>
    );

  const choose = (action: Action) => {
    const next = nextReplay(state, action);
    if (action === 'check') setChecks(n => n + 1);
    if (next === state) return;
    const saved = saveReplay(next);
    setFailed(!saved);
    if (saved) setState(next);
  };
  const complete = stage === 'complete';
  const progress = waiting
    ? t('1 confirmed · 1 to check')
    : t('{count} of {total} operations confirmed', { count: complete ? operations : 2, total: operations });
  return (
    <section className='funding-panel' aria-labelledby='funding-title'>
      <header>
        <span className='studio-next-label'>{t('Local simulation · fictional artist and track')}</span>
        <h2 tabIndex={-1} id='funding-title' ref={title}>
          L’écho du large{stage !== 'review' && <span>{progress}</span>}
        </h2>
        <p>{t('Example artist account · {artist}', { artist: 'Iria Noro' })}</p>
      </header>
      <p>{t('This simulation sends no files, uses no allowance and publishes nothing.')}</p>
      {waiting ? (
        <>
          <p>{t('The first storage operation went through. The reply for its prepayment was lost. Check the original operation before continuing.')}</p>
          <p role='status'>{stage === 'checked' && <span key={checks}>{t('Still no matching receipt. Nothing was resent.')}</span>}</p>
        </>
      ) : complete ? (
        <p className='funding-result' role='status'>
          {t('Storage simulation complete. This test didn’t publish the track or give listeners access.')}
        </p>
      ) : (
        <Review state={state} choose={choose} />
      )}
      {failed && <p role='alert'>{t('This tab couldn’t save your choice. Progress is unchanged.')}</p>}
      <div className='funding-actions'>
        {waiting ? (
          <>
            <button type='button' className='secondary-action' onClick={() => choose('check')}>
              {t('Check again')}
            </button>
            {stage === 'checked' && (
              <button type='button' className='primary-action' onClick={() => choose('show-receipt')}>
                {t('Simulate a matching receipt after 24 hours')}
              </button>
            )}
          </>
        ) : complete ? (
          <button type='button' className='secondary-action' onClick={() => choose('restart')}>
            {t('Start a new simulation')}
          </button>
        ) : (
          <button type='button' className='primary-action' onClick={() => choose('approve')}>
            {stage === 'review' ? t('Simulate storage for this track only') : t('Simulate the remaining {count} operations', { count: operations - 2 })}
          </button>
        )}
        <button type='button' className='text-action' onClick={onExit}>
          {complete ? t('Back to choices') : waiting ? t('Stop for now') : t('Decline')}
        </button>
      </div>
      {!complete && <p>{t('Progress stays in this tab.')}</p>}
    </section>
  );
}
