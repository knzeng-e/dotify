import { expect, test } from '@playwright/test';
import { io } from 'socket.io-client';
import { startSignalingServer } from '../server/signaling.mjs';

// Use a private, loopback-only signal instance for this room. Only its identity
// and registry reads are fixtures. The browser still joins as an ordinary guest.
test('only the artist who speaks up appears on the current recording and while typing', async ({ page }, info) => {
  await page.setViewportSize({ width: 1440, height: 940 });
  const runtime = '0x' + 'ab'.repeat(20);
  const hash = '0x' + 'b3'.repeat(32);
  const artist = '0x' + 'c4'.repeat(20);
  const track = { runtimeAddress: runtime, hash, title: 'Unverified title', artist: 'Unverified display', duration: 220 };
  const server = startSignalingServer(
    {
      host: '127.0.0.1',
      port: 0,
      logger: () => {},
      contributions: { chainId: 42, directory: runtime, api: 'https://dotify.test/api' }
    },
    {
      contributions: {
        client: {
          getChainId: async () => 42,
          readContract: async ({ functionName }: { functionName: string }) =>
            functionName === 'runtimeOf'
              ? runtime
              : {
                  artist,
                  active: true,
                  title: 'Après la pluie',
                  artistName: 'Adèle'
                }
        },
        fetch: async (_url: string, options: { headers: { Authorization: string } }) => ({
          ok: options.headers.Authorization === 'Bearer confirmed-artist',
          json: async () => ({ address: artist, chainId: 42 })
        })
      }
    }
  );
  const port = await server.listen();
  const endpoint = 'http://127.0.0.1:' + port;
  const socket = () => io(endpoint, { transports: ['websocket'], reconnection: false });
  const host = socket();
  const guest = socket();
  const discreet = socket();
  try {
    const { roomId, hostResumeToken } = await host.timeout(4000).emitWithAck('room:create', { track, displayName: 'Nono' });
    host.emit('player:state', { playing: true, currentTime: 1, duration: 220, updatedAt: Date.now() });
    await page.routeWebSocket('**/socket.io/**', ws => ws.close());
    await page.route('**/socket.io/**', route => {
      const target = new URL(route.request().url());
      target.port = String(port);
      return route.continue({ url: target.href });
    });
    await page.goto('/#/rooms/' + roomId);
    await page.getByLabel('Your name or nickname').fill('Sacha');
    await page.getByRole('button', { name: 'Join and listen' }).click();
    const stage = page.locator('.on-stage-artist');
    const name = page.locator('.player-artist-link');
    await expect(name).toHaveText(track.artist);
    const identity = { roomId, artistToken: 'confirmed-artist', displayName: 'Music' };
    const join = async () => guest.timeout(4000).emitWithAck('room:join', { ...identity, announceArtist: true });
    expect((await discreet.timeout(4000).emitWithAck('room:join', identity)).ok).toBe(true);
    await discreet.timeout(4000).emitWithAck('room:chat', { text: 'On reste pour le refrain ?' });
    await expect(page.getByRole('log')).toContainText('On reste pour le refrain ?');
    await expect(stage).toHaveCount(0);
    expect((await join()).ok).toBe(true);
    await expect(stage).toHaveText('Artist here');
    await expect(name).toHaveText('Adèle');
    await expect(page.locator('.player-track-heading')).toContainText('Après la pluie');
    await page.getByRole('button', { name: 'About this release' }).click();
    const details = page.locator('.release-details-dialog');
    await expect(details).toContainText('Après la pluie');
    await expect(details).toContainText('Adèle');
    await expect(details).not.toContainText(track.artist);
    await details.getByRole('button', { name: 'Close release details' }).click();
    await expect(details).toHaveCount(0);
    const composer = page.getByLabel(/Message the room|Écrire à la salle/);
    await composer.click();
    await composer.fill('@Ad');
    await expect(composer).toHaveValue('@Ad');
    await expect(page.locator('.room-chat-mention-picker')).toContainText('Adèle');
    await composer.fill('@Mu');
    await expect(page.locator('.room-chat-mention-picker button')).toHaveCount(1);
    await composer.fill('');
    guest.emit('room:typing', { active: true });
    await expect(page.locator('.room-chat-typing')).toContainText('Adèle');
    await expect(page.locator('.room-chat-typing')).not.toContainText('Music');
    await guest.timeout(4000).emitWithAck('room:chat', { text: 'Reste, on le chante ensemble.' });
    await expect(page.locator('.room-chat-row').filter({ hasText: 'on le chante' })).toContainText('Adèle');
    await page.getByLabel('Message the room').fill('Je suis là !');
    await page.getByRole('button', { name: 'Send message' }).click();
    await expect(page.getByRole('log')).toContainText('Je suis là !');
    await page.evaluate(async () => {
      const { setLanguage } = await import('/src/i18n/language.ts');
      setLanguage('fr');
    });
    await expect(stage).toHaveText('Artiste en salle');
    await expect(page.locator('[data-testid=room-listener-sync]')).toHaveText('En attente de l’hôte');
    await page.screenshot({ path: info.outputPath('presence-fr.png'), animations: 'disabled' });
    await page.setViewportSize({ width: 390, height: 840 });
    await expect(stage).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath('presence-phone-fr.png'), animations: 'disabled' });
    guest.emit('room:artist-clear');
    await expect(stage).toHaveCount(0);
    await expect(name).toHaveText(track.artist);
    await expect(page.getByRole('log')).toContainText('Adèle');
    await composer.fill('@Mu');
    await expect(page.locator('.room-chat-mention-picker button')).toHaveCount(2);
    await composer.fill('');
    await page.getByRole('button', { name: 'Musique', exact: true }).click();
    const live = page.locator('.live-mark');
    await expect(live).toContainText('En direct');
    await expect(page.locator('.here-mark')).toBeVisible();
    await page.screenshot({ path: info.outputPath('music-inside-fr.png'), animations: 'disabled' });
    host.disconnect();
    await expect(live).toHaveCount(0);
    await expect(page.locator('.lagon-presence')).toContainText(/Reconnexion/);
    await expect(page.getByRole('button', { name: 'Revenir en salle' })).toBeEnabled();
    host.connect();
    const resumed = await host.timeout(4000).emitWithAck('room:resume', { roomId, hostResumeToken });
    expect(resumed.ok).toBe(true);
    await expect(live).toContainText('En direct');
  } finally {
    for (const client of [host, guest, discreet]) client.disconnect();
    await server.close();
  }
});
