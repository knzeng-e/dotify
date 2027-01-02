import { useEffect, useRef, useState } from 'react';
import { createCopy } from '../../../i18n/language';
import { trialGraph, requireTrial } from './fixture';
import { keyFor, readTrial, receiptChoice, runTrial, scopeForTrial, type ReceiptChoice, type Scope } from './session';
import { trialHost, retrieveGraph } from './host';
import { inspectionRecord } from './inspection';

const useCopy = createCopy({
  'Artist storage test · DevNet': 'Essai de stockage artiste · DevNet',
  'Five public test blocks, {size} bytes. No song is uploaded.': 'Cinq blocs publics de test, {size} octets. Aucun morceau envoyé.',
  'Use a dedicated account. Test operations use its allowance. Renewals continue while you’re away. You can stop them after the first cycle.':
    'Utilise un compte dédié. Les opérations de test consomment son quota. Les renouvellements continuent en ton absence. Tu peux les arrêter après le premier cycle.',
  'Other renewals are still active. Inspect again to review them.': 'D’autres renouvellements sont encore actifs. Relance la vérification pour les examiner.',
  'Inspect without signing': 'Vérifier sans signer',
  'Check receipt without signing': 'Vérifier le reçu sans signer',
  'No confirmation yet. Check with the same account on this device.': 'En attente de confirmation. Vérifie avec le même compte sur cet appareil.',
  'Receipt verified for one test operation. Listening access is unchanged.': 'Reçu vérifié pour une opération de test. Les droits d’écoute restent inchangés.',
  'Receipt unverified. Nothing was resent. Check this account with the test team.':
    'Reçu non vérifié. Rien n’a été renvoyé. Vérifie ce compte avec l’équipe du test.',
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
  'Prepay and renew {size} bytes': 'Prépayer et renouveler {size} octets',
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
  const messages = {
    expired: t('Inspect again to refresh the next operation.'),
    failed: t('This check did not finish. Inspect the same account on this device before trying again.'),
    retrieved: t('Five blocks retrieved and verified.'),
    review: t('A previous signature needs review. No automatic retry.'),
    pending: t('No confirmation yet. Check with the same account on this device.'),
    verified: t('Receipt verified for one test operation. Listening access is unchanged.'),
    waiting: t('Receipt unverified. Nothing was resent. Check this account with the test team.')
  };
  const [message, setMessage] = useState<keyof typeof messages | null>(null);
  const [receipt, setReceipt] = useState<ReceiptChoice | null>(null);
  const [busy, setBusy] = useState(false);
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);
  useEffect(() => {
    if (!record?.approval) return;
    const until = setTimeout(
      () => {
        setRecord(null);
        setMessage('expired');
      },
      Math.max(0, record.approval.expires - Date.now())
    );
    return () => clearTimeout(until);
  }, [record]);
  async function act(choice: Choice) {
    if (active.current) return;
    const checkingReceipt = typeof choice === 'object' && 'receipt' in choice;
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
      setMessage(checkingReceipt ? 'waiting' : 'failed');
    };
    timeout.addEventListener('abort', expired, { once: true });
    setMessage(null);
    setReceipt(null);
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
            setMessage('retrieved');
          } else if (checkingReceipt) setMessage('verified');
          else if (next.book?.submission) {
            setReceipt(receiptChoice(next.book));
            setMessage('pending');
          }
          setRecord(next);
        } finally {
          port.destroy();
        }
      });
    } catch {
      if (!controller.signal.aborted && active.current === controller) {
        if (checkingReceipt) setMessage('waiting');
        else {
          try {
            const book = readTrial(s, localStorage);
            setReceipt(receiptChoice(book));
            setMessage(book.submission ? 'pending' : book.pending ? 'review' : 'failed');
          } catch {
            setMessage('review');
          }
        }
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
    uncertain: messages.review,
    review: t('These blocks need operator review.'),
    declined: t('Your wallet declined. No request was sent.'),
    'not-sent': t('Nothing was sent. Check your account and allowance again.')
  };
  const blocks = trialGraph(s.id);
  const notice = step && step.kind !== 'ask' && step.kind !== 'advance' ? notices[step.kind] : '';
  return (
    <details
      className='trial-panel'
      onToggle={event => {
        if (!event.currentTarget.open) {
          active.current?.abort();
          active.current = null;
          setBusy(false);
          setRecord(null);
          setMessage(null);
          setReceipt(null);
        }
      }}
    >
      <summary>{t('Artist storage test · DevNet')}</summary>
      <p>{t('Five public test blocks, {size} bytes. No song is uploaded.', { size: blocks.reduce((a, b) => a + b.data.length, 0) })}</p>
      <p>{t('Use a dedicated account. Test operations use its allowance. Renewals continue while you’re away. You can stop them after the first cycle.')}</p>
      <p>{t('Keep this device and its local records until you have stopped every renewal.')}</p>
      {receipt ? button(t('Check receipt without signing'), receipt) : button(t('Inspect without signing'), 'read')}
      <p role='status'>{busy ? t('Checking this device…') : message ? messages[message] : notice}</p>
      {message === 'verified' && notice && <p>{notice}</p>}
      {message === 'verified' && step?.kind === 'ask' && step.intent.op === 'disable' && (
        <p>{t('Other renewals are still active. Inspect again to review them.')}</p>
      )}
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
          {message !== 'verified' && step?.kind === 'advance' && step.to === 'second-only' && button(t('Read all five blocks from the Host'), 'retrieve')}
          {message !== 'verified' &&
            step?.kind === 'advance' &&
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
          {message !== 'verified' &&
            record.book.stage !== 'closing' &&
            !record.book.pending &&
            (record.book.receipts.length > 0 || (step?.kind === 'advance' && step.to === 'closing')) &&
            button(t('Finish and review cancellations'), 'closing')}
          <details>
            <summary>{t('Private inspection record')}</summary>
            <p>{t('Stored on this device. Share only with the operator you chose.')}</p>
            <pre>
              {inspectionRecord(
                s.publicKey,
                blocks.map(b => b.cid),
                record.book,
                record.read
              )}
            </pre>
          </details>
        </>
      )}
    </details>
  );
}
