import type { TrackCoverage } from '../../features/artist-studio/coverage';
import { createCopy } from '../../i18n/language';
import './coverage-details.css';

const useCopy = createCopy({
  'Track files · {size}': 'Fichiers du titre · {size}',
  'Track files · Review allowance': 'Fichiers du titre · Quota à vérifier',
  Recording: 'Audio',
  Cover: 'Pochette',
  'Generated cover · no file to renew': 'Pochette générée · aucun fichier à renouveler',
  'Track details': 'Fiche',
  Stored: 'Conservées',
  'Auto-renewal': 'Renouv. auto',
  'File parts stored and set to renew automatically': 'Parties des fichiers conservées et en renouvellement automatique',
  'First renewal prepaid for one of {total} parts.': 'Premier renouvellement prépayé pour une partie sur {total}.',
  'First renewal prepaid for {count} of {total} parts.': 'Premier renouvellement prépayé pour {count} parties sur {total}.',
  'One part is also used by another track. It counts once in your budget.': 'Une partie sert aussi à un autre titre. Elle ne compte qu’une fois.',
  '{count} parts shared with other tracks count once in your budget.': 'Les {count} parties communes à plusieurs titres ne comptent qu’une fois.',
  'Your storage budget': 'Ton budget de stockage',
  'For this track through {date}': 'Pour ce titre jusqu’au {date}',
  'Across {titles} tracks, through {date}': 'Pour {titles} titres, jusqu’au {date}',
  'To set up': 'À activer',
  'Later renewals, estimated': 'Renouvellements à prévoir',
  'Keep in reserve': 'À garder en réserve',
  '{count} actions · {size}': '{count} opérations · {size}',
  '1 action · {size}': '1 opération · {size}',
  'Your allowance may not cover the full period. Review it with Dotify.':
    'Ton quota risque de ne pas suffire pour toute la période. Fais le point avec Dotify.',
  'Renewals may continue past this date.': 'Les renouvellements peuvent continuer après cette date.',
  'Estimates assume six seconds per block.': 'Le calcul prévoit six secondes par bloc.',
  'Checked at block {head}': 'Vérification au bloc {head}',
  'Check details': 'Détail du contrôle',
  'Allowance through block {end}': 'Quota jusqu’au bloc {end}',
  'Earliest known expiry · block {end}': 'Première échéance connue · bloc {end}',
  B: 'o',
  kB: 'ko',
  MB: 'Mo',
  GB: 'Go'
});

export function CoverageDetails({ value }: { value: TrackCoverage }) {
  const t = useCopy();
  const { all, files, budget, grantEnd, expires } = value;
  const number = new Intl.NumberFormat(t.locale).format;
  const size = (n: number) => {
    const index = n >= 1e9 ? 3 : n >= 1e6 ? 2 : n >= 1e3 ? 1 : 0;
    const label = (['B', 'kB', 'MB', 'GB'] as const)[index];
    return new Intl.NumberFormat(t.locale, { maximumFractionDigits: 2 }).format(n / 1000 ** index) + ' ' + t(label);
  };
  const quantity = (entry: { operations: number; bytes: number }) =>
    t(entry.operations === 1 ? '1 action · {size}' : '{count} actions · {size}', { count: number(entry.operations), size: size(entry.bytes) });
  const date = budget && new Intl.DateTimeFormat(t.locale, { dateStyle: 'long', timeZone: 'UTC' }).format(budget.until);
  return (
    <details className='recording-coverage'>
      <summary>
        {budget?.reviewGrant && <span className='coverage-review'>{t('Track files · Review allowance')}</span>}
        <span>{t('Track files · {size}', { size: size(value.bytes) })}</span>
      </summary>
      <table>
        <caption>{t('File parts stored and set to renew automatically')}</caption>
        <thead>
          <tr>
            <td />
            <th scope='col'>{t('Stored')}</th>
            <th scope='col'>{t('Auto-renewal')}</th>
          </tr>
        </thead>
        <tbody>
          {(
            [
              ['audio', 'Recording'],
              ['cover', 'Cover'],
              ['metadata', 'Track details']
            ] as const
          ).map(([field, label]) => {
            const { total, retained, scheduled } = files[field];
            if (field === 'cover' && total === 0) return null;
            return (
              <tr key={field}>
                <th scope='row'>{t(label)}</th>
                <td data-complete={retained === total}>
                  {number(retained)}/{number(total)}
                </td>
                <td data-complete={scheduled === total}>
                  {number(scheduled)}/{number(total)}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {files.cover.total === 0 && <p>{t('Generated cover · no file to renew')}</p>}
      {!!all.prepaid && (
        <p>
          {t(all.prepaid === 1 ? 'First renewal prepaid for one of {total} parts.' : 'First renewal prepaid for {count} of {total} parts.', {
            count: number(all.prepaid),
            total: number(all.total)
          })}
        </p>
      )}
      {!!value.shared && (
        <p>
          {t(
            value.shared === 1
              ? 'One part is also used by another track. It counts once in your budget.'
              : '{count} parts shared with other tracks count once in your budget.',
            { count: number(value.shared) }
          )}
        </p>
      )}
      {budget && date && (
        <div className='coverage-estimate'>
          <strong>{t('Your storage budget')}</strong>
          <p>{t(budget.titles === 1 ? 'For this track through {date}' : 'Across {titles} tracks, through {date}', { titles: number(budget.titles), date })}</p>
          <dl>
            {budget.first.operations > 0 && (
              <div>
                <dt>{t('To set up')}</dt>
                <dd>{quantity(budget.first)}</dd>
              </div>
            )}
            <div>
              <dt>{t('Later renewals, estimated')}</dt>
              <dd>{quantity(budget.later)}</dd>
            </div>
            <div>
              <dt>{t('Keep in reserve')}</dt>
              <dd>{quantity(budget.reserve)}</dd>
            </div>
          </dl>
          {budget.reviewGrant && <p>{t('Your allowance may not cover the full period. Review it with Dotify.')}</p>}
          <small>{t('Renewals may continue past this date.')}</small>
        </div>
      )}
      <details className='coverage-observation'>
        <summary>{t('Check details')}</summary>
        <small>
          {budget && (
            <>
              {t('Estimates assume six seconds per block.')}
              <br />
            </>
          )}
          {t('Checked at block {head}', { head: number(value.head) })}
          {expires !== null && (
            <>
              <br />
              {t('Earliest known expiry · block {end}', { end: number(expires) })}
            </>
          )}
          {grantEnd !== null && (
            <>
              <br />
              {t('Allowance through block {end}', { end: number(grantEnd) })}
            </>
          )}
        </small>
      </details>
    </details>
  );
}
