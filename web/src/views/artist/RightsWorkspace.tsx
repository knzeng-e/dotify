import { useStudioCopy } from '../../i18n/studioViews';
import { useId, useState, type ComponentProps, type ReactNode } from 'react';
import type { Address } from 'viem';
import { ContributionPolicyEditor } from './ContributionPolicyEditor';
import { SupportAgreements } from './SupportAgreements';

const tasks = [
  { id: 'listening', label: 'Listening' },
  { id: 'agreements', label: 'Agreements' },
  { id: 'gifts', label: 'Gifts & tips' }
] as const;

export type RightsTask = (typeof tasks)[number]['id'];

type Props = ComponentProps<typeof SupportAgreements> & {
  task: RightsTask | null;
  onChange: (task: RightsTask) => void;
  runtime: Address | null;
  children: ReactNode;
};

export function RightsWorkspace({ task: requestedTask, onChange, children, runtime, tracks, history }: Props) {
  const t = useStudioCopy();
  const group = useId();
  const task = requestedTask === 'gifts' && !runtime ? 'listening' : requestedTask;
  const [visitedGifts, setVisitedGifts] = useState(false);

  // Keep the release selection and unfinished edits in place across tasks.
  // The separate contribution policy only needs a read when its editor is opened.
  return (
    <>
      {task && (
        <fieldset className='studio-rights-picker'>
          <legend className='sr-only'>{t('Rights and support task')}</legend>
          {tasks.map(
            item =>
              (item.id !== 'gifts' || runtime) && (
                <label key={item.id}>
                  <input
                    type='radio'
                    name={group}
                    value={item.id}
                    checked={task === item.id}
                    onChange={() => {
                      if (item.id === 'gifts') setVisitedGifts(true);
                      onChange(item.id);
                    }}
                  />
                  <span>{t.known(item.label)}</span>
                </label>
              )
          )}
        </fieldset>
      )}
      <div hidden={task !== null && task !== 'listening'}>{children}</div>
      {task && (
        <>
          <div className='studio-rights-form' hidden={task !== 'agreements'}>
            <SupportAgreements tracks={tracks} history={history} />
          </div>
          {runtime && (visitedGifts || task === 'gifts') && (
            <div className='studio-rights-form' hidden={task !== 'gifts'}>
              <ContributionPolicyEditor key={runtime} runtime={runtime} tracks={tracks} />
            </div>
          )}
        </>
      )}
    </>
  );
}
