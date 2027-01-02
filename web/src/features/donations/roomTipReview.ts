import { isAddress, isHash, zeroAddress, zeroHash, type Address, type Hash } from 'viem';
import type { RoomContributionReply, RoomRealtimePort, RoomRequests } from '../rooms/roomRealtimePort';
import type { ContributionIntent } from './contributionFlow';

type RoomSession = {
  roomId: string;
  mode: string;
  socketStatus: string;
  roomIdRef: { current: string };
  modeRef: { current: string };
  socketRef: { current: RoomRealtimePort | null };
};
export type RoomTipVisit = { socket: RoomRealtimePort; current: () => boolean };
type TipDetails = { runtime: Address; contentHash: Hash; sender: Address; amount: bigint; intentId: Hash };
type QuoteRequest = RoomRequests['room:tip-quote']['input'];
const splitChanged = 'The split changed. No payment was sent. Check the recipients and amounts before confirming.';
const reviewAgain = 'The Room tip could not be verified. Review the tip again. No payment was sent.';

// Capture the original visit before any asynchronous reads. A Socket.IO port
// can survive a disconnect and represent a different connection afterwards.
export function roomTipVisit({ roomId, mode, socketStatus, roomIdRef, modeRef, socketRef }: RoomSession, connection: AbortSignal | undefined): RoomTipVisit {
  const socket = socketRef.current;
  const id = socket?.id;
  if (!roomId || socketStatus !== 'online' || !socket?.connected || !id || !connection) throw new Error('Reconnect to the room before preparing a room tip.');
  const current = () =>
    !connection.aborted && roomIdRef.current === roomId && modeRef.current === mode && socketRef.current === socket && socket.connected && socket.id === id;
  if (!current()) throw new Error(reviewAgain);
  return { socket, current };
}

function tipRequest(details: TipDetails, includePayer: boolean, shareInChat: boolean): QuoteRequest {
  const { runtime, contentHash } = details;
  if (!includePayer && !shareInChat) return { runtime, contentHash, trackOnly: true };
  return { runtime, contentHash, sender: details.sender, amount: details.amount.toString(), intentId: details.intentId, shareInChat };
}

async function requestQuote(visit: RoomTipVisit, input: QuoteRequest) {
  if (!visit.current()) throw new Error(reviewAgain);
  const reply = await new Promise<RoomContributionReply>((resolve, reject) => {
    visit.socket.request('room:tip-quote', input, { timeoutMs: 15000, connectedOnly: true }, (error, result) => {
      if (error || !result) reject(new Error('The room did not respond.'));
      else resolve(result);
    });
  });
  if (!visit.current()) throw new Error(reviewAgain);
  if (reply.ok !== true) throw new Error(reply.error || reviewAgain);
  return reply;
}

export async function reviewRoomTip(visit: RoomTipVisit, details: TipDetails, hostConfigured: boolean, shareInChat: boolean) {
  const reply = await requestQuote(visit, tipRequest(details, hostConfigured, shareInChat));
  if (shareInChat && reply.announcementProtocol !== 1)
    throw new Error('This Room cannot share a tip without posting wallet details. Turn off the chat announcement to continue.');
  const { host, room, proof } = reply;
  if (!isAddress(host, { strict: false }) || !isHash(room) || typeof reply.expiresAt !== 'string' || !/^\d{1,20}$/.test(reply.expiresAt))
    throw new Error(reviewAgain);
  if (host === zeroAddress) {
    if (room !== zeroHash || proof !== '0x') throw new Error(reviewAgain);
  } else if (!hostConfigured || room === zeroHash || !/^0x[\da-f]{130}$/i.test(proof)) throw new Error(reviewAgain);
  const expiresAt = BigInt(reply.expiresAt);
  assertRoomTipCurrent(visit, expiresAt);
  return { host, room, expiresAt, proof };
}

export function assertRoomTipCurrent(visit: RoomTipVisit, expiresAt: bigint) {
  const now = BigInt(Math.floor(Date.now() / 1000));
  // Match the runtime's maximum quote lifetime. Rechecking cannot extend it.
  if (!visit.current() || expiresAt <= now || expiresAt > now + 1800n) throw new Error(reviewAgain);
}

// This second request checks attribution only. Never replace anything the
// listener reviewed, renew an announcement, or disclose a payer for a direct tip.
export async function revalidateRoomTip(visit: RoomTipVisit, intent: ContributionIntent) {
  const {
    runtime,
    sender,
    amount,
    context: { contentHash, intentId, host, room, expiresAt }
  } = intent;
  assertRoomTipCurrent(visit, expiresAt);
  const input = tipRequest({ runtime, contentHash, sender, amount, intentId }, host !== zeroAddress, false);
  const reply = await requestQuote(visit, input).catch((error: unknown) => {
    // This is a known track-only refusal. Transport errors and stale visit
    // responses cannot establish who would have received the tip.
    if (error instanceof Error && error.message === 'The artist now shares tips with this host. Review the updated payment settings.')
      throw new Error(splitChanged);
    throw new Error(reviewAgain);
  });
  if (!isAddress(reply.host, { strict: false }) || !isHash(reply.room)) throw new Error(reviewAgain);
  if (reply.host.toLowerCase() !== host.toLowerCase()) throw new Error(splitChanged);
  if (reply.room.toLowerCase() !== room.toLowerCase()) throw new Error(reviewAgain);
}

export async function announceRoomTip(visit: RoomTipVisit, input: RoomRequests['room:tip-notify']['input']) {
  if (!visit.current()) return false;
  return new Promise<boolean>(resolve => {
    visit.socket.request('room:tip-notify', input, { timeoutMs: input.nativeBlock ? 30000 : 15000, connectedOnly: true }, (error, reply) => {
      resolve(!error && reply?.ok === true);
    });
  }).catch(() => false);
}
