import type { AccessGate } from '../shared/types';
import type { ListeningTerms } from '../features/catalog/listeningTerms';
import { createCopy } from './language';

export const useCatalogCopy = createCopy({
  // Listening terms
  'Your track': 'Ton titre',
  Music: 'Musique',
  Unavailable: 'Indisponible',
  'Inactive track': 'Titre désactivé',
  'Check terms': 'Vérifier les conditions',
  'Listening terms not confirmed': 'Conditions d’écoute à confirmer',
  'Payment recorded': 'Paiement enregistré',
  'Payment recorded · Access not verified': 'Paiement enregistré · Accès à confirmer',
  'Solo listening': 'Écoute solo',
  'Free for everyone': 'Gratuit pour tout le monde',
  'Polkadot verification': 'Vérification Polkadot',
  'Artist subscription': 'Abonnement à l’artiste',
  Free: 'Gratuit',
  Included: 'Inclus',
  Purchased: 'Acheté',
  Received: 'Reçu',
  'Single purchase': 'Achat unique',
  Unlocked: 'Accès ouvert',
  'Access unavailable': 'Accès indisponible',
  'Access already available': 'Accès ouvert',
  'Access required': 'Accès requis',
  'Access already available: {terms}': 'Accès ouvert · {terms}',
  'Access required: {terms}': 'Accès requis · {terms}',
  'Access unavailable: {terms}': 'Accès indisponible · {terms}',
  'Solo listening, {terms}': 'Écoute solo, {terms}',
  'Checking access…': 'Vérification de l’accès…',
  'Access still unverified. No new payment sent.': 'Accès toujours à confirmer. Aucun nouveau paiement envoyé.',
  'Access needed to play': 'Accès requis pour écouter',
  'Check access again': 'Vérifier à nouveau l’accès',
  'Access verified': 'Accès confirmé',
  'Access not verified': 'Accès à confirmer',
  'Track unavailable': 'Titre indisponible',
  'Checking listening access': 'Vérification de l’accès',
  'Verification needed': 'Vérification requise',
  'Unlock listening': 'Débloquer l’écoute',
  'Check listening terms': 'Vérifier les conditions d’écoute',
  'The price and currency for this track are not confirmed.': 'Le prix et la devise de ce titre restent à confirmer.',
  'You can check again without sending a payment.': 'Tu peux vérifier à nouveau sans payer.',
  'No payment will be sent. If the artist brings it back, Dotify can check your access again.':
    'Aucun paiement ne sera envoyé. Si l’artiste remet ce titre en ligne, Dotify pourra vérifier ton accès à nouveau.',
  'Try opening the track again. No payment is needed for this check.': 'Essaie de rouvrir le titre. Cette vérification est gratuite.',
  'This track is included in the artist’s monthly selection. Previous buyers keep access while the track is available.':
    'Ce titre fait partie de la sélection mensuelle de l’artiste. Si tu l’as acheté, tu y as accès tant qu’il reste disponible.',
  'New subscriptions are in rehearsal only. No payment will be sent.': 'Les nouveaux abonnements sont en phase de test. Aucun paiement ne sera envoyé.',
  'Nothing is sent until you confirm.': 'Rien ne sera envoyé sans ta confirmation.',
  'No payment is required for this check.': 'Cette vérification est gratuite.',
  'Previous buyers can use the account they paid with. No new payment is required.':
    'Si tu as déjà acheté ce titre, utilise le compte qui a servi au paiement. Tu n’as pas à payer de nouveau.',
  'Check your listening access': 'Vérifier ton accès',
  'Open {artist} in You → My artists to review this title.': 'Dans Moi → Mes artistes, ouvre la page de {artist} pour retrouver ce titre.',
  'Simulation only. Your guests can listen live once you have access.':
    'Simulation uniquement. Tes invités pourront écouter en direct dès que tu auras accès au titre.',
  'Simulation only. Your room stays open. Choose another available track to keep listening together.':
    'Simulation uniquement. Ta salle reste ouverte. Choisis un autre titre disponible pour continuer à écouter ensemble.',
  '"{title}" is currently unavailable. A previous access payment does not guarantee that a track remains online forever.':
    '« {title} » est indisponible pour le moment. Un achat ne garantit pas que le titre restera en ligne indéfiniment.',
  'The current listening conditions for “{title}” could not be confirmed.': 'Impossible de confirmer les conditions d’écoute de « {title} ».',
  '"{title}" requires Polkadot verification. Connect to check your access, including any previous purchase.':
    '« {title} » demande une vérification Polkadot. Connecte-toi pour retrouver ton accès et tes éventuels achats.',
  '"{title}" requires Polkadot verification. You can’t get verified in Dotify yet.':
    '« {title} » demande une vérification Polkadot. Elle n’est pas encore proposée dans Dotify.',
  'Unlocking "{title}" costs {amount}. See who receives it, then connect the account you want to pay with.':
    'L’accès à « {title} » coûte {amount}. Consulte la répartition, puis connecte le compte de ton choix.',
  'Unlocking "{title}" costs {amount}. Full playback opens after payment and access verification.':
    'L’accès à « {title} » coûte {amount}. Tu pourras écouter le titre en entier après confirmation du paiement et vérification de l’accès.',
  'Access payment for {title}': 'Paiement pour écouter {title}',
  'Access price {amount}': 'Prix de l’accès, {amount}',
  'Unlock this track': 'Débloquer ce titre',
  'Where your payment goes': 'Répartition du paiement',
  'Network fee': 'Frais de réseau',
  'Additional, shown before you approve': 'En supplément, affichés avant ta confirmation',
  'How access works': 'Fonctionnement de l’accès',
  'You receive': 'Tu reçois',
  'A listening access record for this account': 'Un droit d’écoute associé à ce compte',
  'Playback condition': 'Condition d’écoute',
  'Full listening opens after payment is confirmed and the access check passes':
    'Le titre est disponible en entier après confirmation du paiement et vérification de l’accès.',
  'Access after changes': 'En cas de changement',
  'Your paid access stays valid through access-setting changes while this track is active':
    'Ton achat reste valable tant que le titre est en ligne, même si ses conditions d’accès changent.',
  Availability: 'Disponibilité',
  'The access record has no fixed expiry, but the artist may later withdraw the track':
    'Ton accès n’a pas de date d’expiration. L’artiste peut toutefois retirer le titre.',
  'Your payment follows this split when confirmation completes.': 'Dès la confirmation, ton paiement suit cette répartition.',
  '{recipient} account': 'Compte de {recipient}',
  'Pay {amount} to unlock {title}': 'Payer {amount} pour débloquer {title}',
  'Pay {amount} to unlock': 'Payer {amount} pour écouter',
  'Checking the artist’s terms…': 'Vérification des conditions de l’artiste…',
  'Check current terms': 'Vérifier les conditions actuelles',
  'Choose account': 'Choisir un compte',
  'Not now': 'Plus tard',
  Verified: 'Identité vérifiée',
  'Included this month': 'Inclus ce mois-ci',
  'Month or single': 'Au mois ou à l’unité',
  'Free with verification': 'Gratuit après vérification',
  'Listening rehearsal · simulated CASH and synthetic audio': 'Démo d’écoute · CASH simulé et audio de test',

  // Music and favorites
  'Music library': 'Bibliothèque',
  'New from artists': 'Nouveautés',
  'Start with the music': 'Place à la musique',
  'Find a track or artist': 'Rechercher un titre ou un artiste',
  'Clear music search': 'Effacer la recherche',
  'Show as a row': 'Afficher en ligne',
  'Show all tracks': 'Afficher tous les titres',
  'Back to row': 'Réduire',
  'See all': 'Tout voir',
  Row: 'Ligne',
  Grid: 'Grille',
  'Browse tracks': 'Parcourir les titres',
  'Previous tracks': 'Titres précédents',
  'Next tracks': 'Titres suivants',
  Collection: 'Collection',
  'All tracks': 'Tous les titres',
  'My favorites': 'Favoris',
  'Only available until you reload': 'Jusqu’au prochain chargement',
  'Saved on this device': 'Sur cet appareil',
  '{count} matching track': '{count} titre trouvé',
  '{count} matching tracks': '{count} titres trouvés',
  'Music catalog': 'Catalogue musical',
  'Open {title} by {artist}, {access}': 'Ouvrir {title} de {artist}, {access}',
  'Options for {title}': 'Options de {title}',
  'About {title}': 'À propos de {title}',
  'Track info': 'Fiche du titre',
  'No tracks match “{query}”. Try another title or artist.': 'Aucun titre pour « {query} ». Essaie un autre titre ou un autre artiste.',
  'Finding the music…': 'Chargement de la musique…',
  'Your saved tracks are currently unavailable in this catalog.': 'Tes favoris sont momentanément indisponibles dans ce catalogue.',
  'Choose Save while listening or in a track’s options to keep it here.':
    'Pour retrouver un titre ici, ajoute-le à tes favoris depuis le lecteur ou ses options.',
  'Catalog temporarily unavailable. Check your connection or try again shortly.':
    'Catalogue indisponible pour le moment. Vérifie ta connexion ou réessaie dans un instant.',
  'Music registry temporarily unreachable': 'Registre musical momentanément inaccessible',
  'Catalog index temporarily unavailable': 'Index du catalogue momentanément indisponible',
  'Showing saved catalog data while new releases are checked': 'Catalogue enregistré affiché pendant la recherche de nouveautés',
  'No tracks registered on this directory yet': 'Aucun titre n’a encore été publié ici.',
  'Registry directory not configured': 'Le catalogue n’est pas encore configuré.',
  'Registry directory unavailable': 'Le catalogue est momentanément indisponible.',
  'No e2e tracks registered yet': 'Aucun titre de test pour le moment.',
  'Temporary favorites': 'Favoris temporaires',
  'This browser could not save your changes. They last until you reload this page.':
    'Ce navigateur n’a pas pu enregistrer tes changements. Ils seront perdus au prochain chargement.',
  'Save {title} on this device': 'Ajouter {title} aux favoris sur cet appareil',
  'Remove from this session': 'Retirer de cette session',
  'Remove from favorites': 'Retirer des favoris',
  'Save on this device': 'Ajouter aux favoris sur cet appareil',
  'In session': 'Temporaire',
  Saved: 'Favori',
  Save: 'Favoris',
  'Recently played': 'Écoutes récentes',
  'Clear recent listening': 'Effacer l’historique d’écoute',
  'Recent listening': 'Écoutes récentes',
  'Replay {title} by {artist}': 'Réécouter {title} de {artist}',
  'View listening options for {title} by {artist}': 'Voir les options d’écoute de {title} de {artist}',
  'Play {title} by {artist}': 'Écouter {title} de {artist}',
  'resume paused listening': 'reprendre l’écoute',
  'Collapse queue': 'Réduire la file d’attente',
  Queue: 'File d’attente',
  'Close queue': 'Fermer la file d’attente',
  'More music': 'Autres titres',
  'Open {title}, {access}': 'Ouvrir {title}, {access}',
  'Next shuffled track': 'Prochain titre aléatoire',
  'Up next': 'À suivre',
  'No other tracks available.': 'Aucun autre titre disponible.',
  'Close options': 'Fermer les options',
  'View solo options': 'Voir les options d’écoute solo',
  'Terms are still unavailable. No payment was sent.': 'Conditions toujours indisponibles. Aucun paiement envoyé.',
  'You need your own access to play this in your room.': 'Pour diffuser ce titre dans ta salle, tu dois avoir accès au titre.',
  'Opening this track stops the music playing now. No payment is sent.': 'Ouvrir ce titre arrêtera le morceau en cours. Aucun paiement ne sera envoyé.',
  'Play in your room': 'Diffuser dans ta salle',
  'Listen solo': 'Écouter en solo',
  'Retry in player': 'Réessayer dans le lecteur',
  'Open in player': 'Ouvrir dans le lecteur',
  'My room': 'Ma salle',
  'Open a room': 'Ouvrir une salle',
  'Favorites only last until you reload this page.': 'Ces favoris seront perdus au prochain chargement de la page.',
  'Rooms playing this title': 'Salles qui diffusent ce titre',
  Switch: 'Changer de salle',
  Join: 'Rejoindre',

  // Artist profiles and releases
  Tracks: 'Titres',
  'Track info, {title}': 'Fiche du titre · {title}',
  About: 'À propos',
  'No tracks yet.': 'Aucun titre pour le moment.',
  'Back to discovery': 'Retour à la découverte',
  'Back to collection': 'Retour à la collection',
  'Back to listening': 'Retour à l’écoute',
  'In {host}’s room': 'Dans la salle de {host}',
  'Play latest track': 'Écouter le dernier titre',
  'Play track': 'Écouter le titre',
  'View listening options': 'Voir les options d’écoute',
  'Several artists use this name. Open the artist from one of their tracks.': 'Plusieurs artistes portent ce nom. Ouvre le profil depuis l’un de ses titres.',
  'Rooms playing this music': 'En écoute dans ces salles',
  '{host} hosts': 'Avec {host}',
  'Live listening room': 'Salle d’écoute en direct',
  'Single purchase · see the artist’s offer': 'Achat unique · voir l’offre de l’artiste',
  'Listening price unavailable': 'Tarif d’écoute indisponible',
  'Listening terms unavailable': 'Conditions d’écoute indisponibles',
  'Free with Polkadot Full': 'Gratuit avec le statut Polkadot Full',
  'Free with Polkadot Lite or Full': 'Gratuit avec le statut Polkadot Lite ou Full',
  'Album / project': 'Album ou projet',
  Genres: 'Genres',
  Languages: 'Langues',
  Label: 'Label',
  'Recorded / produced in': 'Lieu d’enregistrement ou de production',
  Duration: 'Durée',
  'Collapse track details': 'Réduire la fiche du titre',
  'Discovered together': 'Découvert ensemble',
  'Behind the music': 'Derrière la musique',
  'Close track details': 'Fermer la fiche du titre',
  'Cover of {title}': 'Pochette de {title}',
  'Explore this artist': 'Découvrir l’artiste',
  Explicit: 'Contenu explicite',
  'You’re still in the room.': 'Tu restes dans la salle.',
  'Solo listening terms are unconfirmed.': 'Les conditions d’écoute en solo restent à confirmer.',
  'Explore without interrupting the music.': 'Découvre ce titre sans interrompre l’écoute.',
  'The host shared these details. We couldn’t confirm the artist’s credits.':
    'Ces informations viennent de l’hôte. Les crédits de l’artiste restent à confirmer.',
  'About this track': 'À propos de ce titre',
  'Track details': 'Détails du titre',
  Credits: 'Crédits',
  'Provided by the artist': 'Fournis par l’artiste',
  'Credits and notices': 'Mentions légales',
  'Loading the artist’s track details…': 'Chargement des informations de l’artiste…',
  'Additional track details could not load.': 'Impossible de charger les informations complémentaires.',
  'Listening & support': 'Écoute et soutien',
  'Listening price': 'Tarif d’écoute',
  'Listening access': 'Accès à l’écoute',
  'Public price': 'Tarif public',
  'Your track · No payment required': 'Ton titre · Aucun paiement requis',
  'In a room': 'Dans une salle',
  'The host unlocks the track. Guests listen without an account.': 'L’hôte débloque le titre. Les invités écoutent sans compte.',
  'Listening access does not transfer copyright or permission to redistribute the recording.':
    'L’accès à l’écoute ne transfère aucun droit d’auteur et n’autorise pas la redistribution de l’enregistrement.',
  'Where an access payment goes': 'Répartition du paiement d’accès',
  'Payment recipients are shown in the confirmed quote before payment.': 'Tu peux consulter la liste des bénéficiaires avant de confirmer le paiement.',
  'Tips are voluntary and do not unlock listening.': 'Les pourboires sont facultatifs et ne donnent pas accès à l’écoute.',
  'Track references': 'Références du titre',
  'Technical catalog references. Artist-entered credits are declarations, not independent proof of copyright ownership.':
    'Références techniques du catalogue. Les crédits indiqués par l’artiste ne constituent pas une preuve indépendante de la titularité des droits d’auteur.',
  'Content hash': 'Empreinte du contenu',
  Metadata: 'Métadonnées',
  'Artist account': 'Compte de l’artiste',
  'Registered block': 'Bloc d’enregistrement',
  Recipient: 'Bénéficiaire',
  'Album track': 'Titre d’album',
  'EP track': 'Titre d’EP',
  'Live recording': 'Enregistrement en direct',
  Other: 'Autre',
  Track: 'Titre',
  Performer: 'Interprète',
  'Writer / lyricist': 'Auteur ou parolier',
  Composer: 'Composition',
  Producer: 'Production',
  'Featured artist': 'Artiste invité',
  Engineer: 'Ingénierie du son',
  Contributor: 'Contribution',
  'Primary recipient': 'Bénéficiaire principal',
  'Collaborator {index}': 'Collaborateur {index}',
  'Split {index}': 'Part {index}',
  Artist: 'Artiste',

  // Collection and support
  'Your collection': 'Ta collection',
  'Music summary': 'Résumé de ta collection',
  'paid track': 'titre acheté',
  'paid tracks': 'titres achetés',
  artist: 'artiste',
  artists: 'artistes',
  'Tracks you pay for will appear here.': 'Les titres que tu achètes apparaîtront ici.',
  'Explore music': 'Découvrir la musique',
  'Tracks you paid for': 'Titres achetés',
  'Artists in your collection': 'Artistes de ta collection',
  'Artist addresses': 'Adresses des artistes',
  'Open {artist} on Blockscout · {address}': 'Voir {artist} sur Blockscout · {address}',
  'Payment visibility': 'Visibilité du paiement',
  'Public payment in {symbol}': 'Paiement public en {symbol}',
  'The network records your paying account, amount, and recipients.': 'Le réseau enregistre le compte utilisé, le montant et les bénéficiaires.',
  'The receipt identifies this track.': 'Le reçu indique le titre concerné.',
  'The Room service checks the track. If host sharing is configured or you request a chat post, the service also sees your paying account and amount. A host share adds a Room reference to the receipt.':
    'Le service des salles vérifie le titre. Si l’artiste a prévu une part pour l’hôte ou si tu choisis d’informer le chat, ce service voit aussi le compte utilisé et le montant. Une part versée à l’hôte ajoute une référence de salle au reçu.',
  'Share this tip in Room chat': 'Annoncer ce pourboire dans le chat',
  'If the tip is confirmed during this visit, Dotify can post the track title without your name or amount.':
    'Si ton pourboire est confirmé pendant cette visite, Dotify peut annoncer le titre soutenu sans indiquer ton nom ni le montant.',
  'Chat post requested for this Room visit': 'Annonce dans le chat demandée pour cette visite',
  'Room chat announcement off': 'Annonce dans le chat désactivée',
  'Host tips connected.': 'Pourboires de l’hôte activés.',
  'Connecting your host account…': 'Connexion de ton compte d’hôte…',
  'Retry connection': 'Réessayer la connexion',
  'If the track changes, reopen the tip on the original track to check this payment.':
    'Si le titre change, rouvre le pourboire du titre d’origine pour vérifier ce paiement.',
  'Closing this window keeps your chat request. Changing tracks, leaving or reconnecting cancels it.':
    'Fermer cette fenêtre garde ta demande d’annonce. Changer de titre, quitter la salle ou te reconnecter l’annule.',
  'Unlink previous account': 'Dissocier l’ancien compte',
  'Retry account change': 'Réessayer le changement de compte',
  'Connect for host tips': 'Se connecter pour recevoir des pourboires',
  'Tip this track': 'Laisser un pourboire',
  'Send a gift': 'Faire un don',
  'Tip sent. View receipt': 'Pourboire envoyé. Voir le reçu',
  'Gift sent. View receipt': 'Don envoyé. Voir le reçu',
  'Tip sent': 'Pourboire envoyé',
  'Gift sent': 'Don envoyé',
  'Insufficient funds: {balance} {symbol} available; {amount} {symbol} requested, plus network fees.':
    'Solde insuffisant. Tu disposes de {balance} {symbol} pour un envoi de {amount} {symbol}, hors frais de réseau.',
  '{amount} {symbol} for “{title}”. The finalized receipt is ready.': '{amount} {symbol} pour « {title} ». Le reçu définitif est disponible.',
  '{amount} {symbol} for {artist}. The finalized receipt is ready.': '{amount} {symbol} pour {artist}. Le reçu définitif est disponible.',
  'Tip confirmed. Chat post unconfirmed. Don’t pay again.': 'Pourboire confirmé. Annonce dans le chat non confirmée. Ne paie pas à nouveau.',
  'Checking the Room tip…': 'Vérification du pourboire en salle…',
  'Closing now cancels the review. No payment has been sent.': 'Fermer maintenant annule la vérification. Aucun paiement envoyé.',
  'Product transactions without a saved block reference need their receipt block once. Use the block shown in the network receipt linked above.':
    'Si la référence du bloc n’a pas été enregistrée, saisis une seule fois le numéro indiqué sur le reçu du réseau accessible ci-dessus.',
  'Receipt block number': 'Numéro du bloc du reçu',
  'Check receipt block': 'Vérifier le bloc du reçu',
  Sent: 'Envoyé',
  Tip: 'Pourboire',
  'A personal gift': 'Un geste de soutien',
  'Gift to {artist}': 'Don pour {artist}',
  'Close tip': 'Fermer la fenêtre de pourboire',
  'Close gift': 'Fermer la fenêtre de don',
  'Confirming your contribution': 'Confirmation de ton soutien',
  'Still waiting for your wallet': 'En attente du portefeuille',
  'Approve in your wallet': 'Confirmer dans ton portefeuille',
  'Network confirmation can take a little longer. Keep listening; Dotify will let you know when your contribution is confirmed.':
    'Le réseau prend un peu plus de temps. Continue d’écouter, Dotify te préviendra dès la confirmation de ton soutien.',
  'Dotify is checking confirmation with your wallet and the network. You can keep listening while we wait.':
    'Dotify vérifie la confirmation auprès de ton portefeuille et du réseau. Tu peux continuer d’écouter.',
  'Your wallet has not returned a result yet. Check it for an approval request. Dotify has saved this attempt and will not resend it.':
    'Ton portefeuille n’a pas encore répondu. Vérifie si une confirmation est en attente. Dotify a enregistré cette tentative et ne la renverra pas.',
  'Approve this contribution in your wallet, then return here. Network confirmation can take a few moments.':
    'Confirme ton soutien dans ton portefeuille, puis reviens ici. Le réseau peut prendre quelques instants pour le valider.',
  'You can close this window. Do not send another payment while this one is being checked.':
    'Tu peux fermer cette fenêtre. N’envoie pas d’autre paiement pendant la vérification.',
  'View transaction': 'Voir la transaction',
  'Technical details': 'Détails techniques',
  'Latest check:': 'Dernière vérification',
  'Contribution reference:': 'Référence du soutien',
  'Wallet transaction reference:': 'Référence de transaction du portefeuille',
  'A voluntary tip for this track and its contributors. Listening access stays unchanged.':
    'Un pourboire facultatif pour les personnes qui ont créé ce titre. Ton accès reste inchangé.',
  'A voluntary gift to the artist or their chosen beneficiaries. It does not unlock listening access.':
    'Ton don va à l’artiste ou aux bénéficiaires de son choix. Il ne débloque pas l’écoute.',
  'Suggested amounts': 'Montants suggérés',
  'Gift amount ({symbol})': 'Montant du don ({symbol})',
  'Tip amount ({symbol})': 'Montant du pourboire ({symbol})',
  'Checking distribution…': 'Vérification de la répartition…',
  'Review tip': 'Vérifier le pourboire',
  'Review gift': 'Vérifier le don',
  Total: 'Total',
  'Paying account': 'Compte utilisé',
  'Where your tip goes': 'Répartition du pourboire',
  'Where your gift goes': 'Répartition du don',
  'Available balance:': 'Solde disponible',
  'Artist / chosen beneficiary': 'Artiste ou bénéficiaire choisi',
  Collaborator: 'Collaborateur',
  'Room host': 'Hôte de la salle',
  'Network fees are additional and shown by your wallet.': 'Les frais de réseau s’ajoutent au total. Ton portefeuille les indiquera.',
  'Campaign reference': 'Référence de la campagne',
  'Change amount': 'Modifier le montant',
  'Edit tip and sharing': 'Modifier le pourboire et le partage',
  '{amount} {symbol} for “{title}”. Finalized and recorded.': '{amount} {symbol} pour « {title} ». Envoi confirmé et enregistré.',
  '{amount} {symbol} for {artist}. Finalized and recorded.': '{amount} {symbol} pour {artist}. Envoi confirmé et enregistré.',
  'Paid to recipient': 'Versé au bénéficiaire',
  'Recipient can claim': 'À retirer par le bénéficiaire',
  'Check status again': 'Vérifier à nouveau le statut',

  // Contribution checks
  'Send another tip': 'Envoyer un autre pourboire',
  'Send another gift': 'Faire un autre don',

  // CASH compatibility tests
  'CASH compatibility': 'Compatibilité CASH',
  'Ask this Host to look up an unused payment reference. The check uses no account balance and sends no funds.':
    'Teste la recherche d’une référence de paiement inutilisée dans cette application. Aucun solde n’est consulté et aucun fonds n’est envoyé.',
  'Checking Host…': 'Vérification…',
  'Check payment status support': 'Tester le suivi des paiements',
  'For artist subscriptions, check the merchant payment interface with a high-numbered test purse identifier. Any returned balance or metadata is discarded.':
    'Pour les abonnements aux artistes, teste les paiements marchands avec un identifiant de caisse fictif de valeur élevée. Tout solde ou autre renseignement reçu est aussitôt supprimé.',
  'Check merchant payment support': 'Tester les paiements marchands',
  'The Host recognized a status lookup for an unused reference. Payment amounts, delivery and split recovery still need verification.':
    'L’application reconnaît le suivi d’une référence inutilisée. Les montants, les versements et la récupération des parts restent à vérifier.',
  'The Host declined this status check.': 'L’application a refusé cette vérification.',
  'Payment status lookup is unavailable in this Host.': 'Le suivi des paiements est indisponible dans cette application.',
  'The Host returned a status for an unused reference. This result needs investigation.':
    'L’application a renvoyé un statut pour une référence inutilisée. Ce résultat doit être examiné.',
  'The Host did not reply in time.': 'L’application n’a pas répondu à temps.',
  'The Host response could not establish payment status support.': 'La réponse ne permet pas de confirmer que le suivi des paiements est disponible.',
  'Check stopped.': 'Vérification interrompue.',
  'The Host recognized a merchant purse lookup. Cheques, settlement references and refunds still need verification.':
    'L’application reconnaît la recherche d’une caisse marchande. Les chèques, références de règlement et remboursements restent à vérifier.',
  'The Host declined this merchant compatibility check.': 'L’application a refusé le test de compatibilité des paiements marchands.',
  'Merchant purse lookup is unavailable in this Host.': 'La recherche d’une caisse marchande est indisponible dans cette application.',
  'The Host recognizes the merchant interface, but its payment capability is unavailable.':
    'L’application reconnaît l’interface marchande, mais le paiement reste indisponible.',
  'The Host returned a purse for the test identifier. Its details were discarded. This result needs investigation.':
    'L’application a trouvé une caisse pour l’identifiant de test. Les détails n’ont pas été conservés. Ce résultat doit être examiné.',
  'The Host response could not establish merchant purse lookup support.':
    'La réponse ne permet pas de confirmer que la recherche d’une caisse marchande est disponible.',
  'The previous merchant lookup has not settled yet.': 'La recherche précédente est toujours en cours.',
  'The Host acknowledged the payment request.': 'L’application a reçu la demande de paiement.',
  'Polkadot declined the payment request.': 'Polkadot a refusé la demande de paiement.',
  'The Host denied the payment request.': 'L’application a refusé la demande de paiement.',
  'This Host does not support payment requests.': 'Cette application ne prend pas en charge les demandes de paiement.',
  'The Host reports insufficient CASH for the request.': 'L’application indique que le solde CASH est insuffisant.',
  'The Host rejected the amount in the request.': 'L’application a refusé le montant demandé.',
  'The Host reports that this payment reference already exists.': 'L’application indique que cette référence de paiement existe déjà.',
  'The Host could not confirm what happened to the payment request.': 'L’application n’a pas pu confirmer le résultat de la demande.',
  'The Host is processing the request.': 'L’application traite la demande.',
  'The Host reported full delivery. Confirm the amount with the recipient.':
    'L’application indique un versement intégral. Confirme le montant avec le bénéficiaire.',
  'The Host reported partial delivery. Check the recipient’s receipt.': 'L’application indique un versement partiel. Vérifie le reçu du bénéficiaire.',
  'The Host marked the payment as failed. Check with the recipient before planning another test.':
    'L’application indique un échec du paiement. Vérifie avec le bénéficiaire avant un autre test.',
  'The Host could not find this reference. Check with the recipient if you approved the payment.':
    'L’application n’a pas trouvé cette référence. Si tu as confirmé le paiement, vérifie auprès du bénéficiaire.',
  'The Host denied this status check.': 'L’application a refusé cette vérification.',
  'This Host does not support payment status checks.': 'Cette application ne prend pas en charge le suivi des paiements.',
  'The Host did not reply in time. You can check the same payment again.':
    'L’application n’a pas répondu à temps. Tu peux vérifier à nouveau le même paiement.',
  'The Host returned an inconclusive status. You can check the same payment again.': 'Le statut reste incertain. Tu peux vérifier à nouveau le même paiement.',
  'Direct CASH trial': 'Test de paiement direct en CASH',
  'Send one approved test payment to a named receiving account and check its status on this device.':
    'Envoie un seul paiement de test autorisé au compte désigné et vérifie son statut sur cet appareil.',
  'Open your approved trial file': 'Ouvrir le fichier de test autorisé',
  'Expected amount': 'Montant prévu',
  'Recipient account': 'Compte bénéficiaire',
  'Approve in Polkadot only if the amount and receiving account match.': 'Confirme dans Polkadot uniquement si le montant et le bénéficiaire correspondent.',
  'Review in Polkadot': 'Vérifier dans Polkadot',
  'Check saved payment': 'Vérifier le paiement enregistré',
  'The Host recorded {units} units received.': 'L’application indique que {units} unités ont été reçues.',

  // Notes and checks
  'Confirm tip': 'Confirmer le pourboire',
  'Confirm gift': 'Confirmer le don',
  'Public listening terms': 'Conditions d’écoute publiques'
});

export type CatalogCopy = ReturnType<typeof useCatalogCopy>;

// These phrases come exclusively from listeningTerms and the shared access
// formatter. Preserve amounts, currency symbols and authorization decisions.
export function localizedListeningTerms(t: CatalogCopy, source: ListeningTerms): ListeningTerms {
  if (t.language === 'en') return source;
  const short = t.decimal(t.known(source.short));
  const { description } = source;
  const phrases = ['Access already available: {terms}', 'Access required: {terms}', 'Access unavailable: {terms}', 'Solo listening, {terms}'] as const;
  for (const text of phrases) {
    const prefix = text.slice(0, -'{terms}'.length);
    if (description.startsWith(prefix)) return { ...source, short, description: t(text, { terms: t.decimal(t.known(description.slice(prefix.length))) }) };
  }
  return { ...source, short, description: t.known(description) };
}

// Renderer-only adaptation. A payment action still uses the unchanged
// gate, exact original title and native quote.
export function localizedAccessMessage(t: CatalogCopy, gate: AccessGate, amount?: string) {
  const { track, actionType } = gate;
  const { title, artist } = track;
  if (gate.title === 'Check your listening access') return t('Open {artist} in You → My artists to review this title.', { artist });
  if (track.active === false)
    return t('"{title}" is currently unavailable. A previous access payment does not guarantee that a track remains online forever.', { title });
  if (track.accessMode === 'classic' && amount) {
    return t(
      actionType === 'signin'
        ? 'Unlocking "{title}" costs {amount}. See who receives it, then connect the account you want to pay with.'
        : 'Unlocking "{title}" costs {amount}. Full playback opens after payment and access verification.',
      { title, amount: t.decimal(amount) }
    );
  }
  if (track.accessMode === 'subscription') return t.known(gate.message);
  if (track.accessMode === 'human-free') {
    return t(
      actionType === 'signin'
        ? '"{title}" requires Polkadot verification. Connect to check your access, including any previous purchase.'
        : '"{title}" requires Polkadot verification. You can’t get verified in Dotify yet.',
      { title }
    );
  }
  return t('The current listening conditions for “{title}” could not be confirmed.', { title });
}

// Only the indexer’s fixed labels may be translated. A payee’s chosen name
// must be preserved even when it coincides with a generic role.
export function splitLabel(t: CatalogCopy, label: string, artist?: string) {
  if (artist === label) return label;
  if (label === 'Primary recipient') return t('Primary recipient');
  const numbered = /^(Split|Collaborator) (\d+)$/.exec(label);
  return numbered ? t(numbered[1] === 'Split' ? 'Split {index}' : 'Collaborator {index}', { index: numbered[2] }) : label;
}

// At this boundary, known Dotify diagnostics and untrusted wallet errors
// share a string channel. Restrict translations to the exact messages
// emitted by our own checks. Keep the original errors available to recovery.
const catalogDiagnostics: Readonly<Record<string, string>> = {
  'Enter a positive amount with at most 18 decimals.': 'Saisis un montant positif avec 18 décimales au maximum.',
  'Choose an amount greater than zero.': 'Choisis un montant supérieur à zéro.',
  'The network changed. Reconnect before contributing.': 'Le réseau a changé. Reconnecte-toi avant d’envoyer ton soutien.',
  'The receiving artist changed. Refresh the track.': 'L’artiste destinataire a changé. Actualise la fiche du titre.',
  'This profile no longer controls the receiving runtime. Refresh the artist profile.':
    'Ce profil ne contrôle plus le compte destinataire. Actualise le profil de l’artiste.',
  'An earlier direct gift is unresolved. Check it in your wallet before starting a new contribution.':
    'Un don précédent reste à confirmer. Vérifie-le dans ton portefeuille avant tout nouvel envoi.',
  'Reconnect to the room before preparing a room tip.': 'Rejoins la salle avant de préparer un pourboire.',
  'The room did not respond.': 'La salle n’a pas répondu.',
  'Host tip removal unconfirmed. Retry before accepting more tips.': 'Retrait du compte hôte à confirmer. Réessaie avant de recevoir d’autres pourboires.',
  'The split changed. No payment was sent. Check the recipients and amounts before confirming.':
    'La répartition a changé. Aucun paiement envoyé. Vérifie les bénéficiaires et les montants avant de confirmer.',
  'The Room tip could not be verified. Review the tip again. No payment was sent.':
    'Impossible de vérifier le pourboire en salle. Vérifie-le à nouveau. Aucun paiement envoyé.',
  'This Room cannot share a tip without posting wallet details. Turn off the chat announcement to continue.':
    'Cette salle ne peut pas annoncer le pourboire sans révéler des informations du portefeuille. Désactive l’annonce pour continuer.',
  'This tip could not be prepared. Check your connection and try again. No payment has been sent.':
    'Impossible de préparer le pourboire. Vérifie ta connexion et réessaie. Aucun paiement envoyé.',
  'Your account changed. Prepare the contribution again.': 'Ton compte a changé. Prépare à nouveau ton soutien.',
  'The contribution settings changed. Review them again.': 'Les conditions de soutien ont changé. Vérifie-les à nouveau.',
  'Could not prepare this contribution.': 'Impossible de préparer ce soutien.',
  'Could not read this contribution.': 'Impossible de consulter ce soutien.',
  'This Product transaction needs its receipt block. Open the network receipt and enter its block number under Technical details. No new payment is needed.':
    'Le numéro du bloc manque. Retrouve-le sur le reçu du réseau et saisis-le dans les détails techniques. Aucun nouveau paiement n’est nécessaire.',
  'Native contribution receipts are unavailable for this wallet.': 'Les reçus de soutien en devise native sont indisponibles dans ce portefeuille.',
  'The host returned no native transaction reference. Check account activity before paying again.':
    'L’application n’a pas fourni de référence de transaction. Vérifie l’activité de ton compte avant de payer à nouveau.',
  'The network changed.': 'Le réseau a changé.',
  'The distribution changed. Review it again before sending.': 'La répartition a changé. Vérifie-la à nouveau avant l’envoi.',
  'The account or listening context changed. Prepare this contribution again.': 'Le compte ou la session d’écoute a changé. Prépare à nouveau ton soutien.',
  'This wallet cannot submit contributions.': 'Ce portefeuille ne permet pas d’envoyer un soutien.',
  'Could not check the contribution.': 'Impossible de vérifier ce soutien.',
  'Enter the block number from the network receipt.': 'Saisis le numéro de bloc indiqué sur le reçu du réseau.',
  'Could not check the receipt block.': 'Impossible de vérifier le bloc du reçu.',
  'Could not read the saved contribution.': 'Impossible de lire le soutien enregistré.',
  'Automatic checks are paused to protect shared network capacity. Check this saved contribution again when you are ready; no new payment will be sent.':
    'Les vérifications automatiques sont en pause pour préserver le réseau. Tu peux vérifier à nouveau ce soutien enregistré sans effectuer de nouveau paiement.',
  'Connect your account to receive an eligible host share.': 'Connecte ton compte pour recevoir ta part d’hôte si elle est prévue.',
  'Sign in to Dotify to receive your host share.': 'Connecte-toi à Dotify pour recevoir ta part d’hôte.',
  'You receive the host share when the artist enables it.': 'Tu recevras une part d’hôte si l’artiste l’a activée.',
  'The saved contribution is unreadable. Check your account activity.': 'Impossible de lire le soutien enregistré. Vérifie l’activité de ton compte.',
  'Choose the block number from this transaction’s network receipt.': 'Saisis le numéro de bloc qui figure sur le reçu de cette transaction.',
  'The receipt does not match the saved contribution.': 'Le reçu ne correspond pas au soutien enregistré.',
  'The contribution is still being checked. No new payment will be sent.': 'Vérification du soutien en cours. Aucun nouveau paiement ne sera envoyé.',
  'Your account changed. Reopen this contribution.': 'Ton compte a changé. Rouvre ce soutien.',
  'This review is no longer current.': 'Cette vérification n’est plus valable.',
  'A contribution is pending. Check its receipt first.': 'Un soutien est en attente. Vérifie d’abord son reçu.',
  'Contribution confirmed. Each recipient’s settlement is recorded below.': 'Soutien confirmé. Le détail de chaque versement apparaît ci-dessous.',
  'No pending contribution was found.': 'Aucun soutien en attente.',
  'Reconnect the paying account to continue checking.': 'Reconnecte le compte utilisé pour le paiement afin de poursuivre la vérification.',
  'The contribution could not be checked.': 'Impossible de vérifier ce soutien.',
  'The finalized contribution is not visible from the read network yet. Check its status again; no new payment is needed.':
    'Le soutien confirmé n’est pas encore visible sur le réseau. Vérifie son statut à nouveau sans effectuer d’autre paiement.',
  'The contribution is included and still awaiting finality. Check its status again.':
    'Le soutien a été enregistré mais la confirmation finale est en attente. Vérifie son statut à nouveau.',
  'The receipt changed. Check its status again.': 'Le reçu a changé. Vérifie son statut à nouveau.',
  'The receipt does not match this contribution.': 'Le reçu ne correspond pas à ce soutien.',
  'Product contributions need a native receipt reader. Keep this payment pending.':
    'Le reçu doit être vérifié dans l’application. Garde ce paiement en attente.',
  'The trial file could not be opened.': 'Impossible d’ouvrir le fichier de test.',
  'Opening the Polkadot approval…': 'Ouverture de la confirmation dans Polkadot…',
  'Checking for a saved payment…': 'Recherche d’un paiement enregistré…',
  'Checking whether the Host received the request…': 'Vérification de la réception de la demande…',
  'This device has no saved payment for the trial.': 'Aucun paiement de test enregistré sur cet appareil.',
  'The Host could not check this trial. Reopen this panel and check again.': 'Impossible de vérifier ce test. Ferme et rouvre ce panneau avant de réessayer.',
  'Choose a trial file up to 4 KiB.': 'Choisis un fichier de test de 4 Kio maximum.',
  'This approval has expired.': 'Cette autorisation a expiré.',
  'Choose the exact trial file approved for this Product build.': 'Choisis le fichier de test autorisé pour cette version de l’application.',
  'This file does not describe a supported CASH trial.': 'Ce fichier ne correspond à aucun test CASH pris en charge.',
  'This trial has a recovery record that needs review.': 'Les informations de reprise de ce test doivent être vérifiées.',
  'This trial is already open for approval.': 'Ce test attend déjà une confirmation.',
  'This trial already has a reference. Check its status.': 'Ce test a déjà une référence. Vérifie son statut.',
  'The review has closed or expired.': 'La vérification est terminée ou a expiré.',
  'The reference could not be saved for recovery.': 'La référence requise pour la reprise n’a pas pu être enregistrée.',
  'Open the trial in the Polkadot app.': 'Ouvre le test dans l’application Polkadot.',
  'This Host could not open the trial.': 'Cette application n’a pas pu ouvrir le test.',
  'Connecting your account for room tips…': 'Connexion aux pourboires de la salle…',
  'Account verification did not respond. Try again.': 'La vérification du compte a pris trop de temps. Réessaie.',
  'Your host account could not be verified.': 'La vérification de ton compte d’hôte a échoué.',
  'Room tips could not connect.': 'Impossible d’activer les pourboires en salle.',
  'Room contribution network is unavailable.': 'Le réseau des soutiens en salle est indisponible.',
  'Reconnect or wait before trying again.': 'Reconnecte-toi ou attends un peu avant de réessayer.',
  'Only the room host can set the receiving account.': 'Seul l’hôte de la salle peut choisir le compte bénéficiaire.',
  'Room contributions are unavailable.': 'Les soutiens en salle sont indisponibles.',
  'Sign in to Dotify to receive host tips.': 'Connecte-toi à Dotify pour recevoir les pourboires en tant qu’hôte.',
  'Account verification is temporarily unavailable. Try again shortly.': 'La vérification du compte est indisponible. Réessaie dans un instant.',
  'The connected host account is on a different network. Reconnect to Dotify.': 'Le compte de l’hôte est sur un autre réseau. Reconnecte-toi à Dotify.',
  'The hosting session changed.': 'La session de l’hôte a changé.',
  'The room is no longer hosted.': 'L’hôte a quitté la salle.',
  'Invalid contribution.': 'Ce soutien n’est pas valide.',
  'The room track changed. Review the current track.': 'Le titre en cours a changé. Vérifie quel titre est diffusé.',
  'The track playing in this room could not be identified. Reopen its details.': 'Impossible d’identifier le morceau en cours. Rouvre sa fiche.',
  'The track playing in this room could not be verified.': 'Impossible de vérifier le morceau en cours.',
  'The track playing in this room could not be verified. Try again in a moment.': 'Impossible de vérifier le morceau en cours. Réessaie dans un instant.',
  'The artist needs to enable room verification in their contribution settings before sharing tips with hosts.':
    'Pour partager les pourboires avec les hôtes, l’artiste doit activer la vérification des salles dans ses réglages de soutien.',
  "This room cannot verify the artist's host share. The artist can review room verification in their contribution settings.":
    'Impossible de vérifier la part de l’hôte. L’artiste peut vérifier les réglages de soutien en salle.',
  'The room changed.': 'La salle a changé.',
  'The room changed. Review the current track.': 'La salle a changé. Vérifie quel titre est diffusé.',
  'The artist now shares tips with this host. Review the updated payment settings.':
    'L’artiste partage désormais les pourboires avec cet hôte. Vérifie la nouvelle répartition.',
  'Room contribution limit reached. Try later.': 'La limite de soutiens de cette salle est atteinte. Réessaie plus tard.',
  'The contribution changed. Prepare it again.': 'Le soutien a changé. Prépare-le à nouveau.',
  'The paying account changed. Prepare the contribution again.': 'Le compte utilisé pour le paiement a changé. Prépare à nouveau ce soutien.',
  'Reconnecting to the room…': 'Reconnexion à la salle…'
};

export function localizedCatalogDiagnostic(t: CatalogCopy, diagnostic: string) {
  if (t.language === 'fr' && Object.prototype.hasOwnProperty.call(catalogDiagnostics, diagnostic)) return catalogDiagnostics[diagnostic];
  return diagnostic;
}
