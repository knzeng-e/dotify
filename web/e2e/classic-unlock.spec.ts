import { expect, test, type Page } from '@playwright/test';

type ClassicUnlockE2eState = {
  fullKeyRequests: number;
  deniedFullKeyRequests: number;
  paid: boolean;
  accessGranted: boolean;
  paymentAttempts?: number;
  completedKeyRequests?: number;
};

declare global {
  interface Window {
    __DOTIFY_E2E_CLASSIC_UNLOCK__?: ClassicUnlockE2eState;
  }
}

async function readClassicUnlockState(page: Page) {
  return page.evaluate(() => window.__DOTIFY_E2E_CLASSIC_UNLOCK__ as ClassicUnlockE2eState | undefined);
}

async function openClassicSupport(page: Page) {
  await page.getByRole('button', { name: 'Unlock listening', exact: true }).click();
  const dialog = page.getByTestId('access-warning');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText('Unlock listening', { exact: true })).toBeVisible();
  expect(await dialog.evaluate(element => element.scrollTop)).toBe(0);
  await expect(dialog).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(dialog.getByRole('button', { name: 'Not now', exact: true })).toBeFocused();
}

const E2E_NATIVE_PAYMENT_SYMBOL = 'PAS';

// The deterministic payment fixture still resolves the chain's currency through
// the real application path. Stub this external read so public RPC rate limits
// cannot turn an access/recovery test into a network-availability test.
test.beforeEach(async ({ page }) => {
  await page.route('https://eth-rpc-testnet.polkadot.io/**', async route => {
    const request = route.request().postDataJSON();
    if (request?.method !== 'eth_chainId') return route.continue();
    await route.fulfill({ json: { jsonrpc: '2.0', id: request.id, result: `0x${(420420417).toString(16)}` } });
  });
});

test('Classic track stays locked before payment and unlocks full playback after payment', async ({ page }) => {
  await page.goto('/');

  const trackCard = page.getByTestId('track-card');
  await expect(trackCard).toContainText('Deterministic Classic Unlock');
  await expect(trackCard).toContainText(`0.5 ${E2E_NATIVE_PAYMENT_SYMBOL}`);
  await expect(page.getByTestId('track-card-open')).toHaveAccessibleName(new RegExp(`0.5 ${E2E_NATIVE_PAYMENT_SYMBOL}`));

  await page.getByTestId('track-card-open').click();

  await expect(page.getByTestId('locked-player-state')).toContainText('Access needed to play');
  await expect(page.getByTestId('access-warning')).toHaveCount(0);
  await expect(page.locator('.solo-room-invite')).toHaveCount(0);
  await expect(page.locator('.player-lower-grid')).toBeHidden();
  await openClassicSupport(page);
  await expect(page.getByTestId('access-warning')).toContainText('Unlock listening');
  await expect(page.getByTestId('access-warning')).toContainText(`0.5 ${E2E_NATIVE_PAYMENT_SYMBOL}`);
  await expect(page.getByTestId('access-warning')).toContainText('Dotify Test Artist');
  await expect(page.getByTestId('access-warning')).toContainText('Nothing is sent until you confirm.');
  await expect(page.getByTestId('access-warning')).not.toContainText(/runtime|registry|chain|EVM/i);

  const beforePayment = await readClassicUnlockState(page);
  expect(beforePayment?.fullKeyRequests ?? 0).toBe(0);
  expect(beforePayment?.deniedFullKeyRequests ?? 0).toBe(0);

  await page.getByTestId('classic-unlock-button').click();

  await expect(page.getByTestId('unlock-transaction-status')).toContainText('Access verified');
  await expect(page.getByTestId('unlock-transaction-status')).toContainText('Amount');
  await expect(page.getByTestId('unlock-transaction-status')).toContainText(`0.5 ${E2E_NATIVE_PAYMENT_SYMBOL}`);
  await expect(page.getByTestId('unlock-transaction-status')).toContainText('Recipients');
  await expect(page.getByTestId('unlock-transaction-status')).toContainText('Settlement');
  await expect(page.getByTestId('full-playback-state')).toContainText('Full track opened');

  const afterPayment = await readClassicUnlockState(page);
  expect(afterPayment?.paid).toBe(true);
  expect(afterPayment?.accessGranted).toBe(true);
  expect(afterPayment?.fullKeyRequests ?? 0).toBeGreaterThanOrEqual(1);
  expect(afterPayment?.deniedFullKeyRequests ?? 0).toBe(0);
});

test('account loss during support hands off to one visible account dialog', async ({ page }) => {
  await page.goto('/?e2eClassic=account-loss');
  await page.getByTestId('track-card-open').click();
  await openClassicSupport(page);

  // Reproduce an account disappearing after the receipt was prepared but
  // before its confirmation action runs. Extension and Product host sessions
  // can both change asynchronously at this boundary.
  await page.locator('.wallet-pill-disconnect').evaluate(button => (button as HTMLButtonElement).click());
  await expect(page.locator('.status-pill.wallet-pill')).toContainText('Connect');

  await page.getByTestId('classic-unlock-button').click();

  await expect(page.getByTestId('access-warning')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Choose how to confirm' })).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(1);
  expect((await readClassicUnlockState(page))?.paymentAttempts ?? 0).toBe(0);
});

test('account loss while the payment intent resolves keeps recovery visible', async ({ page }) => {
  // Present a real fixture unit before the user agrees to pay. Only the
  // subsequent intent read should be pending when the account disconnects.
  await page.goto('/?e2eClassic=intent-account-loss');
  await expect(page.getByTestId('track-card')).toContainText('0.5 PAS');
  await page.getByTestId('track-card-open').click();
  await openClassicSupport(page);
  await expect(page.getByTestId('classic-unlock-button')).toContainText('0.5 PAS');
  await page.evaluate(async () => {
    // Constructing a client for a different endpoint evicts the cached chain
    // without making a request. The intent must resolve its real endpoint again.
    const path = '/src/shared/config/contracts.ts';
    const { getPublicClient } = await import(/* @vite-ignore */ path);
    getPublicClient(location.origin + '/unused-test-rpc');
  });
  await page.unroute('https://eth-rpc-testnet.polkadot.io/**');

  let markChainReadStarted: () => void;
  const chainReadStarted = new Promise<void>(resolve => {
    markChainReadStarted = resolve;
  });
  let releaseChainRead: () => void;
  const chainReadReleased = new Promise<void>(resolve => {
    releaseChainRead = resolve;
  });

  await page.route('https://eth-rpc-testnet.polkadot.io/**', async route => {
    const request = route.request().postDataJSON();
    if (request?.method !== 'eth_chainId') return route.continue();
    markChainReadStarted();
    await chainReadReleased;
    await route.fulfill({ json: { jsonrpc: '2.0', id: request.id, result: `0x${(420420417).toString(16)}` } });
  });

  await page.getByTestId('classic-unlock-button').click();
  await chainReadStarted;
  await page.locator('.wallet-pill-disconnect').evaluate(button => (button as HTMLButtonElement).click());
  releaseChainRead();

  await expect(page.getByRole('heading', { name: 'Choose how to confirm' })).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(1);
  expect((await readClassicUnlockState(page))?.paymentAttempts ?? 0).toBe(0);
});

test('Classic payment record remains visible when runtime read-back denies playable access', async ({ page }) => {
  await page.goto('/?e2eClassic=paid-without-access');

  const trackCard = page.getByTestId('track-card');
  await expect(trackCard).toContainText('Deterministic Classic Unlock');

  await page.getByTestId('track-card-open').click();
  await expect(page.getByTestId('locked-player-state')).toContainText('Access needed to play');

  await openClassicSupport(page);
  await page.getByTestId('classic-unlock-button').click();

  await expect(page.getByTestId('unlock-transaction-status')).toContainText('Listening access not verified');
  await expect(page.getByTestId('unlock-transaction-status')).toContainText('Check access again');
  await expect(page.getByTestId('unlock-transaction-status')).toContainText('Protected audio stays closed');
  await expect(page.getByTestId('unlock-transaction-status')).toContainText('Settlement');
  await expect(page.getByTestId('locked-player-state')).toContainText('Access needed to play');
  await expect(page.getByTestId('full-playback-state')).toHaveCount(0);

  const afterPayment = await readClassicUnlockState(page);
  expect(afterPayment?.paid).toBe(true);
  expect(afterPayment?.accessGranted).toBe(false);
  expect(afterPayment?.fullKeyRequests ?? 0).toBe(0);

  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await page.getByRole('button', { name: 'You' }).first().click();

  const supportedTracks = page.getByLabel('Tracks you paid for');
  await expect(page.getByRole('heading', { name: 'Tracks you paid for' })).toBeVisible();
  await expect(page.getByLabel('Music summary').locator('span')).toHaveText([/^1\s*paid track$/, /^1\s*artist$/]);
  await expect(supportedTracks.getByText('Deterministic Classic Unlock')).toBeVisible();
  await expect(supportedTracks.getByText('Dotify Test Artist', { exact: true })).toBeVisible();
  await expect(supportedTracks.getByText('Access not verified', { exact: true })).toBeVisible();
  await expect(supportedTracks.getByText('Unlocked', { exact: true })).toHaveCount(0);
  await expect(supportedTracks.locator('code')).toHaveCount(0);
  await expect(page.locator('.player-dock').getByRole('button', { name: 'Check access', exact: true })).toBeVisible();
  await expect(page.locator('.player-dock').getByRole('button', { name: 'Unlock', exact: true })).toHaveCount(0);

  const artist = page.getByLabel('Artists in your collection').getByRole('button', { name: /Dotify Test Artist/ });
  await artist.click();
  await expect(page.getByRole('heading', { name: 'Dotify Test Artist', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Back to collection' }).click();
  await expect(artist).toBeFocused();
  await supportedTracks.getByRole('button', { name: /Deterministic Classic Unlock/ }).click();
  const options = page.getByRole('dialog', { name: 'Deterministic Classic Unlock' });
  await expect(options).toContainText('Payment recorded · Access not verified');
  await options.getByRole('button', { name: 'Open in player' }).click();
  await expect(page.getByTestId('player-access-price')).toHaveText('Payment recorded');
  await expect(page.getByRole('button', { name: 'Unlock listening' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Check access again' }).click();
  await expect(page.getByTestId('locked-player-state')).toContainText('Access still unverified. No new payment sent.');
  await expect(page.getByTestId('full-playback-state')).toHaveCount(0);
  expect((await readClassicUnlockState(page))?.paymentAttempts).toBe(1);
  expect((await readClassicUnlockState(page))?.fullKeyRequests).toBe(0);

  await page.getByRole('button', { name: 'You', exact: true }).first().click();
  await expect(supportedTracks).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event('dotify:e2e:change-account')));
  await expect(page.locator('.status-pill.wallet-pill')).toContainText('E2E other account');
  await expect(supportedTracks).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Your collection' })).toContainText('Tracks you pay for will appear here');
});

test.describe('mobile Classic support receipt states', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test('mobile receipt shows confirmed support facts', async ({ page }) => {
    await page.goto('/');
    await page.getByTestId('track-card-open').click();
    await openClassicSupport(page);
    await page.getByTestId('classic-unlock-button').click();

    const receipt = page.getByTestId('unlock-transaction-status');
    await expect(receipt).toContainText('Access verified');
    await expect(receipt).toContainText(`0.5 ${E2E_NATIVE_PAYMENT_SYMBOL}`);
    await expect(receipt).toContainText('Recipients');
    await expect(receipt).toContainText('Settlement');
  });

  test('mobile receipt keeps included-but-unverified support closed', async ({ page }) => {
    await page.goto('/?e2eClassic=paid-without-access');
    await page.getByTestId('track-card-open').click();
    await openClassicSupport(page);
    await page.getByTestId('classic-unlock-button').click();

    const receipt = page.getByTestId('unlock-transaction-status');
    await expect(receipt).toContainText('Listening access not verified');
    await expect(receipt).toContainText('Protected audio stays closed');
    await expect(page.getByTestId('locked-player-state')).toContainText('Access needed to play');
    await receipt.getByRole('button', { name: 'Close', exact: true }).click();
    await page.getByRole('button', { name: 'Back to Music', exact: true }).click();
    const dock = page.locator('.player-dock');
    const access = dock.getByRole('button', { name: 'Check access', exact: true });
    await expect(access).toBeVisible();
    await expect(dock.getByRole('button', { name: 'Play', exact: true })).toHaveCount(0);
    await access.tap();
    await expect(page.getByRole('button', { name: 'Check access again', exact: true })).toBeVisible();
    expect((await readClassicUnlockState(page))?.paymentAttempts).toBe(1);
  });

  test('mobile Product funding failure stays plain and confirms that nothing was sent', async ({ page }) => {
    await page.goto('/?e2eClassic=funding-required');
    await page.getByTestId('track-card-open').click();
    await openClassicSupport(page);
    await page.getByTestId('classic-unlock-button').click();

    const receipt = page.getByTestId('unlock-transaction-status');
    await expect(receipt).toContainText(`Add ${E2E_NATIVE_PAYMENT_SYMBOL} to continue`);
    await expect(receipt).toContainText('could not cover the access price and network fee');
    await expect(receipt).toContainText('No payment was sent');
    await expect(receipt.locator('.modal-copy')).not.toContainText(/TransferFailed|Revive|dry-run|musicRoyPayAccess/i);
    await receipt.getByText('Technical details', { exact: true }).click();
    await expect(receipt.getByLabel('Technical transaction details')).toContainText('TransferFailed');
    await expect(receipt.getByRole('button', { name: 'Check access again' })).toHaveCount(0);
    await expect(page.getByTestId('locked-player-state')).toContainText('Access needed to play');
    expect((await readClassicUnlockState(page))?.paymentAttempts).toBe(1);
    expect((await readClassicUnlockState(page))?.paid).toBe(false);
  });
});

for (const width of [390, 1440]) {
  test(`support recovery at ${width}px checks access without a second payment`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/?e2eClassic=confirmation-delayed');
    await page.getByTestId('track-card-open').click();
    await openClassicSupport(page);
    await page.getByTestId('classic-unlock-button').click();
    const receipt = page.getByTestId('unlock-transaction-status');
    await expect(receipt).toContainText('Payment status needs checking');
    await expect(receipt).toContainText('Proof reference');
    await expect(page.getByTestId('full-playback-state')).toHaveCount(0);
    await page.screenshot({ path: testInfo.outputPath(`support-recovery-${width}.png`) });
    // Simulate a late chain read-back; the real coordinator must use only reads.
    await page.evaluate(() => {
      window.__DOTIFY_E2E_CLASSIC_UNLOCK__!.accessGranted = true;
    });
    await page.getByRole('button', { name: 'Check access again' }).click();
    await expect(receipt).toContainText('Access verified');
    await expect(page.getByTestId('full-playback-state')).toBeVisible();
    expect((await readClassicUnlockState(page))?.paymentAttempts).toBe(1);
    expect((await readClassicUnlockState(page))?.deniedFullKeyRequests).toBe(0);
  });
}

for (const width of [390, 1440]) {
  test(`pending support can be dismissed and reopened at ${width}px without canceling or resending`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/?e2eClassic=pending-dismiss');
    await page.getByTestId('track-card-open').click();
    await openClassicSupport(page);
    await page.getByTestId('classic-unlock-button').click();
    const receipt = page.getByTestId('unlock-transaction-status');
    await expect(receipt).toContainText('Confirming your access payment');
    await expect(receipt).toContainText('Closing this window does not cancel the payment');
    await expect(receipt.getByLabel('Transaction facts', { exact: true })).toContainText('0.51 PAS (estimated)');
    await expect(receipt.getByLabel('Transaction facts', { exact: true })).toContainText('2 PAS');
    await expect(receipt.getByLabel('Transaction facts', { exact: true })).not.toContainText(/Settlement|Runtime/);
    await page.screenshot({ path: testInfo.outputPath(`payment-pending-${width}.png`), animations: 'disabled' });
    await receipt.getByRole('button', { name: 'Close transaction feedback' }).click();
    await expect(receipt).toHaveCount(0);
    await page.getByRole('button', { name: /View payment status/ }).click();
    await expect(receipt).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(receipt).toHaveCount(0);
    await page.evaluate(() => window.dispatchEvent(new Event('dotify:e2e:confirm-payment')));
    await expect(page.getByRole('button', { name: 'View payment status: Access verified' })).toBeVisible();
    await expect(receipt).toHaveCount(0);
    await page.getByRole('button', { name: /View payment status/ }).click();
    await expect(receipt).toContainText('Access verified');
    expect((await readClassicUnlockState(page))?.paymentAttempts).toBe(1);
    await page.screenshot({ path: testInfo.outputPath(`payment-confirmed-${width}.png`), animations: 'disabled' });
  });
}

test('an uncertain payment survives closing the tab and is never automatically paid again', async ({ page, context }) => {
  await page.goto('/?e2eClassic=confirmation-delayed');
  await page.getByTestId('track-card-open').click();
  await openClassicSupport(page);
  await page.getByTestId('classic-unlock-button').click();
  await expect(page.getByTestId('unlock-transaction-status')).toContainText('Payment status needs checking');
  const next = await context.newPage();
  await next.route('https://eth-rpc-testnet.polkadot.io/**', async route => {
    const request = route.request().postDataJSON();
    if (request?.method !== 'eth_chainId') return route.continue();
    await route.fulfill({ json: { jsonrpc: '2.0', id: request.id, result: `0x${(420420417).toString(16)}` } });
  });
  await page.close();
  await next.goto('/?e2eClassic=confirmation-delayed');
  await next.getByTestId('track-card-open').click();
  await openClassicSupport(next);
  await next.getByTestId('classic-unlock-button').click();
  await expect(next.getByTestId('unlock-transaction-status')).toContainText('Payment status needs checking');
  expect((await readClassicUnlockState(next))?.paymentAttempts ?? 0).toBe(0);
});

test('a rejected support signature allows an explicit fresh attempt', async ({ page }) => {
  await page.goto('/?e2eClassic=reject-payment');
  await page.getByTestId('track-card-open').click();
  await openClassicSupport(page);
  await page.getByTestId('classic-unlock-button').click();
  await expect(page.getByTestId('unlock-transaction-status')).toContainText('Access payment canceled');
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await page.getByRole('button', { name: 'Unlock listening', exact: true }).click();
  await page.getByTestId('classic-unlock-button').click();
  await expect(page.getByTestId('unlock-transaction-status')).toContainText('Access verified');
  expect((await readClassicUnlockState(page))?.paymentAttempts).toBe(2);
});

test('an expired unsigned confirmation offers a direct retry without paying automatically', async ({ page }) => {
  await page.goto('/?e2eClassic=approval-expired');
  await page.getByTestId('track-card-open').click();
  await openClassicSupport(page);
  await page.getByTestId('classic-unlock-button').click();
  const receipt = page.getByTestId('unlock-transaction-status');
  await expect(receipt).toContainText('Confirmation request expired');
  await expect(receipt).toContainText('No payment was sent');
  await expect(receipt.getByRole('button', { name: 'Check access again' })).toHaveCount(0);
  expect((await readClassicUnlockState(page))?.paymentAttempts).toBe(1);
  expect((await readClassicUnlockState(page))?.fullKeyRequests).toBe(0);
  await receipt.getByRole('button', { name: 'Try payment again' }).click();
  await expect(receipt).toContainText('Access verified');
  await expect(page.getByTestId('full-playback-state')).toBeVisible();
  expect((await readClassicUnlockState(page))?.paymentAttempts).toBe(2);
});

// This checks the real catalog selection/access coordinator. The fixture's
// key/media adapter is deterministic; native/API transport is tested separately.
test('Bulletin reference without a direct URL reaches protected playback only after access passes', async ({ page }) => {
  await page.goto('/?e2eClassic=bulletin-source');
  await page.getByTestId('track-card-open').click();
  await expect(page.getByTestId('locked-player-state')).toContainText('Access needed to play');
  expect((await readClassicUnlockState(page))?.fullKeyRequests ?? 0).toBe(0);
  await openClassicSupport(page);
  await page.getByTestId('classic-unlock-button').click();
  await expect(page.getByTestId('unlock-transaction-status')).toContainText('Access verified');
  await expect.poll(async () => (await readClassicUnlockState(page))?.fullKeyRequests ?? 0).toBeGreaterThan(0);
  expect((await readClassicUnlockState(page))?.deniedFullKeyRequests).toBe(0);
  await expect(page.locator('audio').first()).toHaveAttribute('src', /^data:audio\/wav/);
});

async function openBulletinReceipt(page: Page, scenario: string) {
  await page.goto(`/?e2eClassic=${scenario}`);
  await page.getByTestId('track-card-open').click();
  await openClassicSupport(page);
  await page.getByTestId('classic-unlock-button').click();
  const receipt = page.getByTestId('unlock-transaction-status');
  await expect(receipt).toContainText('Access verified');
  return receipt;
}

async function unlockBulletinFixture(page: Page, scenario: string) {
  const receipt = await openBulletinReceipt(page, scenario);
  await receipt.getByRole('button', { name: 'Close', exact: true }).click();
}

test('a refused Bulletin key keeps the receipt and lets the listener retry playback without paying again', async ({ page }) => {
  const receipt = await openBulletinReceipt(page, 'bulletin-key-denied');
  await receipt.getByText('Technical details', { exact: true }).click();
  const proof = receipt.getByRole('link', { name: 'View proof' });
  await expect(proof).toHaveAttribute('href', /\/tx\/0x2{64}$/);
  await expect(receipt.getByRole('status')).toHaveText('Payment confirmed. Playback couldn’t start. You won’t need to pay again.', { timeout: 10_000 });
  await expect(receipt.getByLabel('Transaction facts', { exact: true })).toContainText('0.5 PAS');
  await expect(receipt.getByLabel('Technical transaction details')).toContainText('Settlement');
  await expect(proof).toHaveAttribute('href', /\/tx\/0x2{64}$/);
  expect((await readClassicUnlockState(page))?.fullKeyRequests).toBe(3);
  await expect(page.locator('audio[src]')).toHaveCount(0);
  await receipt.getByRole('button', { name: 'Close', exact: true }).click();
  const failure = page.getByTestId('playback-failure');
  await expect(failure).toHaveAttribute('data-kind', 'access-not-confirmed');
  // Restore only the synthetic key service. The real access check runs again.
  await page.evaluate(() => history.replaceState(history.state, '', '/?e2eClassic=bulletin-source'));
  await failure.getByRole('button', { name: 'Try again', exact: true }).click();
  await expect(page.locator('audio').first()).toHaveAttribute('src', /^data:audio\/wav/);
  await expect(failure).toHaveCount(0);
  await expect(receipt).toHaveCount(0);
  expect((await readClassicUnlockState(page))?.fullKeyRequests).toBe(4);
  expect((await readClassicUnlockState(page))?.paymentAttempts).toBe(1);
});

test('disconnect retires an opened protected Bulletin source', async ({ page }) => {
  await unlockBulletinFixture(page, 'bulletin-source');
  await expect(page.locator('audio').first()).toHaveAttribute('src', /^data:audio\/wav/);
  await page.getByRole('button', { name: 'Disconnect wallet', exact: true }).click();
  await expect(page.locator('.status-pill.wallet-pill')).toContainText('Connect');
  await expect(page.locator('audio[src]')).toHaveCount(0);
  await expect(page.getByTestId('playback-failure')).toHaveAttribute('data-kind', 'account-required');
  expect((await readClassicUnlockState(page))?.paymentAttempts).toBe(1);
});

test('a late Bulletin key cannot reopen audio after disconnect', async ({ page }) => {
  await unlockBulletinFixture(page, 'bulletin-key-pending');
  await expect.poll(async () => (await readClassicUnlockState(page))?.fullKeyRequests).toBe(1);
  await page.getByRole('button', { name: 'Disconnect wallet', exact: true }).click();
  await expect(page.locator('.status-pill.wallet-pill')).toContainText('Connect');
  await page.evaluate(() => window.dispatchEvent(new Event('dotify:e2e:release-key')));
  await expect.poll(async () => (await readClassicUnlockState(page))?.completedKeyRequests).toBe(1);
  await expect(page.getByTestId('playback-failure')).toHaveAttribute('data-kind', 'account-required');
  await expect(page.locator('audio[src]')).toHaveCount(0);
  expect((await readClassicUnlockState(page))?.fullKeyRequests).toBe(1);
});

test('switching accounts retires the old source without automatically paying or requesting another key', async ({ page }) => {
  await unlockBulletinFixture(page, 'bulletin-account-switch');
  await expect(page.locator('audio').first()).toHaveAttribute('src', /^data:audio\/wav/);
  const requests = (await readClassicUnlockState(page))?.fullKeyRequests;
  await page.evaluate(() => window.dispatchEvent(new Event('dotify:e2e:change-account')));
  await expect(page.locator('.status-pill.wallet-pill')).toContainText('E2E other account');
  await expect(page.locator('audio[src]')).toHaveCount(0);
  const failure = page.getByTestId('playback-failure');
  await expect(failure).toHaveAttribute('data-kind', 'account-changed');
  await failure.getByRole('button', { name: 'Try again', exact: true }).click();
  await expect(page.getByTestId('locked-player-state')).toContainText('Access needed to play');
  await expect(page.locator('audio[src]')).toHaveCount(0);
  expect((await readClassicUnlockState(page))?.paymentAttempts).toBe(1);
  expect((await readClassicUnlockState(page))?.fullKeyRequests).toBe(requests);
});

test('a wallet network change ends protected playback without an automatic retry', async ({ page }) => {
  await unlockBulletinFixture(page, 'bulletin-network-switch');
  await expect(page.locator('audio').first()).toHaveAttribute('src', /^data:audio\/wav/);
  const requests = (await readClassicUnlockState(page))?.fullKeyRequests;
  await page.evaluate(() => window.dispatchEvent(new Event('dotify:e2e:change-account')));
  await expect(page.getByTestId('playback-failure')).toHaveAttribute('data-kind', 'account-changed');
  await expect(page.locator('audio[src]')).toHaveCount(0);
  expect((await readClassicUnlockState(page))?.fullKeyRequests).toBe(requests);
});

test('profile-only updates preserve the authorized source', async ({ page }) => {
  await unlockBulletinFixture(page, 'bulletin-profile-refresh');
  await expect(page.locator('audio').first()).toHaveAttribute('src', /^data:audio\/wav/);
  await page.evaluate(() => window.dispatchEvent(new Event('dotify:e2e:change-account')));
  await expect(page.locator('.status-pill.wallet-pill')).toContainText('Updated profile label');
  await expect(page.locator('audio').first()).toHaveAttribute('src', /^data:audio\/wav/);
  await expect(page.getByTestId('playback-failure')).toHaveCount(0);
});

test('disconnect preserves a Free Bulletin source that needs no account', async ({ page }) => {
  await page.goto('/?e2eClassic=bulletin-free');
  await page.getByTestId('track-card-open').click();
  await expect(page.locator('audio').first()).toHaveAttribute('src', /^data:audio\/wav/);
  await page.getByRole('button', { name: 'Disconnect wallet', exact: true }).click();
  await expect(page.locator('.status-pill.wallet-pill')).toContainText('Connect');
  await expect(page.locator('audio').first()).toHaveAttribute('src', /^data:audio\/wav/);
  await expect(page.getByTestId('playback-failure')).toHaveCount(0);
  expect((await readClassicUnlockState(page))?.paymentAttempts ?? 0).toBe(0);
});

test('reconnecting needs an explicit access recheck and never repeats payment', async ({ page }) => {
  await unlockBulletinFixture(page, 'bulletin-source');
  await expect(page.locator('audio').first()).toHaveAttribute('src', /^data:audio\/wav/);
  await page.getByRole('button', { name: 'Disconnect wallet', exact: true }).click();
  const failure = page.getByTestId('playback-failure');
  await expect(failure).toHaveAttribute('data-kind', 'account-required');
  await failure.getByRole('button', { name: 'Try again', exact: true }).click();
  await page.getByRole('button', { name: /Use browser wallet/ }).click();
  await expect(failure).toHaveAttribute('data-kind', 'account-changed');
  await expect(page.locator('audio[src]')).toHaveCount(0);
  expect((await readClassicUnlockState(page))?.fullKeyRequests).toBe(1);
  await failure.getByRole('button', { name: 'Try again', exact: true }).click();
  await expect(page.locator('audio').first()).toHaveAttribute('src', /^data:audio\/wav/);
  await expect(failure).toHaveCount(0);
  expect((await readClassicUnlockState(page))?.paymentAttempts).toBe(1);
  expect((await readClassicUnlockState(page))?.fullKeyRequests).toBe(2);
});

test('a different current price closes the previous quote without approval or a key', async ({ page }) => {
  await page.goto('/?e2eClassic=changed-price');
  await page.getByTestId('track-card-open').click();
  await openClassicSupport(page);
  await expect(page.getByTestId('access-warning')).toContainText(`0.5 ${E2E_NATIVE_PAYMENT_SYMBOL}`);
  await page.getByTestId('classic-unlock-button').click();
  await expect(page.getByRole('dialog')).toContainText('No payment was sent');
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(page.getByTestId('player-access-price')).toHaveText(`4.21 ${E2E_NATIVE_PAYMENT_SYMBOL}`);
  const state = await readClassicUnlockState(page);
  expect(state?.paymentAttempts ?? 0).toBe(0);
  expect(state?.fullKeyRequests ?? 0).toBe(0);
});
