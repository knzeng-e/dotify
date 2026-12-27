import { useLayoutEffect, useRef, useState } from 'react';
import type { RoomChatMessage } from '../../shared/types';
import { updateChatUnread, type ChatReadState } from './chatUnread';
import type { ChatAnchor, RoomChatMemory } from './roomChatMemory';

function capture(list: HTMLElement): ChatAnchor {
  const top = list.getBoundingClientRect().top;
  const row = Array.from(list.querySelectorAll<HTMLElement>('[data-message-id]')).find(item => item.getBoundingClientRect().bottom > top);
  return { id: row?.dataset.messageId, offset: row ? row.getBoundingClientRect().top - top : 0, top: list.scrollTop };
}

function restore(list: HTMLElement, anchor: ChatAnchor) {
  const row = Array.from(list.querySelectorAll<HTMLElement>('[data-message-id]')).find(item => item.dataset.messageId === anchor.id);
  if (row) list.scrollTop += row.getBoundingClientRect().top - list.getBoundingClientRect().top - anchor.offset;
  else list.scrollTop = anchor.id ? 0 : anchor.top;
}

export function useChatReading(memory: RoomChatMemory, messages: RoomChatMessage[], selfId: string | undefined, active: boolean) {
  const listRef = useRef<HTMLDivElement>(null);
  const anchor = useRef<ChatAnchor | null>(null);
  const read = useRef<ChatReadState | null>(null);
  const returning = useRef(false);
  const measured = useRef<{ height: number; content: number } | null>(null);
  const inputFrame = useRef<number | null>(null);
  const [view, setView] = useState<ChatReadState | null>(null);

  useLayoutEffect(() => {
    const saved = memory.recall();
    read.current = saved.read;
    anchor.current = saved.anchor;
    returning.current = Boolean(saved.read);
    return () => memory.remember({ read: read.current, anchor: anchor.current });
  }, [memory]);

  useLayoutEffect(() => {
    // Navigation unmounts chat, whereas People and Queue only hide it.
    // On either return, place the first unread line before following again.
    const following = active && !returning.current && !anchor.current && !read.current?.firstUnread;
    const next = updateChatUnread(read.current, messages, selfId, following);
    read.current = next;
    returning.current = false;
    // The growing seen-id window alone should not cause a second chat render.
    setView(current => (current?.unread === next.unread && current.mentions === next.mentions && current.firstUnread === next.firstUnread ? current : next));
  }, [memory, messages, selfId, active]);

  function follow(keepDivider = false) {
    anchor.current = null;
    const list = listRef.current;
    if (list) list.scrollTop = list.scrollHeight;
    if (!read.current?.firstUnread) return;
    const { firstUnread } = read.current;
    read.current = { ...read.current, unread: 0, mentions: 0, firstUnread: undefined };
    setView(keepDivider ? { ...read.current, firstUnread } : read.current);
  }

  // Restore inside the log alone. A rolled-out anchor falls back to the
  // oldest retained message. Never scroll the page or focus the editor here.
  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list || !active || !view) return;
    if (anchor.current) {
      restore(list, anchor.current);
      return;
    }
    if (view.unread && view.firstUnread && read.current?.firstUnread === view.firstUnread) {
      const divider = list.querySelector('.room-chat-unread-divider');
      if (divider) list.scrollTop += divider.getBoundingClientRect().top - list.getBoundingClientRect().top;
      if (list.scrollHeight - list.scrollTop - list.clientHeight > 1) {
        anchor.current = capture(list);
        return;
      }
      follow(true);
    } else list.scrollTop = list.scrollHeight;
  }, [view, messages, active, memory]);

  function clearScrollInput() {
    if (inputFrame.current !== null) cancelAnimationFrame(inputFrame.current);
    inputFrame.current = null;
  }

  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list || !active) return;
    const observer = new ResizeObserver(() => {
      measured.current = { height: list.clientHeight, content: list.firstElementChild?.clientHeight ?? 0 };
      if (anchor.current) restore(list, anchor.current);
      else list.scrollTop = list.scrollHeight;
    });
    observer.observe(list);
    if (list.firstElementChild) observer.observe(list.firstElementChild);
    return () => {
      observer.disconnect();
      measured.current = null;
      clearScrollInput();
    };
  }, [active]);

  // The compositor can deliver a scroll one frame after the input. Keep
  // only the latest gesture until that scroll or the next paint.
  function noteScrollInput() {
    clearScrollInput();
    inputFrame.current = requestAnimationFrame(() => {
      inputFrame.current = requestAnimationFrame(() => {
        inputFrame.current = null;
      });
    });
  }

  function onScroll() {
    const list = listRef.current;
    if (!active || !list?.clientHeight) return;
    const previous = measured.current;
    // Keep following through automatic reflow (e.g. closing the message
    // actions), but let a reader move into history during that same resize.
    if (inputFrame.current !== null) clearScrollInput();
    else if (previous && (previous.height !== list.clientHeight || previous.content !== list.firstElementChild?.clientHeight)) return;
    const distance = list.scrollHeight - list.scrollTop - list.clientHeight;
    if (distance > 2) anchor.current = capture(list);
    else if (anchor.current) follow();
  }

  return { listRef, noteScrollInput, onScroll, follow, unread: view?.unread ?? 0, mentions: view?.mentions ?? 0, firstUnread: view?.firstUnread };
}
