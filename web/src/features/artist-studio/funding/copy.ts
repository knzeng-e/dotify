import { createCopy } from '../../../i18n/language';

export const useFundingCopy = createCopy({
  'Whose storage allowance?': 'Quel quota de stockage utiliser ?',
  'Dotify · real upload': 'Dotify · envoi réel',
  'Demo allowance · real upload': 'Quota de la démo · envoi réel',
  'Dotify uses its own storage allowance. You decide when to publish.': 'Dotify utilise son propre quota. Tu choisis quand publier.',
  'Choosing a cover may make it public right away. You decide when to publish the track.':
    'Ta pochette peut devenir publique dès sa sélection. Tu choisis quand publier le titre.',
  'My artist account · local simulation': 'Mon compte artiste · simulation locale',
  'Try a fictional recording. Your draft stays separate.': 'Essaie avec un titre fictif. Ton brouillon reste à part.',
  'An upload is in progress. Return to Dotify to follow it.': 'Un envoi est en cours. Reviens sur Dotify pour le suivre.',
  'Change storage choice': 'Changer de quota',
  'Back to choices': 'Revenir au choix du quota',
  'Local simulation · fictional artist and track': 'Simulation locale · artiste et titre fictifs',
  'Dotify would coordinate storage. The network would debit {artist}’s own allowance for each renewal.':
    'Dotify coordonnerait le stockage. Le réseau débiterait le quota de l’artiste {artist} à chaque renouvellement.',
  'No signature, payment, upload or publication. This simulation uses no real allowance.':
    'Aucune signature, aucun paiement, aucun envoi ni publication. Cette simulation ne consomme aucun quota réel.',
  'Review after': 'Faire le point dans',
  '{months} months': '{months} mois',
  'Example start · {date}': 'Début fictif · {date}',
  'Resuming on {date}': 'Reprise le {date}',
  'Review on {date}': 'Bilan le {date}',
  'The allowance may expire before the review. The review doesn’t stop renewals.':
    'Le quota peut expirer avant le bilan. Le bilan n’arrête pas les renouvellements.',
  'In this accelerated example, each part renews about every {hours} h {minutes} min.':
    'Dans cet exemple accéléré, chaque fragment se renouvelle environ toutes les {hours} h {minutes}.',
  'Each cycle lasts {blocks} blocks at a nominal {seconds} seconds per block.':
    'Chaque cycle dure {blocks} blocs, à raison de {seconds} secondes par bloc en théorie.',
  '{count} operations to start': '{count} opérations au départ',
  '{count} operations remaining': '{count} opérations restantes',
  'Starting allowance · {count} operations, including {reserve} in reserve.': 'Quota de départ · {count} opérations, dont {reserve} en réserve.',
  'To resume · {count} operations, including {reserve} in reserve.': 'Quota de reprise · {count} opérations, dont {reserve} en réserve.',
  'Renewal operations': 'Opérations de renouvellement',
  'Estimated total by review, including reserve': 'Cumul estimé d’ici au bilan, réserve comprise',
  'Renewal allowance shortfall': 'Quota de renouvellement manquant',
  'Store audio, cover and track details': 'Son, pochette et fiche du titre',
  'Prepay the first renewal': 'Prépaiement du premier renouvellement',
  'Untouched reserve': 'Réserve à préserver',
  'Renewal bytes including prepayments and reserve': 'Renouvellements en octets, prépaiements et réserve compris',
  '{size} bytes': '{size} octets',
  '{count} operations · {size} bytes': '{count} opérations · {size} octets',
  '{stores} for storage, {renewals} for the first renewal.': '{stores} pour le stockage, {renewals} pour le premier renouvellement.',
  'Storage details': 'Détail du quota',
  'Wallet prompts may vary. This choice gives Dotify no permission to sign.':
    'Le nombre de demandes du portefeuille peut varier. Ce choix n’autorise pas Dotify à signer.',
  'Test scenario': 'Scénario du test',
  'No interruption': 'Sans incident',
  'Lose the second reply': '2ᵉ réponse perdue',
  'Insufficient allowance': 'Quota insuffisant',
  'Enough to start. Renewals by the review need another {count} operations and about {size} GB.':
    'Le quota suffit pour démarrer. D’ici au bilan, il manque {count} opérations et environ {size} Go pour les renouvellements.',
  'Simulate a top-up': 'Simuler un complément',
  'Top-up simulated for {months} months. You can still decline.': 'Complément simulé pour {months} mois. Tu peux encore refuser.',
  'Simulate storage for this track only': 'Simuler le stockage de ce titre uniquement',
  Decline: 'Refuser',
  'Decline the remaining work': 'Refuser la suite',
  'Both confirmations stay in this tab. If you decline, renewal stays active for the first stored part.':
    'Les deux confirmations restent dans cet onglet. Si tu refuses la suite, le renouvellement du premier fragment reste actif.',
  'Stop for now': 'Arrêter pour le moment',
  'Progress stays in this tab.': 'Tu peux reprendre dans cet onglet.',
  '1 confirmed · 1 to check': '1 confirmée · 1 à vérifier',
  'The first storage operation went through. The reply for its prepayment was lost. Check the original operation before continuing.':
    'Le premier stockage est confirmé. La réponse au prépaiement s’est perdue. Vérifie cette opération avant de continuer.',
  'Check again': 'Vérifier à nouveau',
  'Still no matching receipt. Nothing was resent.': 'Toujours aucun reçu correspondant. Aucune opération n’a été renvoyée.',
  'Simulate a matching receipt after 24 hours': 'Simuler le reçu correspondant après 24 h',
  '{count} of {total} initial operations confirmed': '{count} opérations de départ confirmées sur {total}',
  'After 24 hours, your approval has expired. We verified the prepayment receipt and checked that renewal is still active.':
    'Après 24 h, ton accord a expiré. Le reçu du prépaiement est vérifié et le renouvellement est toujours actif.',
  'First stored part · {cycles} cycles, one prepaid and {debits} already debited. The estimate excludes those debits.':
    'Premier fragment · {cycles} cycles, un prépayé et {debits} déjà débités. L’estimation exclut ces débits.',
  'Already debited after prepayment · excluded above': 'Déjà débités après le prépaiement · hors estimation',
  'Simulate the remaining {count} operations': 'Simuler les {count} opérations restantes',
  'Storage simulation complete. This test didn’t publish the track or give listeners access.':
    'Simulation du stockage terminée. Ce test n’a pas publié le titre ni ouvert l’écoute.',
  'Start a new simulation': 'Relancer la simulation',
  'This tab can’t read the simulation. Check tab storage or open a fresh tab.':
    'Impossible de lire la simulation. Vérifie le stockage de cet onglet ou ouvre un nouvel onglet.',
  'This tab couldn’t save your choice. Progress is unchanged.': 'Impossible d’enregistrer ton choix dans cet onglet. La simulation reste à la même étape.',
  'Try again': 'Réessayer'
});
