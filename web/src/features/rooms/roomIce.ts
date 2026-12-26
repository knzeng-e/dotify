import { isRoomJoinE2e, roomJoinE2eIceServers } from '../../e2e/roomJoinMock';

// Used for joined room peers. Only room members can request TURN.
export function directRoomIceServers(): RTCIceServer[] {
  return isRoomJoinE2e ? roomJoinE2eIceServers() : [{ urls: 'stun:stun.l.google.com:19302' }];
}
