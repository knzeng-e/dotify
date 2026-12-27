import { mockPaseo, monitorListeningRequests } from './helpers/listeningRequests';
import { expect, test, type Page } from '@playwright/test';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const draft = (page: Page) => page.getByRole('textbox', { name: 'Message the room' });
const artist = 'Dotify Room Host';
const live = 'E2E Protected Room Track';
const solo = 'E2E Public Room Track';
const fixture = '&e2eSync=on&e2eCapture=web-audio&e2eAutoplay=on';

async function send(page: Page, message: string) {
  await draft(page).fill(message);
  await button(page, 'Send message').click();
  await expect(draft(page)).toHaveValue('');
}

async function setKeyboardHeight(page: Page, height?: number) {
  await page.evaluate(height => {
    if (height) Object.defineProperty(window.visualViewport, 'height', { configurable: true, value: height });
    else Reflect.deleteProperty(window.visualViewport!, 'height');
    window.visualViewport!.dispatchEvent(new Event('resize'));
  }, height);
}

async function keyboard(page: Page, height?: number) {
  await setKeyboardHeight(page, height);
  await expect(page.locator('.app-shell')).toHaveAttribute('data-composing', String(!!height));
}

async function joinFromMusic(guest: Page, code: string) {
  await button(guest, 'Rooms').click();
  await guest.getByRole('region', { name: 'Join or host a room' }).getByRole('button', { name: 'Join by link' }).click();
  await guest.getByLabel('Room code or link').fill(code);
  await guest.getByRole('dialog').getByRole('button', { name: 'Join', exact: true }).click();
  await expect(guest.getByTestId('room-code')).toHaveText(code);
}

for (const change of [false, true]) {
  test(`guest reply survives saving from an artist profile ${change ? 'after a live track change' : 'without interrupting the protected stream'}`, async ({
    browser
  }) => {
    test.setTimeout(75000);
    const host = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: change ? 'reduce' : 'no-preference' });
    const guest = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
    try {
      const requests = monitorListeningRequests(guest);
      await mockPaseo(host);
      if (change) await mockPaseo(guest);
      else await guest.route('https://eth-rpc-testnet.polkadot.io/**', route => route.abort());
      await guest.addInitScript(() => {
        localStorage.setItem('dotify:display-name:guest', 'Noé');
        const prompts: string[] = [];
        Reflect.set(window, 'walletPrompts', prompts);
        Reflect.set(window, 'ethereum', {
          request: async ({ method }: { method: string }) => {
            if (!['eth_chainId', 'eth_accounts'].includes(method)) prompts.push(method);
            return method === 'eth_chainId' ? '0x190f1b41' : [];
          }
        });
      });
      await host.addInitScript(() => {
        const animate = Element.prototype.animate;
        Reflect.set(window, 'arrivals', 0);
        Element.prototype.animate = function (...args) {
          if (this.matches('.arrival-light')) Reflect.set(window, 'arrivals', Reflect.get(window, 'arrivals') + 1);
          return animate.apply(this, args);
        };
      });
      await host.goto('/?e2eRoom=protected-authorized' + fixture);
      await button(host, 'Open a room').first().click();
      await button(host, 'Select ' + live).click();
      await host.getByLabel('Your name or nickname').fill('Maya');
      await button(host, 'Open the room').click();
      const room = host.getByTestId('room-code');
      await expect(room).toHaveText(/[A-Z0-9]{6}/);
      const code = (await room.innerText()).trim();
      await guest.goto('/?e2eRoom=listener' + fixture);
      await guest.getByRole('button', { name: /^Play E2E Public Room Track by/ }).click();
      await expect(guest.locator('audio.native-player-source').first()).toHaveJSProperty('paused', false);
      await button(guest, 'Back to Music').click();
      await joinFromMusic(guest, code);
      await expect(guest.locator('.track-copy h2')).toHaveText(live);
      const audio = guest.locator('audio.native-player-source').nth(1);
      await expect.poll(() => audio.evaluate(a => (a as HTMLAudioElement).currentTime), { timeout: 15000 }).toBeGreaterThan(0);
      await guest.evaluate(async () => {
        const a = document.querySelectorAll<HTMLAudioElement>('audio.native-player-source')[1];
        const stream = a.srcObject as MediaStream;
        const start = a.currentTime;
        const context = new AudioContext();
        await context.resume();
        const analyser = context.createAnalyser();
        context.createMediaStreamSource(stream).connect(analyser);
        const gain = context.createGain();
        gain.gain.value = 0;
        analyser.connect(gain).connect(context.destination);
        const data = new Float32Array(analyser.fftSize);
        const events: string[] = [];
        for (const name of ['pause', 'emptied', 'abort', 'ended', 'seeking']) a.addEventListener(name, () => events.push(name));
        Reflect.set(window, 'roomProbe', () => {
          analyser.getFloatTimeDomainData(data);
          return {
            same: a === document.querySelectorAll('audio.native-player-source')[1] && a.srcObject === stream,
            advanced: a.currentTime > start + 0.3,
            playing: !a.paused && !a.ended,
            signal: data.some(sample => Math.abs(sample) > 0.01),
            events
          };
        });
      });
      const probe = () => guest.evaluate(() => Reflect.get(window, 'roomProbe')());
      await expect.poll(probe).toMatchObject({ signal: true });
      await guest.locator('.room-release-details-trigger').tap();
      await guest.getByText('Listening & support', { exact: true }).click();
      const access = guest.locator('.release-access-summary');
      await expect(access).toContainText(change ? '0.5 PAS' : 'Listening terms not confirmed');
      if (!change) await expect(access).not.toContainText('0.5');
      await button(guest, 'Close track details').click();
      // Enough history for closing the message actions to shrink a
      // scrolled log just before showing the reply and keyboard.
      await send(host, 'The train is leaving.');
      await send(guest, 'I have a window seat.');
      await send(host, 'Listen to that guitar.');
      await send(guest, 'I hear it.');
      await send(host, 'Under the voices?');
      await expect(host.getByRole('log')).toContainText('Noé joined');
      const row = guest.locator('.room-chat-row').filter({ hasText: 'Under the voices?' });
      await expect(row).toBeInViewport();
      const endDistance = () => guest.getByRole('log').evaluate(list => list.scrollHeight - list.scrollTop - list.clientHeight);
      await expect.poll(endDistance).toBeLessThanOrEqual(1);
      const quoted = change ? 'Listen to that guitar.' : 'Under the voices?';
      const target = guest.locator('.room-chat-row').filter({ hasText: quoted }).locator('.room-chat-action-trigger');
      await expect(target).toBeInViewport({ ratio: 1 });
      await target.tap();
      await button(guest, 'Reply to Maya').tap();
      await expect(draft(guest)).toBeFocused();
      await draft(guest).fill('On the way\nto the sea');
      await keyboard(guest, 430);
      await expect(host.locator('.room-chat-typing')).toContainText('Noé');
      await expect.poll(endDistance).toBeLessThanOrEqual(1);
      await expect(row).toBeInViewport();
      for (const control of [button(guest, 'Pause for me'), draft(guest), button(guest, 'Send message'), row]) {
        const bounds = (await control.boundingBox())!;
        expect(bounds.y).toBeGreaterThanOrEqual(0);
        expect(bounds.y + bounds.height).toBeLessThanOrEqual(430);
      }
      expect(await guest.locator('.content').evaluate(main => [scrollY, main.scrollTop])).toEqual([0, 0]);
      await guest.locator('.player-artist-link').click();
      await expect(guest.locator('.artist-profile-view h1')).toHaveText(artist);
      await expect(host.locator('.room-chat-typing')).toBeEmpty();
      await expect(guest.locator('.room-chat-panel')).toHaveCount(0);
      expect(await guest.evaluate(() => JSON.stringify([localStorage, sessionStorage]))).not.toContain('On the way');
      await expect.poll(probe).toEqual({ same: true, advanced: true, playing: true, signal: true, events: [] });
      await send(host, 'Stay for the next verse.');
      const original = guest.locator('.artist-release-card').filter({ hasText: live });
      const bookmark = original.locator('.favorite-action');
      await expect(bookmark).toHaveAccessibleName('Save ' + live + ' on this device');
      await setKeyboardHeight(guest);
      if (!change) {
        await button(guest, 'View listening options').tap();
        const details = guest.getByRole('dialog', { name: live });
        await expect(details).toContainText('Maya');
        await expect(details).toContainText('Listening terms not confirmed');
        await expect(details.getByRole('button', { name: 'Pause for me' })).toBeVisible();
        await details.getByRole('button', { name: 'Stay in room' }).tap();
        await expect.poll(probe).toEqual({ same: true, advanced: true, playing: true, signal: true, events: [] });
      } else await button(host, 'Next track').click();
      const savedTitle = change ? solo : live;
      const save = guest.locator('.player-dock .favorite-action');
      await expect(save).toHaveAccessibleName('Save ' + savedTitle + ' on this device');
      await save.click();
      await expect(save).toHaveAttribute('aria-pressed', 'true');
      await expect(host.locator('.player-track-heading .favorite-action')).toHaveAttribute('aria-pressed', 'false');
      expect(await guest.evaluate(() => JSON.parse(localStorage.getItem('dotify.favorites.v1') ?? '[]'))).toEqual([
        change ? 'e2e-room-public' : expect.stringContaining(':0xb0b0')
      ]);
      await expect(bookmark).toHaveAttribute('aria-pressed', String(!change));
      if (change) {
        await bookmark.tap();
        await expect(bookmark).toHaveAttribute('aria-pressed', 'true');
        await expect(save).toHaveAttribute('aria-pressed', 'true');
        expect(await guest.evaluate(() => JSON.parse(localStorage.getItem('dotify.favorites.v1') ?? '[]'))).toEqual([
          'e2e-room-public',
          expect.stringContaining(':0xb0b0')
        ]);
      }
      await expect(host.locator('.room-reaction-activity')).not.toContainText('Noé');
      await expect(guest.locator('.app-shell')).not.toHaveAttribute('data-composing');
      await guest.locator('.artist-profile-back').click();
      await expect(guest.locator('.player-stage')).toHaveCount(1);
      await expect(guest.locator('#room-panel-chat .room-chat-panel')).toHaveCount(1);
      await expect(guest.locator('.track-copy h2')).toHaveText(savedTitle);
      await expect(draft(guest)).toHaveValue('On the way\nto the sea');
      await expect(guest.locator('.room-chat-reply-draft')).toContainText('Maya');
      await expect(guest.locator('.room-chat-reply-draft')).toContainText(quoted);
      await expect(guest.locator('.room-chat-unread-divider')).toBeInViewport();
      await expect(guest.getByText('Stay for the next verse.', { exact: true })).toBeInViewport();
      if (!change) await expect.poll(probe).toEqual({ same: true, advanced: true, playing: true, signal: true, events: [] });
      await draft(guest).focus();
      await keyboard(guest, 430);
      await expect(button(guest, 'Send message')).toBeInViewport();
      await button(guest, 'Send message').tap();
      await expect(draft(guest)).toHaveValue('');
      await expect(host.locator('.room-chat-row').filter({ hasText: 'On the way' })).toHaveCount(1);
      await expect(host.locator('.room-chat-quote')).toContainText(quoted);
      await keyboard(guest);
      await button(guest, 'React heart').tap();
      await expect(host.locator('.room-reaction-activity')).toContainText('Noé');
      await expect.poll(() => host.evaluate(() => Reflect.get(window, 'arrivals'))).toBe(change ? 0 : 1);
      expect(await guest.evaluate(() => window.__DOTIFY_E2E_ROOM_JOIN__?.keyRequests)).toBe(0);
      expect(await guest.evaluate(() => Reflect.get(window, 'walletPrompts'))).toEqual([]);
      expect(requests).toEqual([]);
      if (!change) {
        await guest.setViewportSize({ width: 320, height: 568 });
        const history = guest.getByRole('log');
        await expect.poll(endDistance).toBeLessThanOrEqual(1);
        await history.hover();
        const reading = () => history.evaluate(el => Math.round(el.scrollTop));
        // A compositor may deliver the scroll one frame after the wheel.
        // Start at the live edge so a missed gesture would snap back there.
        const delayedHeight = await history.evaluate(el => {
          const height = `${el.clientHeight - 8}px`;
          el.addEventListener('scroll', () => el.style.setProperty('height', height), { capture: true, once: true });
          el.dispatchEvent(new WheelEvent('wheel', { deltaY: 72 - el.scrollTop, bubbles: true }));
          requestAnimationFrame(() => {
            el.scrollTop = 72;
          });
          return height;
        });
        await expect(history).toHaveCSS('height', delayedHeight);
        await expect.poll(reading).toBe(72);
        // Resize the log in the same frame as an actual scroll, before
        // React handles it. Returning from the artist restores the full size.
        const { from, height } = await history.evaluate(el => {
          const height = `${el.clientHeight - 12}px`;
          el.addEventListener('scroll', () => el.style.setProperty('height', height), { capture: true, once: true });
          return { from: el.scrollTop, height };
        });
        expect(from).toBeGreaterThan(45);
        await guest.mouse.wheel(0, 45 - from);
        await expect(history).toHaveCSS('height', height);
        await expect.poll(reading).toBe(45);
        await guest.locator('.player-artist-link').click();
        await send(host, 'And again.');
        await guest.locator('.artist-profile-back').click();
        await expect(guest.getByRole('button', { name: '1 new message' })).toBeVisible();
        await expect.poll(reading).toBe(45);
        await guest.getByRole('button', { name: '1 new message' }).click();
        const last = guest.locator('.room-chat-row').filter({ hasText: 'And again.' });
        await last.locator('.room-chat-action-trigger').tap();
        await button(guest, 'Reply to Maya').tap();
        const reply = 'We are\nstill\nhere.';
        await draft(guest).fill(reply);
        await keyboard(guest, 310);
        await expect.poll(() => button(guest, 'Send message').evaluate(el => el.getBoundingClientRect().bottom)).toBeLessThanOrEqual(310);
        expect((await history.boundingBox())!.height).toBeGreaterThanOrEqual(80);
        await draft(guest).blur();
        await keyboard(guest);
        await guest.context().setOffline(true);
        await expect(button(guest, 'Send message')).toBeDisabled({ timeout: 15000 });
        await guest.context().setOffline(false);
        await expect(button(guest, 'Send message')).toBeEnabled({ timeout: 15000 });
        await expect(draft(guest)).toHaveValue(reply);
        await expect(guest.locator('.room-chat-reply-draft')).toContainText('And again.');
        await expect(host.getByRole('log')).not.toContainText('We are');
        await expect(host.locator('.room-header-meta')).toContainText('2 here');
        expect(await host.evaluate(() => Reflect.get(window, 'arrivals'))).toBe(1);
      }
      await draft(guest).fill('Do not send this');
      await button(guest, 'Room menu').click();
      await button(guest, 'Leave this room').click();
      await button(guest, 'Leave room').click();
      await expect(guest.getByTestId('room-code')).toHaveCount(0);
      await joinFromMusic(guest, code);
      await expect(draft(guest)).toHaveValue('');
      await expect(guest.locator('.room-chat-reply-draft')).toHaveCount(0);
      await expect(host.getByRole('log')).not.toContainText('Do not send this');
    } finally {
      await guest.close();
      await host.close();
    }
  });
}
