import { useLayoutEffect, useRef, useState } from 'react';
import { useFundingCopy } from './copy';
import { cycleTime, loadReplay, nextReplay, operations, reviewPlan, saveReplay, secondsPerBlock, type Action, type Replay } from './replay';
import sample from './sample.json';

function Estimate({ plan }: { plan: ReturnType<typeof reviewPlan> }) {
  const t = useFundingCopy();
  const { months, resumed, start, review, stores, prepayments, storeBytes, startingQuota, forecast } = plan;
  const date = (value: string) => new Date(value).toLocaleDateString(t.locale, { dateStyle: 'long', timeZone: 'UTC' });
  const amount = (count: number, bytes: number | string) =>
    t('{count} operations · {size} bytes', { count: count.toLocaleString(t.locale), size: BigInt(bytes).toLocaleString(t.locale) });
  return (
    <div className='funding-estimate'>
      <div className='funding-dates'>
        <span>
          {t(resumed ? 'Resuming on {date}' : 'Example start · {date}', { date: date(start) })} · <span>{t('{months} months', { months })}</span>
        </span>
        <strong aria-live='polite'>{t('Review on {date}', { date: date(review) })}</strong>
      </div>
      <h3>{t(resumed ? '{count} operations remaining' : '{count} operations to start', { count: stores + prepayments })}</h3>
      <p>{t('{stores} for storage, {renewals} for the first renewal.', { stores, renewals: prepayments })}</p>
      <p>
        {t(
          resumed
            ? 'To resume · {count} operations, including {reserve} in reserve.'
            : 'Starting allowance · {count} operations, including {reserve} in reserve.',
          {
            count: startingQuota,
            reserve: sample.reserveBlocks
          }
        )}
      </p>
      <dl className='funding-budget' aria-live='polite' aria-atomic='true'>
        <div>
          <dt>{t('Renewal operations')}</dt>
          <dd>+{forecast.laterOperations.toLocaleString(t.locale)}</dd>
        </div>
        <div>
          <dt>{t('Estimated total by review, including reserve')}</dt>
          <dd>{forecast.operations.toLocaleString(t.locale)}</dd>
        </div>
      </dl>
      <p>{t('In this accelerated example, each part renews about every {hours} h {minutes} min.', cycleTime)}</p>
      <p>{t('The allowance may expire before the review. The review doesn’t stop renewals.')}</p>
      <details>
        <summary>{t('Storage details')}</summary>
        <dl>
          <div>
            <dt>{t('Store audio, cover and track details')}</dt>
            <dd>{amount(stores, storeBytes)}</dd>
          </div>
          <div>
            <dt>{t('Prepay the first renewal')}</dt>
            <dd>{amount(prepayments, storeBytes)}</dd>
          </div>
          <div>
            <dt>{t('Untouched reserve')}</dt>
            <dd>{amount(sample.reserveBlocks, sample.reserveBytes)}</dd>
          </div>
          <div>
            <dt>{t(plan.short ? 'Renewal allowance shortfall' : 'Renewal operations')}</dt>
            <dd>{amount(forecast.laterOperations, forecast.laterRenewBytes)}</dd>
          </div>
          <div className='funding-reserve'>
            <dt>{t('Renewal bytes including prepayments and reserve')}</dt>
            <dd>{t('{size} bytes', { size: BigInt(forecast.renewBytes).toLocaleString(t.locale) })}</dd>
          </div>
          {resumed && (
            <div>
              <dt>{t('Already debited after prepayment · excluded above')}</dt>
              <dd>{amount(sample.windows - 1, sample.debitBytes)}</dd>
            </div>
          )}
        </dl>
        <p>
          {t('Each cycle lasts {blocks} blocks at a nominal {seconds} seconds per block.', {
            blocks: sample.retention.toLocaleString(t.locale),
            seconds: secondsPerBlock
          })}
        </p>
        <p>{t('Wallet prompts may vary. This choice gives Dotify no permission to sign.')}</p>
      </details>
    </div>
  );
}

function Review({ state, choose }: { state: Replay; choose: (action: Action) => void }) {
  const t = useFundingCopy();
  const plan = reviewPlan(state);
  const { resumed, short, forecast } = plan;
  const toppedUp = state.stage === 'topped-up';
  return (
    <>
      {!resumed ? (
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
          <p>{t('After 24 hours, your approval has expired. We verified the prepayment receipt and checked that renewal is still active.')}</p>
          <p>
            {t('First stored part · {cycles} cycles, one prepaid and {debits} already debited. The estimate excludes those debits.', {
              cycles: sample.windows,
              debits: sample.windows - 1
            })}
          </p>
        </>
      )}
      <Estimate plan={plan} />
      {!resumed && (
        <fieldset className='funding-picker funding-scenarios'>
          <legend>{t('Test scenario')}</legend>
          <div className='studio-rights-picker'>
            <label>
              <input type='radio' name='funding-scenario' checked={state.stage === 'review' && !state.interrupted} onChange={() => choose('smooth')} />
              <span>{t('No interruption')}</span>
            </label>
            <label>
              <input type='radio' name='funding-scenario' checked={state.interrupted} onChange={() => choose('interrupt')} />
              <span>{t('Lose the second reply')}</span>
            </label>
            <label>
              <input type='radio' name='funding-scenario' checked={short || toppedUp} onChange={() => choose('short')} />
              <span>{t('Insufficient allowance')}</span>
            </label>
          </div>
        </fieldset>
      )}
      {(short || toppedUp) && (
        <div className='funding-shortfall'>
          <p role='status'>
            {short
              ? t('Enough to start. Renewals by the review need another {count} operations and about {size} GB.', {
                  count: forecast.laterOperations.toLocaleString(t.locale),
                  size: (Number(forecast.laterRenewBytes) / 1e9).toLocaleString(t.locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
                })
              : t('Top-up simulated for {months} months. You can still decline.', { months: state.months })}
          </p>
          <button type='button' className='secondary-action' aria-disabled={toppedUp} onClick={short ? () => choose('top-up') : undefined}>
            {t('Simulate a top-up')}
          </button>
        </div>
      )}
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
  const screen = waiting ? 'waiting' : stage === 'short' || stage === 'topped-up' ? 'review' : stage;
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
    : t('{count} of {total} initial operations confirmed', { count: complete ? operations : 2, total: operations });
  return (
    <section className='funding-panel' aria-labelledby='funding-title'>
      <header>
        <span className='studio-next-label'>{t('Local simulation · fictional artist and track')}</span>
        <h2 tabIndex={-1} id='funding-title' ref={title}>
          L’écho du large{screen !== 'review' && <span>{progress}</span>}
        </h2>
        <p>{t('Dotify would coordinate storage. The network would debit {artist}’s own allowance for each renewal.', { artist: 'Iria Noro' })}</p>
        <p>{t('No signature, payment, upload or publication. This simulation uses no real allowance.')}</p>
      </header>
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
      {stage === 'resume' && (
        <p id='funding-decline-note'>{t('Both confirmations stay in this tab. If you decline, renewal stays active for the first stored part.')}</p>
      )}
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
          <button type='button' className='primary-action' disabled={stage === 'short'} onClick={() => choose('approve')}>
            {screen === 'review' ? t('Simulate storage for this track only') : t('Simulate the remaining {count} operations', { count: operations - 2 })}
          </button>
        )}
        <button type='button' className='text-action' aria-describedby={stage === 'resume' ? 'funding-decline-note' : undefined} onClick={onExit}>
          {complete ? t('Back to choices') : waiting ? t('Stop for now') : stage === 'resume' ? t('Decline the remaining work') : t('Decline')}
        </button>
      </div>
      {!complete && stage !== 'resume' && <p>{t('Progress stays in this tab.')}</p>}
    </section>
  );
}
