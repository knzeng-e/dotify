import { expect, test, type Page } from '@playwright/test';
import { encodeAbiParameters, encodeEventTopics, pad, parseAbiItem, toEventSelector, toFunctionSelector, toHex, zeroAddress, zeroHash } from 'viem';

import { musicRoyaltiesAbi } from '../src/generated/contracts/musicRoyalties';
import { changeLanguage } from './fixtures/change-language';

const account = '0x000000000000000000000000000000000000a711';
const runtime = '0x000000000000000000000000000000000000a712';
const collaborator = '0x000000000000000000000000000000000000b711';
const hash = `0x${'ab'.repeat(32)}` as const;
const paidTopic = toEventSelector(
  parseAbiItem('event MusicRoyRoyaltyPaid(bytes32 indexed contentHash, address indexed listener, address indexed recipient, uint256 amount)')
);

async function openStudio(
  page: Page,
  options: { collaboratorOnly?: boolean; nativeSupport?: boolean; supportUnavailable?: boolean; nativeRoyalty?: boolean; claimedWithoutEvent?: boolean } = {}
) {
  const control = {
    failed: false,
    payments: 1,
    queries: 0,
    claimableQueried: 0,
    contributionReads: 0,
    nativeFailed: false,
    royaltyAvailable: options.nativeRoyalty ?? false
  };
  await page.route('**/*', async route => {
    if (route.request().resourceType() === 'image' && route.request().url().includes('QmYtt')) {
      return route.fulfill({ path: 'e2e/fixtures/artist-cover.svg', contentType: 'image/svg+xml' });
    }
    if (route.request().url().includes('/api/royalties/history')) {
      const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type' };
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
      if (control.nativeFailed) return route.fulfill({ status: 503, headers, json: { error: 'Native history unavailable' } });
      return route.fulfill({ headers, json: control.royaltyAvailable ? nativeRoyaltyFixture() : { ...nativeHistoryFixture(), receipts: [] } });
    }
    if (route.request().url().includes('/api/contributions/history')) {
      const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type' };
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
      if (control.nativeFailed) return route.fulfill({ status: 503, headers, json: { error: 'Native history unavailable' } });
      control.contributionReads++;
      return route.fulfill({ headers, json: nativeHistoryFixture(!options.claimedWithoutEvent) });
    }
    if (route.request().method() !== 'POST') return route.continue();
    let body;
    try {
      body = route.request().postDataJSON();
    } catch {
      return route.continue();
    }
    if (!body?.jsonrpc) return route.continue();
    if (body.method === 'eth_call') {
      const selector = body.params[0].data?.slice(0, 10);
      if (selector === toFunctionSelector('musicRoyClaimable(address)')) control.claimableQueried++;
    }
    let result: unknown = '0x';
    if (body.method === 'eth_chainId') result = toHex(420420417);
    else if (body.method === 'eth_call')
      result =
        body.params[0].to?.toLowerCase() === '0x0000000000000000000000000000000000000900'
          ? encodeAbiParameters([{ type: 'bytes' }], [(account + 'ee'.repeat(12)) as `0x${string}`])
          : encodeAbiParameters([{ type: 'uint256' }], [0n]);
    else if (body.method === 'eth_getCode') result = '0x01';
    else if (body.method === 'eth_getLogs') {
      control.queries++;
      if (control.failed) return route.fulfill({ json: { jsonrpc: '2.0', id: body.id, error: { code: -32603, message: 'History unavailable' } } });
      result =
        body.params[0].topics[0] === paidTopic
          ? Array.from({ length: control.payments }, (_, index) =>
              [account, collaborator].map((recipient, split) => ({
                address: runtime,
                blockHash: `0x${'de'.repeat(32)}`,
                blockNumber: toHex(100 + index),
                transactionHash: `0x${String(index + 1).padStart(64, '0')}`,
                transactionIndex: '0x0',
                logIndex: toHex(split),
                removed: false,
                topics: [paidTopic, hash, pad(collaborator), pad(recipient)],
                data: encodeAbiParameters([{ type: 'uint256' }], [split === 0 ? 1764000000000000000n : 2436000000000000000n])
              }))
            ).flat()
          : [];
    } else if (body.method === 'eth_getBlockByNumber')
      result = { number: body.params[0], hash: `0x${'de'.repeat(32)}`, timestamp: toHex(1790798400), transactions: [] };
    return route.fulfill({ json: { jsonrpc: '2.0', id: body.id, result } });
  });
  await page.addInitScript(
    ({ account, runtime, hash, collaborator, collaboratorOnly }) => {
      const titles = ['Street scriptures', 'Mon cerveau', 'Odzambogha'];
      const tracks = titles.map((title, index) => ({
        id: `${runtime}:${index === 0 ? hash : `0x${String(index).repeat(64)}`}`,
        hash: index === 0 ? hash : `0x${String(index).repeat(64)}`,
        source: 'artist',
        artistAddress: collaboratorOnly ? collaborator : account,
        artist: 'Lord Ekomy Ndong',
        title,
        zone: 'Gabon',
        imageRef: 'ipfs://QmYttHXoEPnTVNXiqTxjJi6ZTKin8DXF4FnQjGE1yHMQQw',
        audioRef: '',
        priceDot: '4.2',
        description: 'An independent release from Gabon.',
        bulletinRef: '',
        metadataRef: '',
        royaltyBps: 10000,
        durationLabel: '3:12',
        accessMode: 'classic',
        active: true,
        royaltySplits: [{ recipient: account, bps: 4200, label: 'Artist' }],
        personhoodLevel: 'DIM1',
        encrypted: true,
        registeredAtBlock: 2
      }));
      localStorage.setItem('dotify:e2e:artist-publish', JSON.stringify({ runtimeCreated: !collaboratorOnly, tracks }));
      localStorage.setItem(`dotify:artist-name:${account}`, 'Lord Ekomy Ndong');
    },
    { account, runtime, hash, collaborator, collaboratorOnly: options.collaboratorOnly ?? false }
  );
  await page.goto(
    `/artists?e2eArtist=happy${options.nativeSupport ? '&e2eNativeHistory=on' : ''}${options.supportUnavailable ? '&e2eGift=history-error' : ''}`
  );
  await expect(page.getByRole('tab', { name: 'Overview', exact: true })).toBeVisible();
  return control;
}

// The simulated internal RPC error triggers two retries after 1 s and 2 s.
// Allow the browser to process the final response and render the status under load.
const historyFailureTimeout = 12_000;

test('Studio tabs and the connected wallet stay legible at large text sizes', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openStudio(page);
  for (const language of ['en', 'fr'] as const) {
    await changeLanguage(page, language);
    for (const [width, zoom] of [[390, 150], [320, 200]]) {
      await page.setViewportSize({ width, height: 768 });
      await page.evaluate(size => (document.documentElement.style.fontSize = size + '%'), zoom);
      await page.evaluate(() => document.fonts.ready);
      const tabs = page.locator('.console-tabs');
      await expect(tabs.getByRole('tab')).toHaveCount(4);
      expect(await tabs.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
      const wallet = page.locator('.wallet-pill-open');
      await expect(wallet).toHaveAccessibleName(/.+/);
      await wallet.click();
      const dialog = page.locator('.wallet-modal');
      await expect(dialog.locator('.modal-close')).toBeInViewport({ ratio: 0.99 });
      const name = dialog.locator('.wallet-identity strong');
      await expect(name).toBeVisible();
      expect(await name.evaluate(el => el.clientWidth / parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThan(5);
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
    }
  }
});

test('overview loads real event-shaped earnings, refreshes automatically, and preserves last amounts on failure', async ({ page }) => {
  // This scenario also waits for the 15 s automatic refresh before inducing the failure.
  test.setTimeout(45_000);
  const control = await openStudio(page);
  const summary = page.getByRole('region', { name: 'All earnings' });
  await expect(summary).toContainText('4.2 PAS');
  await expect(summary).toContainText('1.764 PAS');
  control.payments = 2;
  await expect(summary).toContainText('8.4 PAS', { timeout: 22000 });
  await expect(summary).toContainText('3.528 PAS');
  control.failed = true;
  await page.getByRole('button', { name: 'Refresh all earnings' }).click();
  await expect(summary.getByRole('status')).toHaveText('Update delayed', { timeout: historyFailureTimeout });
  await expect(summary.locator('[data-metric=generated]')).toContainText('8.4 PAS');
  await expect(summary.locator('[data-metric=received]')).toContainText('3.528 PAS');
  await page.getByRole('tab', { name: 'Earnings', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'By track' })).toBeVisible();
  await expect(page.locator('.earnings-release-row').first()).toContainText('2 payments');
});

test('unavailable history is never displayed as zero earned', async ({ page }) => {
  const control = await openStudio(page);
  control.failed = true;
  await page.reload();
  const summary = page.getByRole('region', { name: 'All earnings' });
  await expect(summary.getByRole('status')).toHaveText('History unavailable', { timeout: historyFailureTimeout });
  await expect(summary.locator('[data-metric=generated]')).toContainText('Unavailable');
  await expect(summary.locator('[data-metric=generated]')).not.toContainText('0 PAS');
  await expect(page.locator('.earnings-release-amount')).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Recent receipts' })).toHaveCount(0);
  await page.getByRole('tab', { name: 'Tracks', exact: true }).click();
  await page.getByRole('tab', { name: /Street scriptures/i }).click();
  await expect(page.locator('.release-earnings-status')).toContainText('Earnings for this track are unavailable.');
  await expect(page.locator('.release-earnings-totals')).toHaveCount(0);
  control.failed = false;
  await page.getByRole('button', { name: 'Refresh earnings', exact: true }).click();
  await expect(page.locator('.release-earnings-totals')).toContainText('1.764 PAS');
  await expect(page.locator('.release-earnings-status')).toHaveCount(0);
});

test('changing the selected release resets its private worksheet and availability controls together', async ({ page }) => {
  const collisions: string[] = [];
  page.on('console', message => {
    if (message.text().includes('two children with the same key')) collisions.push(message.text());
  });
  await openStudio(page);
  await page.getByRole('tab', { name: 'Rights & support' }).click();
  await page.getByRole('tab', { name: /Street scriptures/i }).click();
  const availability = page.locator('details.release-availability');
  await availability.locator('summary').click();
  await expect(availability).toHaveJSProperty('open', true);
  const sheet = page.getByRole('region', { name: 'Private rights worksheet' });
  await sheet.getByRole('button', { name: 'Prepare worksheet' }).click();
  await sheet.getByLabel('Writers and composers').fill('First release only');
  await page.getByRole('tab', { name: /Mon cerveau/i }).click();
  await expect(availability).toHaveCount(1);
  await expect(availability).toHaveJSProperty('open', false);
  await expect(sheet).toHaveCount(1);
  await sheet.getByRole('button', { name: 'Prepare worksheet' }).click();
  await expect(sheet.getByLabel('Writers and composers')).toHaveValue('');
  expect(collisions).toEqual([]);
});

async function addContributionSources(page: Page) {
  await page.getByRole('tab', { name: 'Earnings', exact: true }).click();
  await expect(page.getByRole('region', { name: 'All earnings' })).toContainText('4.2 PAS');
  await page.evaluate(
    ({ account, runtime, hash, collaborator }) => {
      const state = Reflect.get(window, '__DOTIFY_E2E_DONATION__');
      const zero = `0x${'0'.repeat(64)}`;
      const base = { runtime, sender: collaborator, host: collaborator, room: zero, campaign: zero, timestamp: Date.now(), transactionHash: hash };
      state.receipts = [
        {
          ...base,
          id: hash,
          contentHash: zero,
          amount: 1000000000000000000n,
          shares: [
            { recipient: account, amount: 400000000000000000n, paid: true, claimed: false, role: 0 },
            { recipient: collaborator, amount: 600000000000000000n, paid: true, claimed: false, role: 0 }
          ]
        },
        {
          ...base,
          id: zero,
          contentHash: hash,
          amount: 2000000000000000000n,
          shares: [
            { recipient: account, amount: 500000000000000000n, paid: false, claimed: false, role: 0 },
            { recipient: collaborator, amount: 1500000000000000000n, paid: true, claimed: false, role: 1 }
          ]
        }
      ];
    },
    { account, runtime, hash, collaborator }
  );
  await page.getByRole('button', { name: 'Refresh all earnings' }).click();
  await expect(page.getByRole('region', { name: 'All earnings' }).locator('.earnings-totals')).toContainText('7.2 PAS');
}

test('earnings leads with all sources, distinguishes shares and keeps its summary across detail tabs', async ({ page }) => {
  await openStudio(page);
  await addContributionSources(page);
  const summary = page.getByRole('region', { name: 'All earnings' });
  await expect(summary.locator('[data-metric=generated]')).toContainText('7.2 PAS');
  await expect(summary.locator('[data-metric=received]')).toContainText('2.164 PAS');
  await expect(summary.locator('[data-metric=claimable]')).toContainText('0.5 PAS');
  await expect(page.getByRole('tabpanel', { name: 'Listening payments', exact: true })).toBeVisible();
  await expect(page.locator('.contribution-history')).toHaveCount(0);
  const reviewGifts = summary.getByRole('button', { name: 'Review gifts & tips' });
  await reviewGifts.click();
  await expect(page.getByRole('tab', { name: 'Gifts & tips', exact: true })).toBeFocused();
  const pending = page.locator('.contribution-entry summary').filter({ hasText: 'Your share · 0.5 PAS to claim' });
  await pending.click();
  await expect(page.getByRole('button', { name: 'Claim your share · 0.5 PAS' })).toBeVisible();
  expect(await page.evaluate(() => Reflect.get(window, '__DOTIFY_E2E_DONATION__').sends)).toBe(0);
  const listening = page.getByRole('tab', { name: 'Listening payments', exact: true });
  await listening.click();
  await listening.press('ArrowRight');
  await expect(page.getByRole('tab', { name: 'Gifts & tips', exact: true })).toBeFocused();
  await expect(page.locator('.contribution-history')).toBeVisible();
  await expect(summary).toContainText('7.2 PAS');
  expect((await summary.boundingBox())!.y).toBeLessThan((await page.locator('.earnings-detail').boundingBox())!.y);
  await page.evaluate(() => {
    Reflect.get(window, '__DOTIFY_E2E_DONATION__').receipts[1].shares[0].claimed = true;
  });
  await page.getByRole('button', { name: 'Refresh all earnings' }).click();
  await expect(summary.locator('[data-metric=received]')).toContainText('2.664 PAS');
  await expect(summary.locator('[data-metric=claimable]')).toContainText('0 PAS');
  await expect(reviewGifts).toHaveCount(0);
  await expect(pending).toHaveCount(0);
  await expect(summary.locator('[data-metric=generated]')).toContainText('7.2 PAS');
  await page.evaluate(() => {
    Reflect.get(window, '__DOTIFY_E2E_DONATION__').historyError = 'Receipt source unavailable';
  });
  await page.getByRole('button', { name: 'Refresh all earnings' }).click();
  await expect(summary.getByRole('status')).toContainText('Update delayed');
  await expect(summary.locator('[data-metric=generated]')).toContainText('7.2 PAS');
});

test('an unavailable contribution source does not become a misleading global zero', async ({ page }) => {
  await openStudio(page, { supportUnavailable: true });
  const summary = page.getByRole('region', { name: 'All earnings' });
  await expect(summary.getByRole('status')).toContainText('History unavailable');
  await expect(summary.locator('[data-metric=generated]')).toContainText('Unavailable');
  await expect(summary.locator('[data-source="listening"]')).toContainText('4.2 PAS');
  await expect(summary.locator('[data-source="gifts"]')).not.toContainText('0 PAS');
});

test('a collaborator without a runtime can create an artist profile without losing earnings', async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openStudio(page, { collaboratorOnly: true });
  await expect(page.getByRole('region', { name: 'All earnings' })).toContainText('1.764 PAS');
  await expect(page.getByRole('heading', { name: 'Create your artist space' })).toBeVisible();
  const createProfile = page.getByRole('button', { name: 'Create artist profile' });
  await expect(createProfile).toBeDisabled();
  await page.screenshot({ path: info.outputPath('collaborator-profile-390.png'), fullPage: true, animations: 'disabled' });
  const consent = page.getByRole('checkbox', { name: /shared listening.*people who join their rooms/i });
  await expect(consent).not.toBeChecked();
  await consent.check();
  await expect(createProfile).toBeEnabled();
  await createProfile.click();
  await expect(page.getByRole('dialog')).toContainText('Artist registered');
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Publish a track' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'All earnings' })).toContainText('1.764 PAS');
});

for (const width of [320, 390, 430, 1440]) {
  test(`artist earnings and works are readable at ${width}px`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 900 });
    await openStudio(page);
    await expect(page.getByRole('region', { name: 'All earnings' })).toContainText('4.2 PAS');
    const credit = page.locator('.studio-id h1');
    await expect(credit).toHaveText('Lord Ekomy Ndong');
    await page.evaluate(() => document.fonts.ready);
    if (width <= 430) expect((await credit.boundingBox())!.width).toBeGreaterThan(140);
    const headerFits = () =>
      page.locator('.studio-head').evaluate(header => {
        const title = header.querySelector('h1')!;
        const publish = header.querySelector<HTMLButtonElement>('.studio-publish')!;
        const name = title.getBoundingClientRect();
        const action = publish.getBoundingClientRect();
        return (
          (action.left >= name.right || action.top >= name.bottom) && [title, publish, header].every(element => element.scrollWidth <= element.clientWidth + 1)
        );
      });
    expect(await headerFits()).toBe(true);
    for (const tab of ['Overview', 'Tracks', 'Earnings', 'Rights & support']) {
      await page.getByRole('tab', { name: tab, exact: true }).click();
      if (tab === 'Earnings') await addContributionSources(page);
      await expect(page.locator('.studio-portrait img')).toHaveAttribute('data-cover-loaded', 'true');
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.screenshot({ path: info.outputPath(`studio-${tab}-${width}.png`), fullPage: true, animations: 'disabled' });
      if (tab === 'Earnings') {
        await page.getByRole('tab', { name: 'Gifts & tips', exact: true }).click();
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        await page.screenshot({ path: info.outputPath(`studio-contributions-${width}.png`), fullPage: true, animations: 'disabled' });
      }
    }
    await page.getByRole('tab', { name: 'Tracks', exact: true }).click();
    await page.getByRole('searchbox', { name: 'Search tracks' }).fill('cerveau');
    await expect(page.getByRole('tablist', { name: 'Published tracks' }).getByRole('tab')).toHaveCount(1);
    await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
    expect(await headerFits()).toBe(true);
    await page.screenshot({ path: info.outputPath(`studio-enlarged-${width}.png`), fullPage: true, animations: 'disabled' });
    const overflow = await page.locator('*').evaluateAll(elements =>
      elements
        .filter(element => element.getBoundingClientRect().right > innerWidth || element.scrollWidth > element.clientWidth + 1)
        .map(element => ({
          tag: element.tagName,
          class: element.className,
          width: element.clientWidth,
          scroll: element.scrollWidth,
          text: element.textContent?.slice(0, 60)
        }))
    );
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), JSON.stringify(overflow)).toBe(true);
  });
}

function nativeHistoryFixture(paid = true) {
  const transactionHash = `0x${'fe'.repeat(32)}` as const;
  const id = `0x${'cd'.repeat(32)}` as const;
  const contentHash = `0x${'1'.repeat(64)}` as const;
  return {
    genesisHash: '0xd6eec26135305a8ad257a20d003357284c8aa03d0bdb2b357ab0a22371e11ef2',
    chainId: 420420417,
    coverage: 'verified-receipts',
    updatedAt: new Date().toISOString(),
    nextOffset: null,
    receipts: [
      {
        hash: transactionHash,
        block: { number: 123, hash: zeroHash },
        genesisHash: '0xd6eec26135305a8ad257a20d003357284c8aa03d0bdb2b357ab0a22371e11ef2',
        status: 'success',
        logs: [
          {
            address: runtime,
            transactionHash,
            logIndex: 1,
            topics: encodeEventTopics({ abi: musicRoyaltiesAbi, eventName: 'ContributionReceived', args: { id, contentHash, sender: collaborator } }),
            data: encodeAbiParameters(
              [{ type: 'uint256' }, { type: 'address' }, { type: 'bytes32' }, { type: 'bytes32' }, { type: 'bytes32' }, { type: 'uint64' }],
              [4200000000000000000n, zeroAddress, zeroHash, zeroHash, zeroHash, BigInt(Math.floor(Date.now() / 1000))]
            )
          },
          {
            address: runtime,
            transactionHash,
            logIndex: 2,
            topics: encodeEventTopics({ abi: musicRoyaltiesAbi, eventName: 'ContributionShare', args: { id, recipient: account } }),
            data: encodeAbiParameters([{ type: 'uint256' }, { type: 'uint8' }, { type: 'bool' }], [4200000000000000000n, 0, paid])
          }
        ]
      }
    ]
  };
}
for (const width of [390, 1440]) {
  test(`artist dashboard receives a Product tip on a fresh device at ${width}px`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 940 });
    const control = await openStudio(page, { nativeSupport: true });
    const summary = page.getByRole('region', { name: 'All earnings' });
    await expect(summary.locator('[data-metric=received]')).toContainText('5.964 PAS');
    await expect(summary.locator('[data-metric=generated]')).toContainText('8.4 PAS');
    await expect(page.getByRole('region', { name: 'Recent activity' })).toContainText('Mon cerveau');
    const nativeReceipt = page.getByRole('link', { name: 'Tip · Mon cerveau · View receipt' });
    await expect(nativeReceipt).toHaveAttribute('href', /assethub-paseo.subscan.io/);
    await expect(page.locator('.studio-works .earnings-release-row').filter({ hasText: 'Mon cerveau' })).toContainText('4.2 PAS');
    expect(await page.evaluate(() => Object.keys(localStorage).some(key => key.startsWith('dotify.contribution.v1:')))).toBe(false);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await expect(page.locator('.studio-portrait img')).toHaveAttribute('data-cover-loaded', 'true');
    await page.screenshot({ path: info.outputPath(`dashboard-native-${width}.png`), fullPage: true, animations: 'disabled' });
    if (width === 390) {
      const tipBox = await nativeReceipt.boundingBox();
      const catalogBox = await page.getByRole('heading', { name: 'Music you own' }).boundingBox();
      expect(tipBox!.y).toBeLessThan(catalogBox!.y);
      await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.addStyleTag({ content: 'html { font-size: 100% !important; }' });
    }
    await page.getByRole('tab', { name: 'Earnings', exact: true }).click();
    await expect(summary.locator('[data-metric=received]')).toContainText('5.964 PAS');
    await page.getByRole('tab', { name: 'Gifts & tips', exact: true }).click();
    await expect(page.locator('.contribution-history')).toContainText('Mon cerveau');
    control.nativeFailed = true;
    await page.getByRole('button', { name: 'Refresh all earnings' }).click();
    await expect(summary).toContainText('Update delayed');
    await expect(summary.locator('[data-metric=received]')).toContainText('5.964 PAS');
    await page.reload();
    await expect(summary).toContainText('History unavailable');
    await expect(summary.locator('[data-metric=received]')).toContainText('Unavailable');
  });
}

function nativeRoyaltyFixture() {
  const history = nativeHistoryFixture();
  const purchaseHash = `0x${'a1'.repeat(32)}` as const;
  const claimHash = `0x${'a2'.repeat(32)}` as const;
  const claimable = {
    address: runtime,
    transactionHash: purchaseHash,
    logIndex: 1,
    topics: encodeEventTopics({
      abi: musicRoyaltiesAbi,
      eventName: 'MusicRoyRoyaltyClaimable',
      args: { contentHash: hash, listener: collaborator, recipient: account }
    }),
    data: encodeAbiParameters([{ type: 'uint256' }, { type: 'uint256' }], [300000000000000000n, 300000000000000000n])
  };
  const access = {
    address: runtime,
    transactionHash: purchaseHash,
    logIndex: 2,
    topics: encodeEventTopics({ abi: musicRoyaltiesAbi, eventName: 'MusicRoyAccessPaid', args: { contentHash: hash, listener: collaborator } }),
    data: encodeAbiParameters([{ type: 'uint256' }], [300000000000000000n])
  };
  const claim = {
    address: runtime,
    transactionHash: claimHash,
    logIndex: 1,
    topics: encodeEventTopics({ abi: musicRoyaltiesAbi, eventName: 'MusicRoyRoyaltyClaimed', args: { recipient: account } }),
    data: encodeAbiParameters([{ type: 'uint256' }], [300000000000000000n])
  };
  return {
    ...history,
    receipts: [
      { hash: purchaseHash, block: { number: 120, hash: zeroHash, index: 2 }, genesisHash: history.genesisHash, status: 'success', logs: [claimable, access] },
      { hash: claimHash, block: { number: 121, hash: zeroHash, index: 2 }, genesisHash: history.genesisHash, status: 'success', logs: [claim] }
    ]
  };
}

test('native Classic income and claim appear once with native proof links and the resolved payout account', async ({ page }, info) => {
  const control = await openStudio(page, { nativeSupport: true, nativeRoyalty: true });
  const summary = page.getByRole('region', { name: 'All earnings' });
  await expect(summary.locator('[data-metric=received]')).toContainText('6.264 PAS');
  await expect(summary.locator('[data-metric=generated]')).toContainText('8.7 PAS');
  await summary.getByText('Payout account · PAS on Paseo Asset Hub', { exact: true }).click();
  await expect(summary.locator('.payout-account')).not.toContainText('Checking…');
  await expect(summary.locator('.payout-account')).toContainText('Native account: 5');
  await page.getByRole('tab', { name: 'Earnings', exact: true }).click();
  // Payment rows expose their evidence after expansion.
  await page
    .getByRole('button', { name: /Street scriptures/ })
    .filter({ hasText: 'Claimed' })
    .click();
  await expect(page.getByRole('link', { name: /a1a1a1/ }).first()).toHaveAttribute('href', /assethub-paseo.subscan.io/);
  await expect(page.getByRole('link', { name: /a2a2a2/ }).first()).toHaveAttribute('href', /assethub-paseo.subscan.io/);
  control.nativeFailed = true;
  await page.getByRole('button', { name: 'Refresh all earnings' }).click();
  await expect(summary).toContainText('Update delayed');
  await expect(summary.locator('[data-metric=received]')).toContainText('6.264 PAS');
  await page.screenshot({ path: info.outputPath('native-royalty-history.png'), fullPage: true });
});

test('an earlier native royalty is verified by hash and block without another payment', async ({ page }) => {
  const control = await openStudio(page, { nativeSupport: true });
  const submitted: string[] = [];
  page.on('request', request => {
    if (request.method() !== 'POST') return;
    try {
      const body = request.postDataJSON();
      if (/^eth_send/.test(body?.method ?? '')) submitted.push(body.method);
    } catch {
      /* static request */
    }
  });
  let verified = 0;
  await page.route('**/api/payments/native-receipt', async route => {
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type' };
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    expect(route.request().postDataJSON()).toEqual({ hash: `0x${'a1'.repeat(32)}`, block: { number: 120 } });
    verified++;
    control.royaltyAvailable = true;
    return route.fulfill({ headers, json: nativeRoyaltyFixture().receipts[0] });
  });
  await page.getByRole('tab', { name: 'Earnings', exact: true }).click();
  await page.getByText('Find an earlier native payment', { exact: true }).click();
  await page.getByLabel('Native transaction hash', { exact: true }).fill(`0x${'a1'.repeat(32)}`);
  await page.getByLabel('Native block number', { exact: true }).fill('120');
  await page.getByRole('button', { name: 'Verify existing payment', exact: true }).click();
  await expect(page.locator('.native-royalty-recovery')).toContainText('Native receipt verified and saved');
  await expect(page.getByRole('region', { name: 'All earnings' }).locator('[data-metric=received]')).toContainText('6.264 PAS');
  expect(verified).toBe(1);
  expect(submitted).toEqual([]);
});

test('the wallet counts settled shares and reads only the receipts actually opened', async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const control = await openStudio(page, { nativeSupport: true });
  const wallet = page.locator('.wallet-pill-open:visible').first();
  const badge = wallet.locator('.receipt-badge');
  const ledger = page.locator('.received-payments');
  await expect(badge).toHaveText('2');
  await expect(wallet).toHaveAccessibleDescription('2 unread payments');
  await wallet.click();
  await expect(ledger.locator('summary .receipt-badge')).toHaveText('2');
  await page.getByRole('dialog').getByRole('button', { name: 'Close', exact: true }).click();
  await expect(badge).toHaveText('2');
  await wallet.click();
  await ledger.locator('summary').click();
  await expect(ledger.getByRole('listitem')).toHaveCount(2);
  await expect(ledger).toContainText('+1.764 PAS');
  await expect(ledger).toContainText('+4.2 PAS');
  await expect(ledger).not.toContainText('2.436 PAS');
  const rows = ledger.getByRole('listitem');
  await rows.last().scrollIntoViewIfNeeded();
  await expect(badge).toHaveText('2');
  await rows.first().getByRole('button').click();
  await expect(rows.first().getByRole('link', { name: 'View receipt' })).toBeVisible();
  await expect(badge).toHaveText('1');
  await page.screenshot({ path: info.outputPath('wallet-one-read.png'), animations: 'disabled' });
  await rows.first().getByRole('button').click();
  await expect(badge).toHaveText('1');
  await rows.last().getByRole('button').click();
  await expect(badge).toHaveCount(0);
  await expect(ledger.getByRole('list')).toBeVisible();
  await expect(rows.last().getByRole('link', { name: 'View receipt' })).toBeInViewport({ ratio: 0.95 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: info.outputPath('wallet-receipts.png'), animations: 'disabled' });
  await page.getByRole('dialog').getByRole('button', { name: 'Close', exact: true }).click();
  control.payments = 2;
  await page.getByRole('button', { name: 'Refresh all earnings' }).click();
  await expect(badge).toHaveText('1');
  control.failed = true;
  await page.getByRole('button', { name: 'Refresh all earnings' }).click();
  await expect(page.getByRole('region', { name: 'All earnings' }).getByRole('status')).toHaveText('Update delayed', { timeout: historyFailureTimeout });
  await expect(badge).toHaveText('1');
  control.failed = false;
  await page.reload();
  await expect(page.getByRole('region', { name: 'All earnings' })).toContainText('12.6 PAS');
  await expect(badge).toHaveText('1');
  await wallet.click();
  await page.getByRole('dialog').getByRole('button', { name: 'Disconnect', exact: true }).click();
  await expect(page.locator('.receipt-badge')).toHaveCount(0);
});

test('a profile gift follows the artist into French without counting a pending tip', async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openStudio(page);
  await addContributionSources(page);
  await page.getByRole('tab', { name: 'Gifts & tips', exact: true }).click();
  const wallet = page.locator('.wallet-pill-open:visible').first();
  await expect(wallet).toHaveAccessibleDescription('2 unread payments');

  await page.getByRole('link', { name: 'Listener app', exact: true }).click();
  await page.getByRole('button', { name: 'You', exact: true }).click();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('radio', { name: 'Français' }).check();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('heading', { name: 'Tes dons et pourboires' })).toBeVisible();
  await expect(wallet).toHaveAccessibleDescription('2 versements non lus');
  await wallet.click();
  const receipts = page.locator('.received-payments');
  await receipts.locator('summary').click();
  const gift = receipts.getByRole('listitem').filter({ hasText: 'Don' });
  await expect(gift).toContainText('+0,4 PAS');
  await expect(receipts).not.toContainText('Pourboire');
  await gift.getByRole('button').click();
  await expect(gift).toContainText('Un geste pour soutenir l’artiste.');
  await expect(gift.getByRole('link', { name: 'Voir le reçu' })).toBeVisible();
  await page.screenshot({ path: info.outputPath('don-recu-fr.png'), animations: 'disabled' });
  await page.keyboard.press('Escape');
  await expect(wallet).toHaveAccessibleDescription('Versement non lu');

  await page.getByRole('button', { name: /^Ouvrir le studio de / }).click();
  await page.getByRole('tab', { name: 'Revenus', exact: true }).click();
  await page.getByRole('tab', { name: 'Dons et pourboires', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Dons et pourboires', exact: true })).toBeVisible();
  const entries = page.getByRole('tabpanel', { name: 'Dons et pourboires' }).locator('summary');
  const donation = entries.filter({ hasText: 'Don à l’artiste' });
  await expect(donation).toContainText('1 PAS');
  await expect(entries.filter({ hasText: 'Pourboire · Street scriptures' })).toContainText('Ta part · 0,5 PAS à retirer');
  await donation.click();
  const split = page.locator('.contribution-split:visible');
  const mine = split.locator('[data-mine=true]');
  await expect(mine).toContainText('Ta part reçue');
  await expect(mine.locator('strong')).toHaveText('0,4 PAS');
  await expect(split).toContainText('Retour à l’expéditeur');
  await expect(split).not.toContainText(account);
  await page.evaluate(() => document.fonts.ready);
  await page.getByRole('tab', { name: 'Dons et pourboires', exact: true }).evaluate(tab => {
    const bar = document.querySelector('.topbar')?.getBoundingClientRect().bottom ?? 0;
    window.scrollBy({ top: tab.getBoundingClientRect().top - bar - 16, behavior: 'instant' });
  });
  await page.screenshot({ path: info.outputPath('don-studio-fr.png'), animations: 'disabled' });
  await split.getByRole('button', { name: 'Adresses complètes' }).click();
  await expect(mine.locator('code')).toHaveText(account);
  await expect(split.locator('.contribution-sender code')).toHaveText(collaborator);
  await page.setViewportSize({ width: 320, height: 680 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
  await expect
    .poll(() => page.locator('.dashboard-metrics > div').evaluateAll(cards => new Set(cards.map(card => card.getBoundingClientRect().left)).size))
    .toBe(1);
  expect(await split.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  await split.getByRole('button', { name: 'Abréger les adresses' }).click();
  await expect(split).not.toContainText(account);
  await expect(wallet).toHaveAccessibleDescription('Versement non lu');
});

test('one unread count follows the wallet into the room menu without marking payments read', async ({ page }) => {
  await openStudio(page, { nativeSupport: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/?e2eRoom=public&e2eSync=on&e2eArtist=happy&e2eNativeHistory=on');
  await page.getByRole('button', { name: 'Open a room', exact: true }).click();
  await page.getByRole('button', { name: 'Select E2E Public Room Track' }).click();
  await page.getByLabel('Your name or nickname').fill('Mina');
  await page.getByRole('button', { name: 'Open the room', exact: true }).click();
  const menu = page.getByRole('button', { name: 'Room menu', exact: true });
  const badges = page.locator('.receipt-badge:visible');
  await expect(menu.locator('.receipt-badge')).toHaveText('2');
  await expect(menu).toHaveAccessibleDescription('2 unread payments');
  await expect(badges).toHaveCount(1);
  await page.setViewportSize({ width: 320, height: 810 });
  await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
  const bars = (await menu.locator('svg').boundingBox())!;
  expect(bars.x + bars.width).toBeLessThan((await badges.boundingBox())!.x);
  await menu.click();
  const wallet = page.getByRole('dialog').getByRole('button', { name: /Wallet/ });
  await expect(wallet.locator('.receipt-badge')).toHaveText('2');
  await expect(badges).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(menu).toBeFocused();
  await expect(menu.locator('.receipt-badge')).toHaveText('2');
  await page.evaluate(() => (document.documentElement.style.fontSize = ''));
  await page.setViewportSize({ width: 1440, height: 920 });
  await expect(page.locator('.wallet-pill-open:visible .receipt-badge')).toHaveText('2');
  await expect(badges).toHaveCount(1);
});

test('only the wallet signals unread payments, keeps older unread items and bounds read history', async ({ page }, info) => {
  const control = await openStudio(page, { nativeSupport: true });
  const wallet = page.locator('.wallet-pill-open:visible').first();
  const badge = wallet.locator('.receipt-badge');
  const ledger = page.locator('.received-payments');
  await expect(badge).toHaveText('2');
  control.payments = 12;
  await page.evaluate(() => localStorage.setItem('dotify.language', 'fr'));
  await page.reload();
  await expect(badge).toHaveText('13');
  await page.getByRole('link', { name: 'Écouter', exact: true }).click();
  const you = page.locator('.desktop-nav-item:visible').filter({ hasText: 'Moi' });
  await expect(you).toHaveAccessibleDescription('');
  await expect(wallet).toHaveAccessibleDescription('13 versements non lus');
  await expect(page.locator('.receipt-badge:visible')).toHaveCount(1);
  await expect(badge).toHaveText('13');
  await page.screenshot({ path: info.outputPath('music-wallet-fr.png'), animations: 'disabled' });
  await page.setViewportSize({ width: 390, height: 844 });
  const mobileYou = page.locator('.bottom-nav-item:visible').filter({ hasText: 'Moi' });
  await expect(mobileYou.locator('.receipt-badge')).toHaveCount(0);
  await expect(mobileYou).toHaveAccessibleDescription('');
  await expect(page.locator('.receipt-badge:visible')).toHaveCount(1);
  await mobileYou.click();
  const card = page.locator('.wallet-pass-panel');
  await expect(card).not.toContainText('non lu');
  await expect(page.locator('.receipt-badge:visible')).toHaveCount(1);
  await page.screenshot({ path: info.outputPath('you-payments-fr.png'), animations: 'disabled' });
  await card.click();
  await ledger.locator('summary').click();
  const rows = ledger.getByRole('listitem');
  await expect(rows).toHaveCount(13);
  await expect(ledger).toContainText('+1,764 PAS');
  await rows.first().getByRole('button').click();
  await expect(badge).toHaveText('12');
  await expect(ledger.getByRole('status')).toHaveText('12 versements non lus');
  await expect(ledger.locator('summary .receipt-badge')).toHaveCount(0);
  await page.screenshot({ path: info.outputPath('wallet-fr.png'), animations: 'disabled' });
  await rows.last().getByRole('button').click();
  await expect(rows.last().getByRole('link', { name: 'Voir le reçu' })).toBeInViewport({ ratio: 0.95 });
  await expect(badge).toHaveText('11');
  await ledger.getByRole('button', { name: 'Tout marquer comme lu' }).click();
  await expect(ledger.locator('summary')).toBeFocused();
  await expect(rows).toHaveCount(10);
  await expect(badge).toHaveCount(0);
  await expect(mobileYou.locator('.receipt-badge')).toHaveCount(0);
  await expect(ledger).toContainText('Tout est lu');
  await expect(ledger).toContainText('Les 10 derniers versements');
  await page.setViewportSize({ width: 320, height: 690 });
  expect(await ledger.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  await page.screenshot({ path: info.outputPath('wallet-small-fr.png'), animations: 'disabled' });
});

test('a long inbox keeps the exact accessible count and opens older entries in batches', async ({ page }) => {
  const control = await openStudio(page, { nativeSupport: true });
  const wallet = page.locator('.wallet-pill-open:visible').first();
  await expect(wallet.locator('.receipt-badge')).toHaveText('2');
  control.payments = 100;
  await page.setViewportSize({ width: 320, height: 690 });
  await page.reload();
  await expect(wallet.locator('.receipt-badge')).toHaveText('99+');
  await expect(wallet).toHaveAccessibleDescription('101 unread payments');
  await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
  const icon = (await wallet.locator('svg').boundingBox())!;
  expect(icon.x + icon.width).toBeLessThan((await wallet.locator('.receipt-badge').boundingBox())!.x);
  await wallet.click();
  const inbox = page.locator('.received-payments');
  await inbox.locator('summary').click();
  const rows = inbox.getByRole('listitem');
  await expect(rows).toHaveCount(20);
  const title = rows.first().locator('.receipt-copy');
  expect(await title.evaluate(el => el.clientWidth / parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThan(6);
  await page.evaluate(() => (document.documentElement.style.fontSize = ''));
  for (const count of [40, 60, 80, 100, 101]) {
    const start = await rows.count();
    await inbox.getByRole('button', { name: 'Earlier payments' }).click();
    await expect(rows).toHaveCount(count);
    await expect(rows.nth(start).getByRole('button')).toBeFocused();
  }
  await expect(wallet).toHaveAccessibleDescription('101 unread payments');
  await rows.last().getByRole('button').click();
  await expect(wallet).toHaveAccessibleDescription('100 unread payments');
  await inbox.getByRole('button', { name: 'Mark all as read' }).click();
  await expect(rows).toHaveCount(10);
  await expect(inbox.getByRole('button', { name: 'Earlier payments' })).toHaveCount(0);
  await expect(inbox.locator('summary')).toBeFocused();
});

test('a finalized native share stays unread on Music without checking private balances in the background', async ({ page }) => {
  const control = await openStudio(page, { nativeSupport: true, claimedWithoutEvent: true });
  const badge = page.locator('.wallet-pill-open:visible .receipt-badge').first();
  await expect(badge).toHaveText('2');
  await expect(page.getByRole('region', { name: 'All earnings' })).toContainText('8.4 PAS');
  expect(control.claimableQueried).toBeGreaterThan(0);
  const readShareCount = () => page.evaluate(() => Reflect.get(window, '__DOTIFY_E2E_DONATION__').pendingReads as number);
  const sharesQueried = await readShareCount();
  expect(sharesQueried).toBeGreaterThan(0);
  const { claimableQueried, contributionReads } = control;
  await page.getByRole('link', { name: 'Listener app', exact: true }).click();
  await expect.poll(() => control.contributionReads).toBeGreaterThan(contributionReads);
  await page.locator('.wallet-pill-open:visible').first().click();
  await page.locator('.received-payments summary').click();
  await expect(page.locator('.received-payments')).toContainText('+4.2 PAS');
  await expect(badge).toHaveText('2');
  expect(await readShareCount()).toBe(sharesQueried);
  expect(control.claimableQueried).toBe(claimableQueried);
  await page.getByRole('dialog').getByRole('button', { name: 'Close', exact: true }).click();
  await page.locator('.desktop-nav-item:visible').filter({ hasText: 'You' }).click();
  await expect.poll(readShareCount).toBeGreaterThan(sharesQueried);
  await expect(badge).toHaveText('2');
});
