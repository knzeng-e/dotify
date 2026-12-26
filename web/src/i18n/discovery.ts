import { createCopy } from './language';

export const useDiscoveryCopy = createCopy({
  'Listen in the room': 'Son disponible dans la salle',
  Reconnecting: 'Reconnexion…',
  Full: 'Complet',
  Nearby: 'À proximité',
  Worldwide: 'Partout',
  'Listening together': 'À l’écoute',
  'Live rooms': 'Salles en direct',
  'Live room slideshow': 'Salles en direct',
  Live: 'En direct',
  'Listening room': 'Salle d’écoute',
  'You’re hosting': 'Tu animes',
  'Listening here': 'Tu écoutes ici',
  Discover: 'Découvrir',
  'Previous room': 'Salle précédente',
  'Next room': 'Salle suivante',
  'Resume slideshow': 'Reprendre le défilement',
  'Pause slideshow': 'Suspendre le défilement',
  'Hosted by {host}': 'Avec {host}',
  Listen: 'Écoutons',
  'together.': 'ensemble.',
  'Share a link so anyone can listen with you. No account needed.': 'Un lien suffit pour te rejoindre, même sans compte.',
  'Back to room': 'Revenir en salle',
  'Switch rooms': 'Changer de salle',
  'Join the room': 'Rejoindre',
  'Open a room': 'Ouvrir une salle',
  'Join by link': 'Entrer par lien',
  'All rooms': 'Toutes les salles',
  'Room status': 'État des salles',
  Join: 'Rejoindre',
  'Artist here': 'Artiste en salle',
  'The artist of this track has announced their presence': 'L’artiste de ce titre a signalé sa présence',
  '{count} listening': '{count} à l’écoute',
  '{count} here': '{count} ici'
});

export function localizedPresence(t: ReturnType<typeof useDiscoveryCopy>, label: string): string {
  const match = /^(\d+(?:[-–]\d+)?\+?) (listening|here)$/.exec(label);
  return match ? t(match[2] === 'here' ? '{count} here' : '{count} listening', { count: match[1] }) : t.known(label);
}
