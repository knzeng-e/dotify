import { test as base } from '@playwright/test';
import { createSocket } from 'node:dgram';
import { once } from 'node:events';

// The route-recovery test opts in on Linux too. Keep other WebRTC exercises
// on their existing platform defaults, including Firefox without this fixture.
export const test = base.extend<{ iceServers: RTCIceServer[]; requireLocalRoute: boolean }>({
  requireLocalRoute: [false, { option: true }],
  iceServers: async ({ browserName, requireLocalRoute }, provide) => {
    if (!requireLocalRoute && (process.platform !== 'darwin' || browserName === 'firefox')) return provide([]);

    // Respond only to STUN Binding on loopback. Never relay media or contact
    // an external STUN service.
    const socket = createSocket('udp4');
    const cookie = 0x2112a442;
    socket.on('message', (request, peer) => {
      if (peer.address !== '127.0.0.1' || request.length < 20 || request.readUInt16BE(0) !== 1) return;
      if (request.readUInt32BE(4) !== cookie || request.readUInt16BE(2) !== request.length - 20) return;

      const response = Buffer.alloc(32);
      response.writeUInt16BE(0x0101, 0); // Binding success
      response.writeUInt16BE(12, 2);
      request.copy(response, 4, 4, 20); // Magic cookie and transaction ID
      response.writeUInt16BE(0x0020, 20); // XOR-MAPPED-ADDRESS
      response.writeUInt16BE(8, 22);
      response[25] = 1; // IPv4
      response.writeUInt16BE(peer.port ^ (cookie >>> 16), 26);
      response.writeUInt32BE(0x7f000001 ^ cookie, 28);
      socket.send(response, peer.port, peer.address);
    });
    socket.bind(0, '127.0.0.1');
    await once(socket, 'listening');
    try {
      await provide([{ urls: `stun:127.0.0.1:${socket.address().port}` }]);
    } finally {
      socket.close();
    }
  }
});
