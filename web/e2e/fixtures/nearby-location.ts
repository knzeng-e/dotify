import { test, type Page } from '@playwright/test';

// Grant only the simulated location on our fixture origin. A Chromium
// permission allowlist also denies unrelated defaults and can prevent a
// local WebRTC connection on machines with multiple network interfaces.
export async function grantFixtureLocation(page: Page) {
  const context = page.context();
  const origin = test.info().project.use.baseURL;
  if (!origin) throw new Error('The location fixture needs a test origin.');
  if (context.browser()?.browserType().name() !== 'chromium') {
    await context.grantPermissions(['geolocation'], { origin });
    return;
  }
  const cdp = await context.newCDPSession(page);
  // Chromium keeps this override for the lifetime of the CDP session.
  const {
    targetInfo: { browserContextId }
  } = await cdp.send('Target.getTargetInfo');
  if (!browserContextId) throw new Error('The location fixture needs an isolated browser context.');
  await cdp.send('Browser.setPermission', {
    browserContextId,
    permission: { name: 'geolocation' },
    setting: 'granted',
    origin
  });
}
