import type { TransactionFeedback, TransactionFeedbackFact, UiNotice } from '../shared/types';
import { createCopy, type Language } from './language';

const roomClosureReasons: Readonly<Record<string, string>> = {
  'Room closed': 'La salle a fermé.',
  'Room expired': 'La salle a expiré.',
  'Host connection lost': 'La connexion avec l’hôte a été interrompue.',
  'Host left the room': 'L’hôte a quitté la salle.',
  'Room service unavailable.': 'Le service des salles est indisponible.',
  'Room not found. It may have ended or expired.': 'Salle introuvable. Elle a pu fermer ou expirer.',
  'This host session cannot resume the room.': 'Cette session ne permet pas de reprendre la salle.',
  'The room is closed. You can find another listening moment.': 'La salle est fermée. Tu peux en découvrir une autre.'
};

export const useNoticeCopy = createCopy({
  'Status messages': 'Notifications',
  'Dismiss {title}': 'Fermer la notification « {title} »',
  'You are connected': 'Connexion réussie',
  'Dotify will ask for the signature again when you play protected music or publish.':
    'Dotify te demandera de signer au moment d’écouter un titre protégé ou de publier.',
  'Room ended': 'Salle fermée',
  'Room audio is taking too long': 'Le chargement du son prend du temps',
  'Listening access was confirmed, but the audio did not finish loading. The room was not opened. You can keep listening solo and try again.':
    'Ton accès est confirmé. Le son n’a pas fini de charger et la salle n’a pas pu s’ouvrir. Tu peux continuer en solo et réessayer.',
  'Room access could not be confirmed': 'Accès au titre à confirmer',
  'The room was not opened. Check the listening access required for this track before trying again.':
    'La salle n’a pas pu s’ouvrir. Vérifie tes droits d’écoute sur ce titre avant de réessayer.',
  'Room audio could not be prepared': 'Son de la salle indisponible',
  'The room was not opened because its audio could not be loaded. Try again when the connection is ready.':
    'Le chargement du son a échoué. La salle n’a pas pu s’ouvrir. Réessaie dès que la connexion le permet.'
});

export function localizedNotice(t: ReturnType<typeof useNoticeCopy>, notice: UiNotice) {
  // Preserve operator reports, gift recipients and unknown service errors.
  const title = t.known(notice.title);
  if (title === notice.title) return notice;
  if (notice.title === 'Room ended') {
    const message = Object.prototype.hasOwnProperty.call(roomClosureReasons, notice.message) ? roomClosureReasons[notice.message] : notice.message;
    return { ...notice, title, message };
  }
  return { ...notice, title, message: t.known(notice.message) };
}

const useTransactionCopy = createCopy({
  // Listening payments
  'Checking your listening access': 'Vérification de ton accès',
  'Confirm in Polkadot App': 'Confirmer dans Polkadot App',
  'Confirm in your wallet': 'Confirmer dans ton portefeuille',
  'Confirming your access payment': 'Confirmation de ton paiement',
  'Payment processing': 'Paiement en cours',
  'Payment finalized; checking access': 'Paiement confirmé, vérification de l’accès',
  'Opening your listening access': 'Ouverture de l’accès',
  'Review {amount} for “{title}” in the confirmation request.': 'Dans la demande de confirmation, vérifie le montant de {amount} pour « {title} ».',
  'Dotify checks your listening access separately from payment confirmation.': 'Dotify vérifie ton droit d’écoute séparément de la confirmation du paiement.',
  'Payment could not start': 'Impossible de démarrer le paiement',
  'Payment setup failed': 'Impossible de préparer le paiement',
  'Reconnect your account before paying for listening access.': 'Reconnecte ton compte avant de payer l’accès au titre.',
  'Connect with "Use Polkadot app" to confirm payment in this app.': 'Choisis « Utiliser Polkadot App » pour confirmer le paiement dans cette application.',
  'This version cannot approve payment in Polkadot App. Open Dotify in a browser and connect a compatible wallet.':
    'Cette version ne permet pas de confirmer un paiement dans Polkadot App. Ouvre Dotify dans un navigateur et connecte un portefeuille compatible.',
  'This track is missing its artist runtime address. Refresh the catalog and try again.':
    'L’adresse de l’espace de l’artiste manque pour ce titre. Actualise le catalogue et réessaie.',
  'Unable to prepare this payment.': 'Impossible de préparer ce paiement.',
  'Classic unlock payments require a positive native amount.': 'Le montant de l’accès doit être supérieur à zéro.',
  'Account changed': 'Changement de compte',
  'Your payment reference is saved in this browser. Reconnect the original account and check access before paying again.':
    'Ce navigateur a conservé la référence de ton paiement. Reconnecte le compte d’origine et vérifie ton accès avant de payer à nouveau.',
  'Reconnect the account used for this payment before checking its access.': 'Reconnecte le compte utilisé pour ce paiement pour vérifier ton accès.',
  'Review listening access': 'Vérifier les conditions d’écoute',
  'The current price or access settings could not be confirmed. Reopen this track to check the latest terms. No payment was sent.':
    'Le prix ou les conditions d’accès restent à confirmer. Rouvre la fiche pour vérifier les conditions actuelles. Aucun paiement n’a été envoyé.',
  'Access verified': 'Accès confirmé',
  'Payment confirmed. Full listening for "{title}" is available to this account while the track remains available. Your paid access is kept when access settings change.':
    'Paiement confirmé. Ce compte peut écouter « {title} » en entier tant que le titre reste disponible, même si les conditions d’accès changent.',
  'Listening access available': 'Accès à l’écoute',
  'This account can already listen. No payment was sent.': 'Ce compte a déjà accès au titre. Aucun paiement n’a été envoyé.',
  'Playback unavailable': 'Lecture indisponible',
  'Payment confirmed. Playback couldn’t start. You won’t need to pay again.': 'Paiement confirmé. La lecture n’a pas démarré. Inutile de payer à nouveau.',
  'Playback couldn’t start. No payment was sent.': 'La lecture n’a pas démarré. Aucun paiement n’a été envoyé.',
  'Access payment canceled': 'Paiement annulé',
  'Confirmation request expired': 'Demande de confirmation expirée',
  'Add {symbol} to continue': 'Ajouter des {symbol} pour continuer',
  'Listening access not verified': 'Accès à l’écoute à confirmer',
  'Payment status needs checking': 'Paiement à vérifier',
  'Access payment could not start': 'Impossible de démarrer le paiement',
  'Confirmation was interrupted. Your payment may still complete. Check access here and your account activity in Polkadot App or your wallet before paying again.':
    'La confirmation a été interrompue. Le paiement peut encore aboutir. Vérifie ton accès ici et consulte l’activité de ton compte dans Polkadot App ou dans ton portefeuille avant de payer à nouveau.',
  'Listening is not available yet.': 'L’écoute reste indisponible pour le moment.',
  'Try payment again': 'Réessayer le paiement',
  'Check access again': 'Vérifier à nouveau l’accès',
  'Your access payment is recorded. Listening is currently unavailable for this track. No new payment was sent.':
    'Ton paiement est enregistré. Ce titre est indisponible pour le moment. Aucun nouveau paiement n’a été envoyé.',
  'Your available balance is {balance}. This payment needs at least {total}, plus the network fee. Add funds to the paying account. No payment was sent.':
    'Ton solde disponible est de {balance}. Il faut au moins {total} plus les frais de réseau. Alimente le compte utilisé. Aucun paiement n’a été envoyé.',
  'Your available balance is {balance}. This payment needs at least {total} including the estimated network fee. Add funds to the paying account. No payment was sent.':
    'Ton solde disponible est de {balance}. Il faut au moins {total}, frais de réseau estimés compris. Alimente le compte utilisé. Aucun paiement n’a été envoyé.',
  'No paid access is visible yet. No payment was sent by this check.': 'Aucun achat n’est encore visible. Cette vérification n’a envoyé aucun paiement.',
  'Listening is not verified yet. Check again without sending another payment.': 'Ton accès reste à confirmer. Vérifie à nouveau sans refaire le paiement.',
  'No payment was sent. You can try again when you are ready.': 'Aucun paiement n’a été envoyé. Réessaie quand tu le souhaites.',
  'No payment was sent. Open Polkadot App, then try again when you are ready.':
    'Aucun paiement n’a été envoyé. Ouvre Polkadot App puis réessaie quand tu le souhaites.',
  'This payment account could not cover the access price and network fee. Add {symbol} to the paying account, then try again. No payment was sent.':
    'Le solde ne couvre pas le prix de l’accès et les frais de réseau. Ajoute des {symbol} au compte utilisé et réessaie. Aucun paiement n’a été envoyé.',
  'The saved payment reference could not be read. Check your account activity before paying again. No new payment was sent.':
    'Impossible de lire la référence du paiement enregistré. Vérifie l’activité de ton compte avant de payer à nouveau. Aucun nouveau paiement n’a été envoyé.',
  'Payment confirmation was interrupted. Check access and account activity before paying again.':
    'La confirmation a été interrompue. Vérifie ton accès et l’activité de ton compte avant de payer à nouveau.',
  'Payment could not be prepared. Check your account connection and try again. No payment was sent.':
    'Impossible de préparer le paiement. Vérifie la connexion de ton compte et réessaie. Aucun paiement n’a été envoyé.',
  'Payment tracking is unavailable. Check your account activity before paying again.':
    'Suivi du paiement indisponible. Vérifie l’activité de ton compte avant de payer à nouveau.',

  // Payment details
  'Paying as': 'Compte utilisé',
  'Fund this account': 'Compte à alimenter',
  'Copy account to fund': 'Copier le compte à alimenter',
  'Runtime identity': 'Adresse sur le réseau',
  'Copy runtime identity': 'Copier l’adresse sur le réseau',
  'Paying wallet': 'Portefeuille utilisé',
  'Copy paying wallet': 'Copier l’adresse du portefeuille',
  Track: 'Titre',
  Artist: 'Artiste',
  Amount: 'Montant',
  'Known total': 'Total connu',
  'Network fee': 'Frais de réseau',
  'Available balance': 'Solde disponible',
  'Not available yet. Review the fee before signing.': 'Montant à confirmer. Vérifie les frais avant de signer.',
  '{amount} + network fee': '{amount} + frais de réseau',
  '{amount} (estimated)': '{amount} (estimation)',
  Unavailable: 'Indisponible',
  Access: 'Accès',
  Recipients: 'Bénéficiaires',
  Settlement: 'Versement',
  'Confirmation fee': 'Frais de confirmation',
  'Shown before you approve.': 'Affichés avant ta confirmation.',
  'Listening access is verified for this account while the track remains active, including after access-setting changes.':
    'Ce compte peut écouter le titre tant qu’il reste disponible, même si les conditions d’accès changent.',
  'Protected audio stays closed until the access check passes.': 'Le son protégé reste indisponible tant que l’accès n’est pas confirmé.',
  'Full listening opens only after the access check passes.': 'Tu pourras écouter le titre en entier après vérification de ton accès.',
  'Payment was accepted; each share is settled now or available for its recipient to claim.':
    'Paiement accepté. Chaque part a été versée ou peut être réclamée par son bénéficiaire.',
  'Payment may be recorded, but Dotify has not confirmed playable access.': 'Le paiement est peut-être enregistré. Dotify n’a pas encore confirmé ton accès.',
  'No access payment was completed from this attempt.': 'Aucun paiement n’a été finalisé lors de cette tentative.',
  'No completed access payment is recorded by Dotify from this attempt.': 'Dotify n’a enregistré aucun paiement finalisé pour cette tentative.',
  'Pending until the transaction is included and verified.': 'En attente de l’enregistrement et de la vérification de la transaction.',
  'Account check': 'Vérification du compte',
  'Payment history': 'Historique des paiements',
  'Payment error': 'Erreur de paiement',
  Runtime: 'Espace de l’artiste'
});

type TransactionCopy = ReturnType<typeof useTransactionCopy>;

// Never feed a track, beneficiary, wallet name, amount, proof, or raw
// provider error to a dictionary. The original feedback remains untouched
// so switching language cannot change settlement or a retry callback.
function paymentFact(t: TransactionCopy, fact: TransactionFeedbackFact) {
  const { label } = fact;
  let { value } = fact;
  if (!fact.code && !fact.href) {
    if (['Access', 'Settlement', 'Confirmation fee', 'Available balance'].includes(label)) value = t.known(value);
    if (['Amount', 'Known total', 'Network fee', 'Available balance', 'Confirmation fee'].includes(label)) value = t.decimal(value);
    if (label === 'Known total' || label === 'Network fee') {
      if (value.endsWith(' (estimated)')) value = t('{amount} (estimated)', { amount: value.slice(0, -' (estimated)'.length) });
      else if (value.endsWith(' + network fee')) value = t('{amount} + network fee', { amount: value.slice(0, -' + network fee'.length) });
      else if (value === 'Not available yet. Review the fee before signing.') value = t(value);
    }
  }
  return {
    ...fact,
    label: t.known(label),
    value,
    ...(fact.copyLabel ? { copyLabel: t.known(fact.copyLabel) } : {})
  };
}

function paymentMessage(t: TransactionCopy, feedback: TransactionFeedback) {
  const { message, facts } = feedback;
  if (feedback.title === 'Payment setup failed') {
    // This branch may also carry an external wallet or provider error.
    return message === 'This track is missing its artist runtime address. Refresh the catalog and try again.' ||
      message === 'Classic unlock payments require a positive native amount.' ||
      message === 'Unable to prepare this payment.'
      ? t(message)
      : message;
  }
  const title = facts?.find(fact => fact.label === 'Track')?.value;
  const amount = facts?.find(fact => fact.label === 'Amount')?.value;
  const en = useTransactionCopy.forLanguage('en');
  const review = 'Review {amount} for “{title}” in the confirmation request.';
  const accepted =
    'Payment confirmed. Full listening for "{title}" is available to this account while the track remains available. Your paid access is kept when access settings change.';
  if (title && amount && en(review, { title, amount }) === message) return t(review, { title, amount: t.decimal(amount) });
  if (title && en(accepted, { title }) === message) return t(accepted, { title });
  const required =
    /^Your available balance is ([\d.]+ \S+)\. This payment needs at least ([\d.]+ \S+)(, plus the network fee| including the estimated network fee)\. Add funds to the paying account\. No payment was sent\.$/.exec(
      message
    );
  if (required)
    return t(
      required[3].startsWith(',')
        ? 'Your available balance is {balance}. This payment needs at least {total}, plus the network fee. Add funds to the paying account. No payment was sent.'
        : 'Your available balance is {balance}. This payment needs at least {total} including the estimated network fee. Add funds to the paying account. No payment was sent.',
      { balance: t.decimal(required[1]), total: t.decimal(required[2]) }
    );
  const missing =
    /^This payment account could not cover the access price and network fee\. Add (\S+) to the paying account, then try again\. No payment was sent\.$/.exec(
      message
    );
  if (missing)
    return t(
      'This payment account could not cover the access price and network fee. Add {symbol} to the paying account, then try again. No payment was sent.',
      { symbol: missing[1] }
    );
  return t.known(message);
}

export function localizedPaymentFeedback(feedback: TransactionFeedback, language: Language): TransactionFeedback {
  if (language === 'en' || (feedback.operationKind && feedback.operationKind !== 'payment')) return feedback;
  const t = useTransactionCopy.forLanguage(language);
  const funding = /^Add (\S+) to continue$/.exec(feedback.title);
  if (!funding && t.known(feedback.title) === feedback.title) return feedback;
  return {
    ...feedback,
    title: funding ? t('Add {symbol} to continue', { symbol: funding[1] }) : t.known(feedback.title),
    message: paymentMessage(t, feedback),
    ...(feedback.facts ? { facts: feedback.facts.map(fact => paymentFact(t, fact)) } : {}),
    ...(feedback.technicalFacts ? { technicalFacts: feedback.technicalFacts.map(fact => paymentFact(t, fact)) } : {}),
    ...(feedback.recoveryAction ? { recoveryAction: { ...feedback.recoveryAction, label: t.known(feedback.recoveryAction.label) } } : {})
  };
}
