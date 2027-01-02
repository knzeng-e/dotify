import { expect, test, type Page } from '@playwright/test';

async function mount(page: Page, harness: 'mountPreparationRetry' | 'mountCatalogConfirmation' | 'mountArtistCredit') {
  await page.goto('/?e2eArtist=happy');
  await page.evaluate(async name => {
    const path = '/e2e/fixtures/publication-review.tsx';
    const fixtures = await import(/* @vite-ignore */ path);
    fixtures[name]();
  }, harness);
}

test('late artist credits respect edits, deliberate clearing and account switches', async ({ page }) => {
  await mount(page, 'mountArtistCredit');
  const field = page.getByRole('textbox', { name: 'Draft credit' });
  const suggestion = page.getByRole('button', { name: 'Receive catalog credit' });
  await expect(field).toHaveValue('');
  await suggestion.click();
  await expect(field).toHaveValue('Maya');
  await field.fill('Maya & Noé');
  await page.getByRole('button', { name: 'Switch to Li' }).click();
  await expect(field).toHaveValue('');
  await field.fill('My own credit');
  await field.clear();
  await suggestion.click();
  await expect(page.getByTestId('artist-profile')).toHaveText('Li');
  await expect(field).toHaveValue('');
  await page.getByRole('button', { name: 'Start another draft' }).click();
  await expect(field).toHaveValue('Li');
  await page.getByRole('button', { name: 'Disconnect artist fixture' }).click();
  await expect(field).toHaveValue('');
  await page.getByRole('button', { name: 'Switch to Maya' }).click();
  await expect(field).toHaveValue('Maya & Noé');
  await expect(page.getByTestId('artist-profile')).toHaveText('Maya');
});

test('a name typed before connecting follows only the first account and yields to an existing profile', async ({ page }) => {
  await mount(page, 'mountArtistCredit');
  const field = page.getByRole('textbox', { name: 'Profile name', exact: true });
  await page.getByRole('button', { name: 'Disconnect artist fixture' }).click();
  await field.fill('Tentative name');
  await page.getByRole('button', { name: 'Switch to Maya' }).click();
  await expect(field).toHaveValue('Tentative name');
  await page.getByRole('button', { name: 'Receive catalog credit' }).click();
  await expect(field).toHaveValue('Maya');
  await page.getByRole('button', { name: 'Disconnect artist fixture' }).click();
  await expect(field).toHaveValue('');
  await page.getByRole('button', { name: 'Switch to Li' }).click();
  await expect(field).toHaveValue('');
});

for (const change of ['draft', 'account'] as const) {
  test(`preparation retry revalidates the current ${change} after background edits`, async ({ page }) => {
    await mount(page, 'mountPreparationRetry');
    await page.getByRole('button', { name: 'Start fixture publication' }).click();
    await expect(page.getByRole('dialog', { name: 'Preparing your music' })).toBeVisible();
    await page.getByRole('button', { name: 'Close', exact: true }).click();
    await page.getByRole('button', { name: change === 'draft' ? 'Remove draft recipients' : 'Disconnect fixture account' }).click();
    await page.getByRole('button', { name: 'Fail fixture preparation' }).click();
    if (change === 'account') {
      // Do not show A's stale recovery action to a disconnected visitor.
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await expect(page.getByRole('button', { name: /View publication status|Retry preparation/ })).toHaveCount(0);
      await page.getByRole('button', { name: 'Start fixture publication' }).click();
    } else {
      await expect(page.getByRole('dialog', { name: 'Publication needs attention' })).toBeVisible();
      await page.getByRole('button', { name: 'Retry preparation', exact: true }).click();
    }
    await expect(page.getByRole('dialog', { name: change === 'draft' ? 'Payment split incomplete' : 'Account required' })).toBeVisible();
    await expect(page.getByTestId('fixture-status')).toHaveText(
      change === 'draft' ? 'Add at least 0.01% to the artist or another rights holder before publishing.' : 'Connect your account before publishing'
    );
    expect(await page.evaluate(() => window.__DOTIFY_E2E_ARTIST_PUBLISH__?.registerTrackTransactions ?? 0)).toBe(0);
  });
}

for (const change of ['Use artist B', 'Switch fixture network']) {
  test(`a pending proof is suspended on ${change} and resumes only for the original artist and network`, async ({ page }) => {
    await page.clock.install();
    await mount(page, 'mountCatalogConfirmation');
    const state = page.getByTestId('fixture-confirmation');
    const approve = page.getByRole('button', { name: 'Confirm fixture approval' });
    const minimized = page.getByRole('button', { name: /View publication status/ });
    await approve.click();
    await expect(state).toContainText('"reads":1,');
    await expect(state).toContainText('private-proof-artist-A');
    await page.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(minimized).toContainText('Publication approved');
    await page.getByRole('button', { name: change }).click();
    await expect(minimized).toHaveCount(0);
    await expect(approve).toBeEnabled();
    await expect(state).toContainText('"pending":false');
    await expect(state).not.toContainText('private-proof');
    await expect(state).not.toContainText('Publication approved');
    // A late, positive response must not complete a release under this identity.
    await page.getByRole('button', { name: 'Resolve catalog read' }).click();
    await page.getByRole('button', { name: 'Check fixture visibility' }).click();
    await page.clock.runFor(80_000);
    await expect(state).toContainText('"reads":1,');
    await expect(state).toContainText('"navigations":0');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.getByRole('button', { name: 'Use artist A' }).click();
    await expect(approve).toBeDisabled();
    await expect(state).toContainText('"reads":2,');
    await expect(state).toContainText('private-proof-artist-A');
    await expect(minimized).toContainText('Publication approved');
    await page.getByRole('button', { name: 'Resolve catalog read' }).click();
    await expect(minimized).toContainText('Track published');
    await expect(state).toContainText('"approvals":1');
    await expect(state).toContainText('"navigations":1');
    await page.getByRole('button', { name: change }).click();
    await expect(minimized).toHaveCount(0);
    await expect(state).not.toContainText('private-proof');
    await expect(state).not.toContainText('Track published');
  });
}

test('an approval that settles under another account remains private until the original artist returns', async ({ page }) => {
  await mount(page, 'mountCatalogConfirmation');
  const state = page.getByTestId('fixture-confirmation');
  const approve = page.getByRole('button', { name: 'Confirm fixture approval' });
  await page.getByRole('button', { name: 'Submit deferred approval' }).click();
  await expect(approve).toBeDisabled();
  await page.getByRole('button', { name: 'Use artist B' }).click();
  await expect(approve).toBeEnabled();
  await page.getByRole('button', { name: 'Settle deferred approval' }).click();
  await expect(state).toContainText('"approvals":1');
  await expect(state).toContainText('"pending":false');
  await expect(state).not.toContainText('Waiting for approval');
  await expect(state).not.toContainText('Publication approved');
  await expect(state).not.toContainText('private-proof');
  await expect(state).toContainText('"reads":0');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(approve).toBeEnabled();
  await page.getByRole('button', { name: 'Use artist A' }).click();
  await expect(page.getByRole('dialog', { name: 'Publication approved' })).toBeVisible();
  await expect(state).toContainText('private-proof-artist-A');
  await expect(state).toContainText('"reads":1,');
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await page.getByRole('button', { name: 'Resolve catalog read' }).click();
  await expect(state).toContainText('"navigations":1');
  await expect(state).toContainText('"approvals":1');
});

test('two artists can wait independently, with separate approvals and release credits', async ({ page }) => {
  await page.clock.install();
  await mount(page, 'mountCatalogConfirmation');
  const state = page.getByTestId('fixture-confirmation');
  const approve = page.getByRole('button', { name: 'Confirm fixture approval' });
  const minimize = page.getByRole('button', { name: 'Close', exact: true });
  const credit = page.getByRole('textbox', { name: 'Release credit' });
  await credit.fill('Maya’s draft');
  await approve.click();
  await minimize.click();
  await page.getByRole('button', { name: 'Use empty catalog responses' }).click();
  await page.getByRole('button', { name: 'Use artist B' }).click();
  await expect(credit).toHaveValue('');
  await credit.fill('Li’s draft');
  await approve.click();
  await minimize.click();
  await expect(state).toContainText('private-proof-artist-B');
  await page.getByRole('button', { name: 'Reveal shared catalog track' }).click();
  await page.clock.runFor(6_000);
  await expect(state).toContainText('"pending":true');
  await expect(state).toContainText('"navigations":0');
  await expect(credit).toHaveValue('Li’s draft');
  await page.getByRole('button', { name: 'Hold the next catalog read' }).click();
  await page.getByRole('button', { name: 'Use artist A' }).click();
  await expect(state).toContainText('"checking":true');
  await expect(credit).toHaveValue('Maya’s draft');
  await page.getByRole('button', { name: 'Resolve catalog read' }).click();
  await expect(state).toContainText('"pending":false');
  await expect(state).toContainText('"navigations":1');
  await expect(credit).toHaveValue('');
  await expect(page.getByRole('button', { name: 'View publication status: Track published' })).toBeVisible();
  await page.getByRole('button', { name: 'Use artist B' }).click();
  await expect(credit).toHaveValue('Li’s draft');
  await expect(state).toContainText('private-proof-artist-B');
  await expect(state).toContainText('"pending":true');
  await expect(state).toContainText('"approvals":2');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(state).toContainText('"checking":true');
  await page.getByRole('button', { name: 'Resolve both artists' }).click();
  await expect(state).toContainText('"pending":false');
  await expect(state).toContainText('"finished":2');
  await expect(state).toContainText('"approvals":2');
  await expect(credit).toHaveValue('');
});

test('returning during the original read waits for it and starts exactly one fresh read', async ({ page }) => {
  await mount(page, 'mountCatalogConfirmation');
  const state = page.getByTestId('fixture-confirmation');
  await page.getByRole('button', { name: 'Confirm fixture approval' }).click();
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await page.getByRole('button', { name: 'Use artist B' }).click();
  await page.getByRole('button', { name: 'Use artist A' }).click();
  await expect(state).toContainText('"reads":1,');
  await page.getByRole('button', { name: 'Resolve catalog read' }).click();
  await expect(state).toContainText('"reads":2,');
  await expect(state).toContainText('"pending":true');
  await page.getByRole('button', { name: 'Resolve catalog read' }).click();
  await expect(state).toContainText('"navigations":1');
  await expect(state).toContainText('"approvals":1');
});

for (const otherTask of ['payment', 'recovery'] as const) {
  test(`catalog confirmation preserves another ${otherTask} dialog and still reconciles`, async ({ page }) => {
    await mount(page, 'mountCatalogConfirmation');
    await page.getByRole('button', { name: `Confirm behind ${otherTask}` }).click();
    const dialog = page.getByRole('dialog', { name: otherTask === 'payment' ? 'Approve another payment' : 'Another task needs attention' });
    await expect(dialog).toBeVisible();
    await expect(page.getByTestId('fixture-confirmation')).toContainText('"reads":1');
    // Resolve through the browser rather than clicking behind the modal.
    await page.getByRole('button', { name: 'Resolve catalog read' }).evaluate(button => (button as HTMLButtonElement).click());
    await expect(page.getByTestId('fixture-confirmation')).toContainText('"pending":false');
    await expect(page.getByTestId('fixture-confirmation')).toContainText('"status":"Track published"');
    await expect(page.getByTestId('fixture-confirmation')).toContainText('"navigations":0');
    await expect(page.getByTestId('fixture-confirmation')).toContainText('"finished":1');
    await expect(dialog).toBeVisible();
    if (otherTask === 'recovery') {
      await page.getByRole('button', { name: 'Recover another task' }).click();
      await expect(page.getByTestId('fixture-confirmation')).toContainText('"recoveryClicks":1');
    }
  });
}

test('a minimized publication does not reopen over listening after a separate payment is minimized', async ({ page }) => {
  await mount(page, 'mountCatalogConfirmation');
  await page.getByRole('button', { name: 'Confirm fixture approval' }).click();
  const close = page.getByRole('button', { name: 'Close transaction feedback' });
  await close.click();
  await expect(page.getByRole('button', { name: /View publication status: Publication approved/ })).toBeVisible();
  await page.getByRole('button', { name: 'Open separate payment' }).click();
  await close.click();
  await expect(page.getByRole('button', { name: /View payment status: Another task/ })).toBeVisible();
  await page.getByRole('button', { name: 'Dismiss separate payment' }).click();
  await page.getByRole('button', { name: 'Resolve catalog read' }).click();
  await expect(page.getByRole('button', { name: /View publication status: Track published/ })).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('visibility checks are single-flight and cached browsing rows cannot finish a stopped observation', async ({ page }) => {
  await page.clock.install();
  await mount(page, 'mountCatalogConfirmation');
  await page.getByRole('button', { name: 'Confirm fixture approval', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Publication approved' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Check visibility', exact: true })).toBeDisabled();
  await expect(page.getByTestId('fixture-confirmation')).toContainText('"reads":1');
  await page.getByRole('button', { name: 'Check fixture visibility' }).evaluate(button => (button as HTMLButtonElement).click());
  await expect(page.getByTestId('fixture-confirmation')).toContainText('"reads":1');
  await page.getByRole('button', { name: 'Use empty catalog responses' }).evaluate(button => (button as HTMLButtonElement).click());
  await page.clock.runFor(10 * 60_000);
  await expect(page.getByTestId('fixture-confirmation')).toContainText('"reads":28');
  await expect(dialog.getByRole('heading', { name: 'Publication approved', exact: true })).toBeVisible();
  await expect(dialog).toContainText('taking longer to appear');
  await expect(dialog.getByRole('timer')).toContainText('Automatic checks paused');
  await expect(dialog.getByRole('button', { name: 'Check visibility', exact: true })).toBeEnabled();
  await page.clock.runFor(60_000);
  await expect(page.getByTestId('fixture-confirmation')).toContainText('"reads":28');
  await page.getByRole('button', { name: 'Reveal shared catalog track' }).evaluate(button => (button as HTMLButtonElement).click());
  await expect(page.getByTestId('browsing-results')).toHaveText('After the rain');
  await expect(page.getByTestId('fixture-confirmation')).toContainText('"pending":true');
  await expect(page.getByTestId('fixture-confirmation')).toContainText('"reads":28');
  await page.getByRole('button', { name: 'Hold the next catalog read' }).evaluate(button => (button as HTMLButtonElement).click());
  await dialog.getByRole('button', { name: 'Check visibility', exact: true }).click();
  await expect(page.getByTestId('fixture-confirmation')).toContainText('"reads":29');
  await page.getByRole('button', { name: 'Resolve catalog read' }).evaluate(button => (button as HTMLButtonElement).click());
  await expect(page.getByTestId('fixture-confirmation')).toContainText('"approvals":1');
  await expect(page.getByTestId('fixture-confirmation')).toContainText('"pending":false');
  await expect(page.getByTestId('fixture-confirmation')).toContainText('"navigations":1');
  await expect(page.getByRole('dialog')).toContainText('Track published');
});

test('an approved track waits for matching catalog details without another submission', async ({ page }) => {
  await page.clock.install();
  await mount(page, 'mountCatalogConfirmation');
  const state = page.getByTestId('fixture-confirmation');
  await page.getByRole('button', { name: 'Confirm fixture approval' }).click();
  const dialog = page.getByRole('dialog');
  for (const name of ['Resolve different metadata', 'Resolve ambiguous catalog read']) {
    await expect(state).toContainText('"checking":true');
    await page.getByRole('button', { name }).evaluate(button => (button as HTMLButtonElement).click());
    await expect(state).toContainText('"pending":true');
    await expect(state).toContainText('"finished":0');
    await expect(dialog).not.toContainText('Track published');
    await expect(dialog).not.toContainText('ipfs://other');
    await dialog.getByRole('button', { name: 'Check visibility', exact: true }).click();
  }
  await expect(state).toContainText('"reads":3');
  await page.getByRole('button', { name: 'Resolve catalog read' }).evaluate(button => (button as HTMLButtonElement).click());
  await expect(state).toContainText('"approvals":1');
  await expect(state).toContainText('"finished":1');
  await expect(dialog).toContainText('Track published');
});

test('the next catalog read waits for a visible page and catches up once after a long absence', async ({ page }) => {
  await page.clock.install();
  await mount(page, 'mountCatalogConfirmation');
  await page.getByRole('button', { name: 'Confirm fixture approval', exact: true }).click();
  await expect(page.getByTestId('fixture-confirmation')).toContainText('"reads":1');
  await page.getByRole('button', { name: 'Use empty catalog responses' }).evaluate(button => (button as HTMLButtonElement).click());
  await expect(page.getByRole('dialog').getByRole('timer')).toContainText('Next check in');
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.clock.fastForward(15 * 60_000);
  await expect(page.getByTestId('fixture-confirmation')).toContainText('"reads":1,');
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: false });
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('online'));
  });
  await expect(page.getByTestId('fixture-confirmation')).toContainText('"reads":2,');
  await expect(page.getByRole('dialog').getByRole('timer')).toContainText(/15:\d{2} since approval/);
  await page.clock.runFor(5500);
  await expect(page.getByTestId('fixture-confirmation')).toContainText('"reads":3,');
});

test('a deliberate check after a pause restarts automatic visibility reads without publishing', async ({ page }) => {
  await page.clock.install();
  await mount(page, 'mountCatalogConfirmation');
  await page.getByRole('button', { name: 'Confirm fixture approval', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Publication approved' });
  await expect(dialog).toBeVisible();
  await page.getByRole('button', { name: 'Use empty catalog responses' }).evaluate(button => (button as HTMLButtonElement).click());
  await expect(dialog.getByRole('timer')).toContainText('Next check in');
  await page.clock.runFor(10 * 60_000);
  await expect(dialog.getByRole('timer')).toContainText('Automatic checks paused');
  await dialog.getByRole('button', { name: 'Check visibility', exact: true }).click();
  await expect(page.getByTestId('fixture-confirmation')).toContainText('"reads":29,');
  await expect(dialog.getByRole('timer')).toContainText('Next check in');
  await page.clock.runFor(5500);
  await expect(page.getByTestId('fixture-confirmation')).toContainText('"reads":30,');
  expect(await page.evaluate(() => window.__DOTIFY_E2E_ARTIST_PUBLISH__?.registerTrackTransactions ?? 0)).toBe(0);
});
