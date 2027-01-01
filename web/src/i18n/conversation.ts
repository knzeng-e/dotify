import { createCopy } from './language';
import type { RoomActivity, RoomChatMessage } from '../shared/types';

export const useConversationCopy = createCopy({
  // Discussion and presence
  'Room chat': 'Discussion de la salle',
  '{count} here': '{count} ici',
  Reconnecting: 'Reconnexion…',
  'Room activity': 'Activité',
  'Show or hide arrivals, departures, track changes and confirmed tips in this chat':
    'Afficher ou masquer les arrivées, les départs, les changements de morceau et les pourboires confirmés',
  On: 'visible',
  Off: 'masquée',
  'Unpin message': 'Désépingler le message',
  'Room chat messages': 'Messages de la salle',
  'Listen quietly or say hello.': 'Tu peux écouter ou dire bonjour.',
  'New messages': 'Nouveaux messages',
  '{count} new message': '{count} nouveau message',
  '{count} new messages': '{count} nouveaux messages',
  'Replying to': 'Réponse à',
  'Cancel reply': 'Annuler la réponse',
  'Mention someone': 'Mentionner quelqu’un',
  'Reconnecting. Your draft stays here.': 'Reconnexion… Ton brouillon est conservé.',
  'Message the room': 'Écrire à la salle',
  'Send message': 'Envoyer le message',
  'Verified artist of {title} on room entry': 'Artiste de « {title} » identifié à son arrivée',
  Artist: 'Artiste',
  Host: 'Hôte',
  You: 'Toi',
  'Message actions for {name}': 'Actions sur le message de {name}',
  'Message actions': 'Actions sur le message',
  'Reply to {name}': 'Répondre à {name}',
  Reply: 'Répondre',
  'Reconnect to pin this message': 'Reconnecte-toi pour épingler ce message.',
  'Pin message from {name}': 'Épingler le message de {name}',
  'Pin for 10 min': 'Épingler 10 min',
  'Could not update the pinned message. Try again.': 'Impossible de modifier le message épinglé. Réessaie.',
  'Message not sent. Your draft is still here.': 'Message non envoyé. Ton brouillon est conservé.',
  'Couldn’t confirm delivery. Check the room before resending.': 'Envoi non confirmé. Vérifie la discussion avant de renvoyer ton message.',
  'Write something first.': 'Écris d’abord un message.',
  'Reconnect to the room before sending.': 'Reconnecte-toi à la salle avant l’envoi.',
  'A little too fast. Try again in a moment.': 'Un peu vite ! Réessaie dans un instant.',
  'Write a message first.': 'Écris d’abord un message.',
  'Several people are typing…': 'Plusieurs personnes écrivent…',
  '{name} is typing…': '{name} écrit…',
  '{first} and {second} are typing…': '{first} et {second} écrivent…',
  '{name} joined.': '{name} rejoint la salle.',
  'The visit with {name} has ended.': 'La visite de {name} s’achève.',
  '{name} left.': '{name} quitte la salle.',
  '{name} is here, the artist behind “{title}”.': '{name}, l’artiste derrière « {title} », est dans la salle.',
  'Now playing: {track}': 'En écoute · {track}',
  '{host} added “{title}” to Up next.': '{host} ajoute « {title} » à la file d’attente.',
  '{host} added {count} tracks to Up next.': '{host} ajoute {count} morceaux à la file d’attente.',
  'Someone supported “{title}”.': 'Quelqu’un a soutenu « {title} ».',
  'React in room': 'Réagir',
  'All reactions': 'Toutes les réactions',
  'Send a reaction to the room': 'Envoyer une réaction à la salle',
  'React {reaction}': 'Envoyer la réaction {reaction}',
  'reacted {reaction}': '· réaction {reaction}',
  'Close reactions': 'Fermer les réactions',
  'More reactions': 'Plus de réactions',
  heart: 'cœur',
  fire: 'flamme',
  leaf: 'feuille',
  sparkle: 'étincelles',
  raise: 'mains levées',
  tear: 'yeux émus',
  'Room views': 'Vues de la salle',
  Chat: 'Discussion',
  People: 'Présences',
  Queue: 'À suivre',
  '{count} unread messages': '{count} messages non lus',
  '{count} unread mentions': '{count} mentions non lues',
  '{count} requests': '{count} suggestions',
  '{count} unread message': '{count} message non lu',
  '{count} unread mention': '{count} mention non lue',
  '{count} request': '{count} suggestion',
  'Up next & suggestions': 'À suivre et suggestions',

  // Queue and suggestions
  'Collapse room queue': 'Réduire la file d’attente',
  'Listening together': 'À l’écoute',
  'Room queue': 'File d’attente',
  'Close room queue': 'Fermer la file d’attente',
  'The host shapes what plays next. Everyone can help discover it.': 'Tout le monde peut proposer un morceau. L’hôte choisit la suite.',
  'Request not sent. Your draft is still here.': 'Suggestion non envoyée. Ton brouillon est conservé.',
  'Name a track first.': 'Indique d’abord un morceau.',
  'Requests are full. Wait for the host to make room.': 'La liste est pleine. Attends que l’hôte libère une place.',
  'Track suggestions': 'Suggestions',
  'from your listeners': 'de ton public',
  'the host chooses what plays': 'au choix de l’hôte',
  'Clear suggestions': 'Effacer les suggestions',
  'Track requests': 'Morceaux suggérés',
  'Suggestions from your listeners will appear here.': 'Les suggestions de ton public apparaîtront ici.',
  'What should we hear next? Find a track below and suggest it to the host.': 'Une idée pour la suite ? Cherche un morceau et propose-le à l’hôte.',
  'Added to Up next': 'Dans la file d’attente',
  'Not matched to an available track': 'Aucun morceau disponible ne correspond.',
  'Suggested by {name}': 'Suggestion de {name}',
  'Add {title} to Up next': 'Ajouter {title} à la file d’attente',
  'Add to Up next': 'Ajouter à la file d’attente',
  'Remove request from {name}': 'Retirer la suggestion de {name}',
  Remove: 'Retirer',
  'Request a track': 'Chercher un morceau à proposer',
  'Title or artist': 'Titre ou artiste',
  Suggest: 'Proposer',
  'Send request': 'Envoyer la suggestion',
  'Sending…': 'Envoi…',
  'Suggest this track': 'Proposer ce morceau',
  'Browse catalog': 'Parcourir le catalogue',
  '{label} results': 'Résultats · {label}',
  '{action} {title} by {artist}': '{action} · {title} de {artist}',
  '{start}–{end} of {count} track': '{start}–{end} sur {count} morceau',
  '{start}–{end} of {count} tracks': '{start}–{end} sur {count} morceaux',
  'No matching track in the available catalog. Try another title or artist.': 'Aucun morceau trouvé. Essaie un autre titre ou nom d’artiste.',
  'Catalog result pages': 'Pages de résultats du catalogue',
  'Previous results': 'Résultats précédents',
  'Next results': 'Résultats suivants',
  'Up next': 'À suivre',
  'Nothing queued': 'File d’attente vide',
  Next: 'Ensuite',
  '{index} in line': '{index}ᵉ dans la file',
  'Move {title} earlier': 'Faire remonter {title}',
  'Move {title} later': 'Faire descendre {title}',
  'Move earlier in queue': 'Faire remonter dans la file',
  'Move later in queue': 'Faire descendre dans la file',
  'Remove {title} from queue': 'Retirer {title} de la file',
  'Remove from queue': 'Retirer de la file',
  'Play next': 'Passer au suivant',
  'Clear queue': 'Vider la file',
  'Choose what the room will hear after this track.': 'Choisis le prochain morceau à écouter ensemble.',
  'The host has not chosen another track yet.': 'L’hôte n’a pas encore choisi la suite.',
  'Find a track to add next': 'Chercher le prochain morceau',
  'Add to queue': 'Ajouter à la file',
  'Private Room programme': 'Programme privé de la salle',
  'Keep a setlist for your own usage report. Add each selection you want to count. The file groups them by month and excludes audience and payment details.':
    'Ajoute chaque passage à ton relevé. Le fichier les regroupe par mois, sans information sur le public ni les paiements.',
  'Add “{title}”': 'Ajouter « {title} »',
  'Choose a catalog track': 'Choisir un morceau du catalogue',
  selection: 'passage',
  selections: 'passages',
  'Remove one selection of {title} for {month}': 'Retirer un passage de {title} pour {month}',
  'Save programme': 'Enregistrer le programme',
  'Save before leaving the Room. This draft records your selections. It does not measure individual listening or file a declaration with a society.':
    'Enregistre le programme avant de quitter la salle. Ce relevé contient tes sélections. Il ne mesure pas les écoutes individuelles et n’envoie aucune déclaration à un organisme de gestion des droits.',

  // Invitations and room controls
  'Link copied': 'Lien copié',
  'Copy unavailable. Select the link above to share it.': 'Copie impossible. Sélectionne le lien ci-dessus pour le partager.',
  'Invite shared': 'Invitation partagée',
  'Listen together': 'Écouter ensemble',
  'Close room sharing': 'Fermer le partage de la salle',
  'QR code for room {code}': 'Code QR de la salle {code}',
  'Room code': 'Code de la salle',
  'Copy link': 'Copier le lien',
  Share: 'Partager',
  'Enlarge QR': 'Agrandir le code QR',
  'Collapse track details': 'Réduire la fiche du titre',
  'Track details': 'Détails du titre',
  'Close track details': 'Fermer la fiche du titre',
  'You’re in {host}’s room.': 'Tu es dans la salle de {host}.',
  'You’re in the room.': 'Tu es dans la salle.',
  'Leave the room to listen to this track on your own. Saving keeps a bookmark only.':
    'Quitte la salle pour écouter ce titre en solo. L’enregistrer l’ajoute simplement à tes favoris.',
  'Stay in room': 'Rester dans la salle',
  'Leave and open track': 'Quitter et ouvrir le titre',
  'Close your room and switch?': 'Fermer ta salle pour en rejoindre une autre ?',
  'Switch rooms?': 'Changer de salle ?',
  'Closing ends this room for everyone.': 'La salle fermera pour tout le monde.',
  'You’ll leave this room. Everyone else can keep listening.': 'Tu quitteras la salle. Les autres pourront continuer à écouter.',
  'Dotify will then try to join': 'Dotify tentera ensuite de rejoindre',
  'the invitation you entered': 'la salle de ton invitation',
  as: 'sous le nom de',
  'This invitation is no longer available. You’re still in your room.': 'Cette invitation n’est plus valable. Tu es toujours dans ta salle.',
  'Close and join': 'Fermer et rejoindre',
  'Leave and join': 'Quitter et rejoindre',
  'Collapse exit confirmation': 'Réduire la confirmation de départ',
  'Close this room?': 'Fermer cette salle ?',
  'Leave this room?': 'Quitter cette salle ?',
  '1 person is listening with you.': 'Une personne écoute avec toi.',
  '{count} people are listening with you.': '{count} personnes écoutent avec toi.',
  'Closing ends the room for everyone. Your music will continue in solo.': 'La salle fermera pour tout le monde. Ta musique continuera en solo.',
  'Your room will close. Your music will continue in solo.': 'Ta salle fermera. Ta musique continuera en solo.',
  'Your audio will stop. Everyone else can keep listening.': 'Ton écoute s’arrêtera. Les autres pourront continuer à écouter.',
  'Close room and keep listening': 'Fermer et continuer à écouter',
  'Leave room': 'Quitter la salle',
  'Close room and stop': 'Fermer et arrêter l’écoute',
  'Edit room': 'Modifier la salle',
  'Close room editor': 'Fermer l’éditeur de la salle',
  'Reconnecting to your room…': 'Reconnexion à ta salle…',
  'We could not load this room’s details.': 'Impossible de charger les détails de cette salle.',
  'Try again': 'Réessayer',
  'Loading room details…': 'Chargement des détails de la salle…',
  'We could not confirm the change. Check your connection and try again.': 'Modification non confirmée. Vérifie ta connexion et réessaie.',
  'Saving…': 'Enregistrement…',
  'Save changes': 'Enregistrer les modifications',
  'A short invitation': 'Un mot d’invitation',
  Description: 'Description',
  '(optional)': '(facultatif)',
  'What would you like to share here?': 'Que souhaites-tu partager ici ?',
  'Room name': 'Nom de la salle',
  'e.g. Late-night discoveries': 'Par exemple, Découvertes nocturnes',
  'Add a short invitation': 'Ajouter un mot d’invitation',
  'These stay with your room when the music changes.': 'Le nom et l’invitation restent les mêmes d’un morceau à l’autre.',
  'This is what people see on your invitation. Saving keeps the same audience and link.':
    'Ces informations figurent sur ton invitation. Ton lien et la visibilité de la salle restent les mêmes.',
  'Collapse room setup': 'Réduire la préparation de la salle',
  Close: 'Fermer',
  'Open a room': 'Ouvrir une salle',
  'Pick a track, share the link, listen together. Guests join without an account.':
    'Choisis un morceau et partage le lien pour écouter ensemble. Tes invités peuvent venir sans compte.',
  'Your link appears when the room opens': 'Le lien apparaîtra à l’ouverture de la salle',
  'Keep this track': 'Garder ce morceau',
  'Choose another track': 'Changer de morceau',
  'Choose a track': 'Choisir un morceau',
  'Your room opens with this track.': 'La salle s’ouvrira sur ce morceau.',
  'Select {title}': 'Choisir {title}',
  'Your name or nickname': 'Ton nom ou pseudo',
  'e.g. Alex': 'Par exemple, Alex',
  'You will not receive a host share without connecting.': 'Connecte ton compte pour recevoir ta part.',
  'When an artist shares tips with hosts, your share goes to the artist’s recipients until your account is connected. You can still open the room.':
    'Si l’artiste partage les pourboires avec les hôtes, ta part va aux bénéficiaires de l’artiste tant que ton compte reste déconnecté. Tu peux quand même ouvrir la salle.',
  'Connect my account': 'Connecter mon compte',
  'Open the room': 'Ouvrir la salle',
  Cancel: 'Annuler',
  'Room full': 'Salle complète',
  'Live room': 'Salle en direct',
  'Finding room': 'Recherche de la salle',
  'Connection interrupted': 'Connexion interrompue',
  'Room unavailable': 'Salle indisponible',
  'Join a room': 'Rejoindre une salle',
  '{name} is at capacity': 'La salle de {name} est complète',
  'This room is at capacity': 'Cette salle est complète',
  '{name} welcomes you': '{name} t’accueille',
  'A listening room welcomes you': 'Bienvenue dans la salle',
  'Finding this room': 'Recherche de cette salle',
  "We can't reach this room yet": 'Impossible de joindre cette salle pour le moment',
  'This room is unavailable': 'Cette salle est indisponible',
  'Join this listening room': 'Rejoindre cette salle',
  '{count} person is here, which is the current listener cap.': '{count} personne est présente. La salle est complète.',
  '{count} people are here, which is the current listener cap.': '{count} personnes sont présentes. La salle est complète.',
  'Enter your name or nickname to join the chat and listen.': 'Entre ton nom ou ton pseudo pour écouter et participer à la discussion.',
  'Loading host, track, and presence.': 'Chargement du morceau, du nom de l’hôte et des présences…',
  'The room may still be live. Reconnect before trying again.': 'La salle est peut-être encore ouverte. Reconnecte-toi avant de réessayer.',
  'This room may have ended or expired.': 'La salle a peut-être fermé ou expiré.',
  'Enter your name or nickname to join and listen.': 'Entre ton nom ou ton pseudo pour rejoindre la salle et écouter.',
  'Paste a room code or link.': 'Colle un code ou un lien d’invitation.',
  'Room hosted by {name}': 'Salle de {name}',
  'Listening room preview': 'Aperçu de la salle',
  'Live now': 'En direct',
  'A shared listening moment': 'Un moment d’écoute partagée',
  'Live on Dotify': 'En direct sur Dotify',
  '{count} here · full': '{count} ici · salle complète',
  'Room code or link': 'Code ou lien de la salle',
  'This link points to more than one room. Ask for a new invitation.': 'Ce lien indique plusieurs salles. Demande une nouvelle invitation.',
  'This room link is invalid. Ask for a new invitation.': 'Ce lien de salle est invalide. Demande une nouvelle invitation.',
  'Enter a six-character room code or an invitation link.': 'Entre un code de salle à six caractères ou un lien d’invitation.',
  'Joining...': 'Connexion à la salle…',
  'Finding room...': 'Recherche de la salle…',
  'Join and listen': 'Rejoindre et écouter',
  'Join room': 'Rejoindre la salle',

  // Visibility
  Worldwide: 'Partout',
  'Nearby · {radius} km': 'À proximité · {radius} km',
  'Link only': 'Par lien',
  'Room visibility': 'Visibilité de la salle',
  'Who can find this room?': 'Qui peut trouver cette salle ?',
  'Updating visibility…': 'Mise à jour de la visibilité…',
  'Finding your area…': 'Recherche de ta zone…',
  '{label} · unavailable': '{label} · indisponible',
  'Retry visibility': 'Réessayer de rendre la salle visible',
  'Removal unconfirmed': 'Retrait non confirmé',
  'Retry removal': 'Réessayer le retrait',
  'Retry visibility change': 'Réessayer la mise à jour',
  'Once the previous invitation is removed, Dotify will apply your visibility choice.':
    'Une fois l’ancienne invitation retirée, Dotify appliquera le réglage choisi.',
  'ROOM VISIBILITY': 'VISIBILITÉ DE LA SALLE',
  'Close visibility settings': 'Fermer les réglages de visibilité',
  'Visibility range': 'Rayon de visibilité',
  'Search range': 'Rayon de recherche',
  Distance: 'Distance',
  'About {value} km': 'Environ {value} km',
  'About {value} kilometres': 'Environ {value} kilomètres',
  'Your area updates while Dotify is on screen. In the background, your room stays visible around its last area while connected.':
    'Ta zone s’actualise quand Dotify est à l’écran. En arrière-plan, ta salle reste visible autour de la dernière zone tant que la connexion reste active.',
  'Anyone can see your room and join. Your location is not shared.': 'Tout le monde peut voir ta salle et la rejoindre. Ta position reste privée.',
  'Removal is not confirmed yet. The room may remain discoverable for up to 90 seconds.':
    'Le retrait reste à confirmer. La salle peut rester visible jusqu’à 90 secondes.',
  'Only people with your link or room code can find you.': 'Seules les personnes qui ont ton lien ou ton code peuvent te trouver.',
  'The artist can also find your public room, wherever they are.': 'L’artiste peut aussi trouver ta salle publique depuis n’importe où.',
  Done: 'Terminé',
  'People with your link or room code.': 'Les personnes qui ont ton lien ou ton code.',
  Nearby: 'À proximité',
  'People around you, within the range you choose.': 'Les personnes autour de toi, dans le rayon choisi.',
  Everyone: 'Tout le monde',
  'Anyone on Dotify sees your name and this track, and can join. No location shared.':
    'Tout le monde sur Dotify peut voir ton nom, découvrir le morceau et entrer. Ta position reste privée.',
  'We will ask for your location when the room opens. Your exact position stays on this device.':
    'À l’ouverture de la salle, Dotify te demandera ta position. Ta position exacte reste sur cet appareil.',
  'Opening browser…': 'Ouverture du navigateur…',
  'Find Nearby in browser': 'Chercher à proximité dans le navigateur',
  'Opens Dotify separately. Hosting and account access stay in this app.':
    'Dotify s’ouvre séparément. La gestion de ta salle et de ton compte reste dans cette appli.',
  'The browser could not open. Try again.': 'Le navigateur ne s’est pas ouvert. Réessaie.',
  'Dotify could not build a valid browser link.': 'Dotify n’a pas pu créer un lien valide pour le navigateur.',
  'Dotify only opens secure browser links from the Polkadot host.': 'Depuis l’appli Polkadot, Dotify ouvre uniquement des liens sécurisés.',
  'The Polkadot host could not open the browser: {reason}': 'L’appli Polkadot n’a pas pu ouvrir le navigateur. {reason}',

  // Nearby service feedback
  'Location access was not granted. Check location permissions for Dotify and your Polkadot app or browser, then try again.':
    'Accès à la position refusé. Vérifie les permissions de Dotify et de l’appli Polkadot ou du navigateur, puis réessaie.',
  'Your location took too long. Worldwide rooms are still available. Try again.':
    'La localisation prend trop de temps. Les salles du monde entier restent accessibles. Réessaie.',
  'Your location is too uncertain. Try near a window or check device location settings.':
    'Ta position est trop imprécise. Rapproche-toi d’une fenêtre ou vérifie les réglages de localisation.',
  'Location is unavailable here. You can still explore worldwide rooms or use a room link.':
    'Localisation indisponible. Tu peux explorer les salles du monde entier ou utiliser un lien d’invitation.',
  'Too many nearby requests. Wait a minute, then try again.': 'Trop de recherches à proximité. Réessaie dans une minute.',
  'Nearby is not available on this room service yet.': 'Ce service de salles ne propose pas encore la recherche à proximité.',
  'Reconnect to your room, then enable nearby again.': 'Reconnecte-toi à ta salle, puis réactive la recherche à proximité.',
  'This Polkadot app could not provide location access. You can still explore worldwide rooms or use a room link.':
    'L’appli Polkadot n’a pas pu fournir ta position. Tu peux explorer les salles du monde entier ou utiliser un lien.',
  'The Polkadot app did not answer the location request. Try again or use a room link.':
    'L’appli Polkadot n’a pas répondu à la demande de localisation. Réessaie ou utilise un lien d’invitation.',
  'The previous invitation may remain discoverable for up to 90 seconds.': 'L’invitation précédente peut rester visible jusqu’à 90 secondes.',
  'Visible nearby is off on this device. The room may remain discoverable for up to 90 seconds.':
    'Visibilité à proximité désactivée sur cet appareil. La salle peut rester visible jusqu’à 90 secondes.',
  'Visible worldwide is off on this device. The room may remain discoverable for up to 90 seconds.':
    'Visibilité mondiale désactivée sur cet appareil. La salle peut rester visible jusqu’à 90 secondes.',
  'Your room is available by link only.': 'Ta salle est accessible uniquement par lien.',
  'Your room is no longer visible nearby.': 'Ta salle n’est plus visible à proximité.',
  'Your room is no longer visible worldwide.': 'Ta salle n’est plus visible dans le monde entier.',
  'Visibility paused. Your choice is saved.': 'Visibilité en pause. Ton choix est enregistré.',
  'Reconnect to update rooms.': 'Reconnecte-toi pour actualiser les salles.',
  'Reconnecting visibility. Your choice is saved.': 'Rétablissement de la visibilité. Ton choix est enregistré.',
  'Visibility could not stay connected. Your choice is saved.': 'La visibilité a été interrompue. Ton choix est enregistré.',
  'Your Polkadot app could not return a location. Continue in your browser for Nearby, or explore worldwide rooms here.':
    'L’appli Polkadot n’a pas pu fournir ta position. Cherche les salles à proximité dans le navigateur ou explore ici les salles du monde entier.',
  'Still visible. Retrying the connection…': 'Salle toujours visible. Reconnexion…',
  'Updating rooms. Retrying the connection…': 'Actualisation des salles. Reconnexion…',
  'Visibility paused while you were away. Your choice is saved.': 'Visibilité mise en pause pendant ton absence. Ton choix est enregistré.',
  'Reconnect, then try Nearby again.': 'Reconnecte-toi, puis relance la recherche à proximité.',
  'Allow location to find your approximate area…': 'Autorise la localisation pour trouver ta zone approximative…',
  'Your Nearby choice is saved. Confirm location to make your room visible again.':
    'Ton choix de proximité est enregistré. Confirme ta position pour rendre ta salle à nouveau visible.',
  'Finding your approximate area…': 'Recherche de ta zone approximative…',
  'Checking nearby rooms…': 'Recherche des salles à proximité…',
  'Waiting for a more precise location…': 'En attente d’une position plus précise…',
  'Location found · scanning within about {radius} km…': 'Zone trouvée · recherche dans un rayon d’environ {radius} km…',
  'Checking live rooms…': 'Recherche des salles en direct…',
  'Visible worldwide. Anyone can discover this room.': 'Visibilité mondiale. Tout le monde peut trouver cette salle.',
  'Live rooms shared with the world': 'Salles en direct dans le monde',
  'No worldwide rooms right now.': 'Aucune salle mondiale ouverte pour le moment.',
  'Visible around your chosen city centre · about {radius} km': 'Visible autour du centre-ville choisi · environ {radius} km',
  'Visible nearby · about {radius} km': 'Visible à proximité · environ {radius} km',
  'Live rooms around your chosen city centre': 'Salles en direct autour du centre-ville choisi',
  'Scan complete · {count} room near your current location': 'Recherche terminée · {count} salle à proximité',
  'Scan complete · {count} rooms near your current location': 'Recherche terminée · {count} salles à proximité',
  'This location snapshot has expired. Try location again to update rooms around you.':
    'Cette position a expiré. Relance la localisation pour actualiser les salles autour de toi.',
  'Updating nearby availability…': 'Actualisation des salles à proximité…',
  'Visibility is temporarily unavailable. Your choice is saved; we will retry when connected.':
    'Visibilité temporairement indisponible. Ton choix est enregistré. Dotify réessaiera à la reconnexion.',
  'No open rooms around this city centre yet. Widen the search, or share a room link.':
    'Aucune salle ouverte autour de ce centre-ville. Élargis la recherche ou partage un lien d’invitation.',
  'Scan complete · no open rooms within about {radius} km yet. Widen the search, or open a room here.':
    'Aucune salle ouverte dans un rayon d’environ {radius} km. Élargis la recherche ou ouvre une salle ici.',
  'Room hidden for this session. A safety signal was counted; this does not open a moderation case.':
    'Salle masquée pour cette session. Ton signalement est comptabilisé sans déclencher de procédure de modération.',
  'Room hidden. The safety signal could not be sent.': 'Salle masquée. Envoi du signalement impossible.'
});

export type ConversationCopy = ReturnType<typeof useConversationCopy>;

// Only decode the fixed envelopes emitted by the room service. Interpolate
// names and track metadata once, never look them up as UI strings.
export function localizedRoomActivity(t: ConversationCopy, event: RoomActivity) {
  const { kind, text, artist } = event;
  if (t.language === 'en') return text;
  if (kind === 'artist-joined' && artist) return t('{name} is here, the artist behind “{title}”.', { name: artist.name, title: artist.title });
  if (kind === 'artist-left' && artist)
    return t(text === `The visit with ${artist.name} has ended.` ? 'The visit with {name} has ended.' : '{name} left.', { name: artist.name });
  if (kind === 'joined' && text.endsWith(' joined.')) return t('{name} joined.', { name: text.slice(0, -' joined.'.length) });
  if (kind === 'left' && text.endsWith(' left.')) return t('{name} left.', { name: text.slice(0, -' left.'.length) });
  if (kind === 'track' && text.startsWith('Now playing: ')) return t('Now playing: {track}', { track: text.slice('Now playing: '.length) });
  if (kind === 'queue') {
    const selection = /^(.+?) added “(.+)” to Up next\.$/u.exec(text);
    if (selection) return t('{host} added “{title}” to Up next.', { host: selection[1], title: selection[2] });
    const count = /^(.+) added (\d+) tracks to Up next\.$/u.exec(text);
    if (count) return t('{host} added {count} tracks to Up next.', { host: count[1], count: count[2] });
  }
  return text;
}

export function localizedContribution(t: ConversationCopy, message: RoomChatMessage) {
  if (message.senderId !== 'dotify-confirmed-tip' || t.language === 'en') return message.text;
  const title = /^Someone supported “(.+)”\.$/u.exec(message.text)?.[1];
  return title ? t('Someone supported “{title}”.', { title }) : message.text;
}

// These are service-generated statuses only. Match the full template and keep
// the visibility expiry warning even when it accompanies an earlier failure.
const nearbySuffixes = [
  'The previous invitation may remain discoverable for up to 90 seconds.',
  'Visible nearby is off on this device. The room may remain discoverable for up to 90 seconds.',
  'Visible worldwide is off on this device. The room may remain discoverable for up to 90 seconds.',
  'Your room is available by link only.'
] as const;

const nearbyTemplates = [
  'Location found · scanning within about {radius} km…',
  'Visible around your chosen city centre · about {radius} km',
  'Visible nearby · about {radius} km',
  'Scan complete · no open rooms within about {radius} km yet. Widen the search, or open a room here.',
  'Scan complete · {count} room near your current location',
  'Scan complete · {count} rooms near your current location'
] as const;

export function localizedNearbyStatus(t: ConversationCopy, message: string) {
  if (!message || t.language === 'en') return message;
  for (const suffix of nearbySuffixes) {
    if (message.endsWith(' ' + suffix)) return t.known(message.slice(0, -suffix.length - 1)) + ' ' + t(suffix);
  }
  const number = /\d+/.exec(message)?.[0];
  if (number) {
    for (const template of nearbyTemplates) {
      if (template.replace(/\{(count|radius)\}/, number) === message) return t(template, { count: number, radius: number });
    }
  }
  return t.known(message);
}
