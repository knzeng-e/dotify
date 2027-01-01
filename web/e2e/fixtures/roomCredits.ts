import { expect, type BrowserContext, type Page, type WebSocketRoute } from '@playwright/test';
import { installMediaSessionProbe, readMediaSessionHistory } from './mediaSessionProbe';

// Two real browser contexts and a live local signal connection. Only the
// guest catalog, the manifests and the later publisher announcement are fixtures.
export async function installRoomCreditFixture(hostContext: BrowserContext, guestContext: BrowserContext) {
  const runtimeAddress = '0x' + 'b'.repeat(40);
  const hash = '0xb0b0000000000000000000000000000000000000000000000000000000000002';
  let hostWire: WebSocketRoute | undefined;
  const manifests: string[] = [];
  await hostContext.routeWebSocket('**/socket.io/**', socket => {
    hostWire = socket.connectToServer();
  });
  await installMediaSessionProbe(guestContext);
  for (const context of [hostContext, guestContext]) {
    await context.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.hostname !== '127.0.0.1' && url.hostname !== 'localhost') return route.abort();
      if (url.pathname.startsWith('/__dotify_e2e__/credit-')) {
        manifests.push(url.pathname);
        return route.fulfill({
          json: {
            schema: 'dotify.track.v2',
            track: { contentHash: hash },
            assets: { encrypted: false },
            settlement: {},
            royalties: [],
            editorial: {
              releaseKind: 'single',
              projectTitle: 'La traversée',
              version: '',
              releaseDate: '2026',
              genres: ['Soul'],
              languages: ['French'],
              credits: [{ name: url.pathname.endsWith('b.json') ? 'Nora Rivage' : 'Wrong credit', role: 'performer' }],
              label: '',
              productionLocation: '',
              explicitContent: false,
              isrc: '',
              copyrightNotice: '',
              masterNotice: ''
            }
          }
        });
      }
      return route.continue();
    });
  }

  async function identifyPublication(title: string) {
    await expect.poll(() => Boolean(hostWire)).toBe(true);
    hostWire!.send(
      '42' +
        JSON.stringify([
          'room:track',
          {
            title,
            artist: 'Dotify Room Host',
            duration: 60,
            updatedAt: Date.now(),
            hash,
            runtimeAddress,
            bulletinRef: ''
          }
        ])
    );
  }
  async function checkMediaHistory(guest: Page) {
    expect((await readMediaSessionHistory(guest)).map(row => row.title)).not.toContain('Le premier port');
  }
  return { manifests, identifyPublication, checkMediaHistory };
}
