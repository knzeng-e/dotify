type MessageIdentity = { id: string; senderId: string; mentions?: string[]; replyTo?: { senderId: string } };
export type ChatReadState = { seen: string[]; unread: number; mentions: number; firstUnread?: string };

export function updateChatUnread(state: ChatReadState | null, messages: MessageIdentity[], selfId: string | undefined, readingLatest: boolean): ChatReadState {
  const seen = new Set(state?.seen ?? messages.map(message => message.id));
  // If the first unread line has rolled out of the Room buffer, all remaining
  // lines follow it. Only count messages the reader can still reach.
  const rolled = state?.firstUnread && !messages.some(message => message.id === state.firstUnread);
  const retained = rolled ? null : state;
  const incoming = messages.filter(message => (rolled || !seen.has(message.id)) && message.senderId !== selfId && message.senderId !== 'dotify-confirmed-tip');
  for (const message of messages) seen.add(message.id);
  const mentioned = incoming.filter(message => selfId && (message.mentions?.includes(selfId) || message.replyTo?.senderId === selfId));
  return {
    seen: [...seen].slice(-500),
    unread: readingLatest ? 0 : (retained?.unread ?? 0) + incoming.length,
    mentions: readingLatest ? 0 : (retained?.mentions ?? 0) + mentioned.length,
    firstUnread: readingLatest ? undefined : (retained?.firstUnread ?? incoming[0]?.id)
  };
}
