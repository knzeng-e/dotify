import { describe, expect, it } from 'vitest';
import { localizedContribution, localizedNearbyStatus, localizedRoomActivity, useConversationCopy } from './conversation';
import { chatTimeline, typingLabel } from '../features/rooms/chatTimeline';
import type { RoomActivity } from '../shared/types';

const fr = useConversationCopy.forLanguage('fr');
const en = useConversationCopy.forLanguage('en');
const event = (kind: RoomActivity['kind'], text: string): RoomActivity => ({ kind, text, ts: 123, id: text });

describe('room conversation in each listener’s language', () => {
  it('keeps names, release titles, private text and ordinary chat verbatim, even if they match UI keys', () => {
    const artist = { name: 'Chat', title: 'Host {name}', runtime: 'runtime', hash: 'hash' };
    const entry = { ...event('artist-joined', 'original'), artist };
    expect(localizedRoomActivity(fr, entry)).toBe('Chat, l’artiste derrière « Host {name} », est dans la salle.');
    expect(localizedRoomActivity(en, entry)).toBe('original');
    expect(localizedRoomActivity(fr, { ...entry, kind: 'artist-left' })).toBe('Chat quitte la salle.');
    expect(localizedRoomActivity(fr, { ...entry, kind: 'artist-left', text: 'The visit with Chat has ended.' })).toBe('La visite de Chat s’achève.');
    expect(typingLabel(['Host'], fr)).toBe('Host écrit…');
    expect(typingLabel(['Chat', 'Room code'], fr)).toBe('Chat et Room code écrivent…');
    expect(typingLabel(['a', 'b', 'c'], fr)).toBe('Plusieurs personnes écrivent…');
    const message = { senderId: 'listener', senderName: 'Host', id: 'message', ts: 125, text: 'Someone supported “Chat”.' };
    expect(localizedContribution(fr, message)).toBe(message.text);
    expect(localizedContribution(fr, { ...message, senderId: 'dotify-confirmed-tip' })).toBe('Quelqu’un a soutenu « Chat ».');
    const timeline = chatTimeline([message], [event('joined', 'Host joined.'), event('joined', 'Queue joined.')], true, fr);
    expect(timeline[0].text).toBe('Host rejoint la salle. Queue rejoint la salle.');
    expect(timeline[1].message).toBe(message);
  });

  it('localizes only known activity envelopes and leaves unknown service data intact', () => {
    expect(localizedRoomActivity(fr, event('queue', 'People added “Rooms” to Up next.'))).toBe('People ajoute « Rooms » à la file d’attente.');
    expect(localizedRoomActivity(fr, event('queue', 'Host added 2 tracks to Up next.'))).toBe('Host ajoute 2 morceaux à la file d’attente.');
    expect(localizedRoomActivity(fr, event('track', 'Now playing: Chat · Artist'))).toBe('En écoute · Chat · Artist');
    expect(localizedRoomActivity(fr, event('joined', 'Artist'))).toBe('Artist');
  });

  it('preserves visibility, exact distances and expiry warnings in both languages', () => {
    expect(fr('Removal unconfirmed')).toBe('Retrait non confirmé');
    expect(fr('Retry removal')).toBe('Réessayer le retrait');
    expect(en('Retry removal')).toBe('Retry removal');
    expect(fr('Retry visibility change')).toBe('Réessayer la mise à jour');
    expect(fr('Once the previous invitation is removed, Dotify will apply your visibility choice.')).toBe(
      'Une fois l’ancienne invitation retirée, Dotify appliquera le réglage choisi.'
    );
    const pending = 'Visibility paused. Your choice is saved. The previous invitation may remain discoverable for up to 90 seconds.';
    expect(localizedNearbyStatus(fr, pending)).toBe(
      'Visibilité en pause. Ton choix est enregistré. L’invitation précédente peut rester visible jusqu’à 90 secondes.'
    );
    expect(localizedNearbyStatus(en, pending)).toBe(pending);
    expect(localizedNearbyStatus(fr, 'Visible nearby · about 25 km')).toBe('Visible à proximité · environ 25 km');
    expect(localizedNearbyStatus(fr, 'Scan complete · 1 room near your current location')).toBe('Recherche terminée · 1 salle à proximité');
    expect(localizedNearbyStatus(fr, 'Something from a newer service')).toBe('Something from a newer service');
  });
});
