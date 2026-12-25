import type { RoomActivity, RoomChatMessage } from '../../shared/types';
import { localizedRoomActivity, useConversationCopy } from '../../i18n/conversation';

export type TimelineEntry = { id: string; ts: number; message?: RoomChatMessage; activity?: RoomActivity; text?: string };
export function chatTimeline(
  messages: RoomChatMessage[],
  events: RoomActivity[],
  showActivity: boolean,
  t = useConversationCopy.forLanguage('en')
): TimelineEntry[] {
  const rows: TimelineEntry[] = messages
    .filter(message => showActivity || message.senderId !== 'dotify-confirmed-tip')
    .map(message => ({ id: message.id, ts: message.ts, message }));
  if (showActivity) rows.push(...events.map(activity => ({ id: activity.id, ts: activity.ts, activity, text: localizedRoomActivity(t, activity) })));
  // The server can timestamp a first message and the arrival in the same millisecond.
  const arrival = (row: TimelineEntry) => row.activity?.kind === 'joined' || row.activity?.kind === 'artist-joined';
  rows.sort((a, b) => a.ts - b.ts || Number(arrival(b)) - Number(arrival(a)));
  const grouped: TimelineEntry[] = [];
  for (const row of rows) {
    const previous = grouped[grouped.length - 1];
    if (
      row.activity &&
      ['joined', 'left'].includes(row.activity.kind) &&
      previous?.activity?.kind === row.activity.kind &&
      row.ts - previous.ts < 5000 &&
      (previous.text?.length ?? 0) < 180
    ) {
      previous.text += ` ${row.text}`;
    } else grouped.push({ ...row });
  }
  return grouped;
}

export function typingLabel(names: string[], t = useConversationCopy.forLanguage('en')) {
  if (!names.length) return '';
  if (names.length > 2) return t('Several people are typing…');
  return names.length === 1 ? t('{name} is typing…', { name: names[0] }) : t('{first} and {second} are typing…', { first: names[0], second: names[1] });
}

/** Keep a short run from one speaker together. The next speaker, invitation
 * event, reply or change of artist identity must always get a fresh heading. */
export function continuesConversation(previous: RoomChatMessage | undefined, message: RoomChatMessage) {
  return (
    !!previous &&
    !message.replyTo &&
    message.senderId !== 'dotify-confirmed-tip' &&
    message.senderId === previous.senderId &&
    message.senderName === previous.senderName &&
    message.artist?.name === previous.artist?.name &&
    message.artist?.runtime === previous.artist?.runtime &&
    message.artist?.hash === previous.artist?.hash &&
    message.ts - previous.ts < 120_000
  );
}
