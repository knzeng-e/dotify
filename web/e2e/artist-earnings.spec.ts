import { expect, test, type Page } from '@playwright/test';
import { encodeAbiParameters, encodeEventTopics, pad, parseAbiItem, toEventSelector, toHex, zeroAddress, zeroHash } from 'viem';

import { musicRoyaltiesAbi } from '../src/generated/contracts/musicRoyalties';

const account = '0x000000000000000000000000000000000000a711';
const runtime = '0x000000000000000000000000000000000000a712';
const collaborator = '0x000000000000000000000000000000000000b711';
const hash = `0x${'ab'.repeat(32)}` as const;
const paidTopic = toEventSelector(
  parseAbiItem('event MusicRoyRoyaltyPaid(bytes32 indexed contentHash, address indexed listener, address indexed recipient, uint256 amount)')
);

async function openStudio(
  page: Page,
  options: { collaboratorOnly?: boolean; nativeSupport?: boolean; supportUnavailable?: boolean; nativeRoyalty?: boolean } = {}
) {
  const control = { failed: false, payments: 1, queries: 0, nativeFailed: false, royaltyAvailable: options.nativeRoyalty ?? false };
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
      return route.fulfill({ headers, json: nativeHistoryFixture() });
    }
    if (route.request().method() !== 'POST') return route.continue();
    let body;
    try {
      body = route.request().postDataJSON();
    } catch {
      return route.continue();
    }
    if (!body?.jsonrpc) return route.continue();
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

test('overview loads real event-shaped earnings, refreshes automatically, and preserves last amounts on failure', async ({ page }) => {
  const control = await openStudio(page);
  const summary = page.getByRole('region', { name: 'All earnings' });
  await expect(summary).toContainText('4.2 PAS');
  await expect(summary).toContainText('1.764 PAS');
  control.payments = 2;
  await expect(summary).toContainText('8.4 PAS', { timeout: 22000 });
  await expect(summary).toContainText('3.528 PAS');
  control.failed = true;
  await page.getByRole('button', { name: 'Refresh all earnings' }).click();
  await expect(summary).toContainText('Update delayed');
  await expect(summary).toContainText('8.4 PAS');
  await page.getByRole('tab', { name: 'Earnings', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'By release' })).toBeVisible();
  await expect(page.locator('.earnings-release-row').first()).toContainText('2 payments');
});

test('unavailable history is never displayed as zero earned', async ({ page }) => {
  const control = await openStudio(page);
  control.failed = true;
  await page.reload();
  const summary = page.getByRole('region', { name: 'All earnings' });
  await expect(summary).toContainText('History unavailable');
  await expect(summary.locator('[data-metric=generated]')).toContainText('Unavailable');
  await expect(summary.locator('[data-metric=generated]')).not.toContainText('0 PAS');
  await expect(page.locator('.earnings-release-amount')).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Recent receipts' })).toHaveCount(0);
  await page.getByRole('tab', { name: 'Releases', exact: true }).click();
  await page.getByRole('tab', { name: /Street scriptures/i }).click();
  await expect(page.locator('.release-earnings-status')).toContainText('Earnings for this release are unavailable.');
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
  const consent = page.getByRole('checkbox', { name: /shared listening.*up to 12 seconds before joining/i });
  await expect(consent).not.toBeChecked();
  await consent.check();
  await expect(createProfile).toBeEnabled();
  await createProfile.click();
  await expect(page.getByRole('dialog')).toContainText('Artist registered');
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Start your first release' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'All earnings' })).toContainText('1.764 PAS');
});

for (const width of [320, 390, 430, 1440]) {
  test(`artist earnings and works are readable at ${width}px`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 900 });
    await openStudio(page);
    await expect(page.getByRole('region', { name: 'All earnings' })).toContainText('4.2 PAS');
    if (width <= 430) expect((await page.locator('.studio-id h1').boundingBox())!.width).toBeGreaterThan(140);
    for (const tab of ['Overview', 'Releases', 'Earnings', 'Rights & support']) {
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
    await page.getByRole('tab', { name: 'Releases', exact: true }).click();
    await page.getByRole('searchbox', { name: 'Search releases' }).fill('cerveau');
    await expect(page.getByRole('tablist', { name: 'Published releases' }).getByRole('tab')).toHaveCount(1);
    await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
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

function nativeHistoryFixture() {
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
            data: encodeAbiParameters([{ type: 'uint256' }, { type: 'uint8' }, { type: 'bool' }], [4200000000000000000n, 0, true])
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
