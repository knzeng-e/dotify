import { useEffect, useRef, useState } from 'react';
import { createCopy } from '../../../i18n/language';
import { trialGraph, requireTrial } from './fixture';
import { keyFor, readTrial, runTrial, scopeForTrial, type Scope } from './session';
import { trialHost, retrieveGraph } from './host';

const useCopy = createCopy({
  'Artist storage test · DevNet': 'Essai de stockage artiste · DevNet',
  'Five public test blocks, {size} bytes. No song is uploaded.': 'Cinq blocs publics de test, {size} octets. Aucun morceau envoyé.',
  'Only use a dedicated test account. Each signature uses its allowance. Renewals continue while you’re away, until cancelled after the first cycle.':
    'Utilise un compte de test dédié. Chaque signature consomme son quota. Les renouvellements continuent en ton absence. Tu peux les arrêter après le premier cycle.',
  'Inspect without signing': 'Vérifier sans signer',
  'Checking this device…': 'Vérification en cours…',
  'This check did not finish. Inspect the same account on this device before trying again.':
    'Vérification incomplète. Contrôle le même compte sur cet appareil avant de réessayer.',
  'Keep this device and its local records until you have stopped every renewal.':
    'Garde cet appareil et ses données locales jusqu’à l’arrêt de tous les renouvellements.',
  'Account {address} · {count} of 5 scheduled': 'Compte {address} · {count} sur 5 programmés',
  'Remaining · {count} operations, {store} bytes to store, {renew} bytes to renew':
    'Solde · {count} opérations, {store} octets à stocker, {renew} octets à renouveler',
  'Review the next test operation': 'Vérifier la prochaine opération de test',
  'Write {size} bytes': 'Écrire {size} octets',
  'Prepay and renew {size} bytes': 'Préautoriser et renouveler {size} octets',
  'Stop this renewal': 'Arrêter ce renouvellement',
  'Continue to the second test': 'Passer au second essai',
  'Retire the first test': 'Retirer le premier essai',
  'Finish and review cancellations': 'Terminer et vérifier les arrêts',
  'The first cycle is prepaid. Check back after it runs to stop renewal.':
    'Le premier cycle est prépayé. Reviens après son exécution pour arrêter le renouvellement.',
  'All test renewals have stopped. Existing data may remain available.':
    'Tous les renouvellements de test sont arrêtés. Les données existantes peuvent rester accessibles.',
  'Check your allowance and the network’s remaining space.': 'Vérifie ton quota et la place disponible sur le réseau.',
  'A previous signature needs review. No automatic retry.': 'Une signature précédente reste à vérifier. Aucun renvoi automatique.',
  'These blocks need operator review.': 'Ces blocs doivent être vérifiés avec l’équipe.',
  'Your wallet declined. No request was sent.': 'Ton portefeuille a refusé. Rien n’a été envoyé.',
  'Nothing was sent. Check your account and allowance again.': 'Rien n’a été envoyé. Vérifie à nouveau ton compte et ton quota.',
  'Read all five blocks from the Host': 'Relire les cinq blocs via le Host',
  'Five blocks retrieved and verified.': 'Cinq blocs relus et vérifiés.',
  'Private inspection record': 'Relevé privé de vérification',
  'Stored on this device. Share only with the operator you chose.': 'Conservé sur cet appareil. Partage-le uniquement avec la personne chargée du test.',
  'Inspect again to refresh the next operation.': 'Relance la vérification pour actualiser la prochaine opération.'
});
type Result = Awaited<ReturnType<typeof runTrial>>;
type Choice = Parameters<typeof runTrial>[3] | 'retrieve';
export default function Trial({ projection, runtime, owner, publicKey }: { projection: unknown; runtime: string; owner: string; publicKey: string }) {
  const [openedAt] = useState(Date.now);
  const s = scopeForTrial(projection, runtime, owner, publicKey, openedAt);
  if (!s) return null;
  try {
    if ((!s.available || s.admitUntil <= openedAt) && localStorage.getItem(keyFor(s)) === null) return null;
  } catch {
    return null;
  }
  return <Panel key={keyFor(s) + s.observed} scope={s} />;
}
function Panel({ scope: s }: { scope: Scope }) {
  const t = useCopy();
  const [record, setRecord] = useState<Result | null>(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);
  useEffect(() => {
    if (!record?.approval) return;
    const until = setTimeout(
      () => {
        setRecord(null);
        setMessage(t('Inspect again to refresh the next operation.'));
      },
      Math.max(0, record.approval.expires - Date.now())
    );
    return () => clearTimeout(until);
  }, [record, t]);
  async function act(choice: Choice) {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    const timeout = AbortSignal.timeout(150000);
    const signal = AbortSignal.any([controller.signal, timeout]);
    // Host prompts cannot always be dismissed by the app. A timed-out
    // request keeps its device lock and pending intent until it settles.
    const expired = () => {
      if (controller.signal.aborted || active.current !== controller) return;
      active.current = null;
      setBusy(false);
      setMessage(t('This check did not finish. Inspect the same account on this device before trying again.'));
    };
    timeout.addEventListener('abort', expired, { once: true });
    setMessage('');
    setBusy(true);
    setRecord(null);
    try {
      await navigator.locks.request(keyFor(s), { ifAvailable: true }, async lock => {
        requireTrial(lock && Date.now() - s.observed < 600000);
        const port = await trialHost(s, signal);
        try {
          const next = await runTrial(s, port, localStorage, choice === 'retrieve' ? 'read' : choice, signal);
          signal.throwIfAborted();
          if (choice === 'retrieve') {
            requireTrial(next.action.kind === 'advance' && next.action.to === 'second-only');
            await retrieveGraph(s, signal);
            signal.throwIfAborted();
            setMessage(t('Five blocks retrieved and verified.'));
          }
          setRecord(next);
        } finally {
          port.destroy();
        }
      });
    } catch {
      if (!controller.signal.aborted && active.current === controller) {
        let pending = false;
        try {
          pending = !!readTrial(s, localStorage).pending;
        } catch {
          pending = true;
        }
        setMessage(
          pending
            ? t('A previous signature needs review. No automatic retry.')
            : t('This check did not finish. Inspect the same account on this device before trying again.')
        );
      }
    } finally {
      timeout.removeEventListener('abort', expired);
      if (active.current === controller) {
        if (!controller.signal.aborted) setBusy(false);
        active.current = null;
      }
    }
  }
  const button = (label: string, action: Choice) => (
    <button type='button' disabled={busy} className='secondary-action compact-action' onClick={() => void act(action)}>
      {label}
    </button>
  );
  const step = record?.action;
  const notices = {
    prepaid: t('The first cycle is prepaid. Check back after it runs to stop renewal.'),
    closed: t('All test renewals have stopped. Existing data may remain available.'),
    shortfall: t('Check your allowance and the network’s remaining space.'),
    uncertain: t('A previous signature needs review. No automatic retry.'),
    review: t('These blocks need operator review.'),
    declined: t('Your wallet declined. No request was sent.'),
    'not-sent': t('Nothing was sent. Check your account and allowance again.')
  };
  const blocks = trialGraph(s.id);
  return (
    <details
      className='trial-panel'
      onToggle={event => {
        if (!event.currentTarget.open) {
          active.current?.abort();
          active.current = null;
          setBusy(false);
          setRecord(null);
          setMessage('');
        }
      }}
    >
      <summary>{t('Artist storage test · DevNet')}</summary>
      <p>{t('Five public test blocks, {size} bytes. No song is uploaded.', { size: blocks.reduce((a, b) => a + b.data.length, 0) })}</p>
      <p>
        {t('Only use a dedicated test account. Each signature uses its allowance. Renewals continue while you’re away, until cancelled after the first cycle.')}
      </p>
      <p>{t('Keep this device and its local records until you have stopped every renewal.')}</p>
      {button(t('Inspect without signing'), 'read')}
      <p role='status'>{busy ? t('Checking this device…') : message || (step && step.kind !== 'ask' && step.kind !== 'advance' ? notices[step.kind] : '')}</p>
      {record?.read && record.book && (
        <>
          <p>
            {t('Account {address} · {count} of 5 scheduled', {
              address: s.owner.slice(0, 6) + '…' + s.owner.slice(-4),
              count: Object.values(record.read.inventory).filter(x => x?.registration === 'ongoing' || x?.registration === 'prepaid').length
            })}
          </p>
          <p>
            {t('Remaining · {count} operations, {store} bytes to store, {renew} bytes to renew', {
              count: record.read.ops,
              store: record.read.store.toLocaleString(t.locale),
              renew: record.read.renew.toLocaleString(t.locale)
            })}
          </p>
          {step?.kind === 'advance' && step.to === 'second-only' && button(t('Read all five blocks from the Host'), 'retrieve')}
          {step?.kind === 'advance' &&
            step.to !== 'closing' &&
            button(step.to === 'two' ? t('Continue to the second test') : t('Retire the first test'), step.to)}
          {step?.kind === 'ask' && record.approval && (
            <div>
              <strong>{t('Review the next test operation')}</strong>
              <code>{step.item.cid}</code>
              {button(
                step.intent.op === 'store'
                  ? t('Write {size} bytes', { size: step.item.data.length })
                  : step.intent.op === 'enable'
                    ? t('Prepay and renew {size} bytes', { size: step.item.data.length })
                    : t('Stop this renewal'),
                record.approval
              )}
            </div>
          )}
          {record.book.stage !== 'closing' &&
            !record.book.pending &&
            (record.book.receipts.length > 0 || (step?.kind === 'advance' && step.to === 'closing')) &&
            button(t('Finish and review cancellations'), 'closing')}
          <details>
            <summary>{t('Private inspection record')}</summary>
            <p>{t('Stored on this device. Share only with the operator you chose.')}</p>
            <pre>
              {JSON.stringify(
                { network: record.read.genesis, account: s.publicKey, blocks: blocks.map(b => b.cid), book: record.book, snapshot: record.read },
                (_, v) => (typeof v === 'bigint' ? v.toString() : v),
                2
              )}
            </pre>
          </details>
        </>
      )}
    </details>
  );
}
