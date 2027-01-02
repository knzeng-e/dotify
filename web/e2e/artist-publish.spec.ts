import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { encodeFunctionResult, toFunctionSelector, keccak256, toHex, type Hex } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { acceptAgreement, proposeAgreement } from '../src/features/agreements/supportAgreement';
import { artistDirectoryAbi, musicRegistryAbi } from '../src/generated/contracts';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ArtistPublishE2eState } from '../src/e2e/artistPublishMock';

const fixtureDir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');
const audioFixture = path.join(fixtureDir, 'artist-release.wav');
const coverFixture = path.join(fixtureDir, 'artist-cover.svg');
const E2E_NATIVE_PAYMENT_SYMBOL = 'PAS';
const E2E_ARTIST_SHARE_PERCENT = '72.5';
const E2E_ARTIST_RUNTIME = '0x000000000000000000000000000000000000a712';
const E2E_ARTIST_COLLISION_RUNTIME = '0x000000000000000000000000000000000000b712';

async function readArtistPublishState(page: Page): Promise<ArtistPublishE2eState | undefined> {
  return page.evaluate(() => window.__DOTIFY_E2E_ARTIST_PUBLISH__);
}

// Explicit per-test state reset. Playwright already gives each test a fresh browser
// context (empty storage), but the artist-publish mock persists to both
// window.__DOTIFY_E2E_ARTIST_PUBLISH__ and localStorage, so we clear them before any
// page script runs rather than relying solely on that default isolation.
//
// addInitScript re-runs on every navigation within a test, so we gate the reset on a
// sessionStorage marker: each test gets a fresh context (and fresh sessionStorage), so
// the clear fires exactly once on the first page load and then leaves in-test state
// (e.g. a published track inspected after navigating to '/') intact.
test.beforeEach(async ({ page }) => {
  // The artist wallet and contribution reader use the Paseo fixture. Resolve
  // the shell's network identity from that same fixture, not a live RPC whose
  // latency could leave expectedChainId null while the form is already ready.
  await page.route('https://eth-rpc-testnet.polkadot.io/**', async route => {
    const headers = {
      'access-control-allow-origin': '*',
      'access-control-allow-methods': 'POST, OPTIONS',
      'access-control-allow-headers': 'content-type'
    };
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    const input = route.request().postDataJSON();
    if (input?.method !== 'eth_chainId') return route.fallback();
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers,
      body: JSON.stringify({ jsonrpc: '2.0', id: input.id, result: `0x${(420420417).toString(16)}` })
    });
  });
  await page.addInitScript(() => {
    if (window.sessionStorage.getItem('dotify:e2e:artist-publish:reset')) return;
    window.__DOTIFY_E2E_ARTIST_PUBLISH__ = undefined;
    window.localStorage.removeItem('dotify:e2e:artist-publish');
    window.sessionStorage.setItem('dotify:e2e:artist-publish:reset', '1');
  });
});

async function openArtistScenario(page: Page, scenario: string) {
  await page.goto(`/artists?e2eArtist=${scenario}`);
}

async function createArtistProfile(page: Page, scenario = 'happy') {
  await openArtistScenario(page, scenario);
  await page.getByTestId('artist-name-input').fill('E2E Artist');
  const consent = page.getByRole('checkbox', { name: /shared listening.*people who join their rooms/i });
  await expect(consent).not.toBeChecked();
  await consent.check();
  await page.getByTestId('create-artist-profile').click();
  await expect(page.getByRole('dialog')).toContainText('Artist registered');
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(page.getByRole('tab', { name: 'Tracks', exact: true })).toBeVisible();
}

async function completeReleaseDraft(page: Page, options: { royaltySharePercent?: string; hosted?: boolean; animatedCover?: boolean } = {}) {
  const royaltySharePercent = options.royaltySharePercent ?? E2E_ARTIST_SHARE_PERCENT;
  await selectReleaseAudio(page, options.hosted);
  await expect(page.locator('audio.native-player-source').first()).toHaveJSProperty('paused', true);
  await page.getByTestId('artist-cover-input').setInputFiles(
    options.animatedCover
      ? {
          name: 'two-frames.gif',
          mimeType: 'image/gif',
          buffer: Buffer.from(
            'R0lGODlhAQABAIAAAExpcf8AACH/C05FVFNDQVBFMi4wAwEAAAAh+QQFCgAAACwAAAAAAQABAAACAkwBACH5BAUKAAAALAAAAAABAAEAgExpcQAA/wICTAEAOw==',
            'base64'
          )
        }
      : coverFixture
  );
  await expect(page.getByText(options.hosted ? 'Cover selected' : 'Cover ready', { exact: true })).toBeVisible();
  await completeTrackDetails(page, royaltySharePercent);
}

async function selectReleaseAudio(page: Page, hosted = false) {
  await page.getByRole('tab', { name: 'Tracks', exact: true }).click();
  await page.getByRole('button', { name: 'Publish a track', exact: true }).click();
  await page.getByTestId('artist-audio-input').setInputFiles(audioFixture);
  await expect(page.getByText(hosted ? 'Audio selected' : 'Audio ready', { exact: true })).toBeVisible();
}

async function completeTrackDetails(page: Page, royaltySharePercent: string) {
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByTestId('release-title-input').fill('E2E Published Signal');
  await page.getByTestId('release-description-input').fill('A deterministic artist publish e2e release.');
  // Keyboard activation avoids racing the page's smooth scroll when this
  // disclosure sits at the viewport edge, and checks its native accessibility.
  await page.locator('.release-editorial-details > summary').press('Enter');
  await expect(page.locator('.release-editorial-details')).toHaveAttribute('open', '');
  await page.getByTestId('release-kind-input').selectOption('album-track');
  await page.getByTestId('release-project-input').fill('E2E Night Lines');
  await page.getByTestId('release-date-input').fill('2026');
  await page.getByTestId('release-genres-input').fill('Soul, Electronic');
  await page.getByRole('button', { name: 'Add credit', exact: true }).click();
  await page.getByLabel('Contributor 1', { exact: true }).fill('E2E Artist');
  await page.getByLabel('Contributor 1 role', { exact: true }).selectOption('producer');

  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('checkbox', { name: /Bulletin archive/i })).toHaveCount(0);
  await expect(page.getByRole('combobox', { name: /archive signer/i })).toHaveCount(0);
  await page.getByTestId('release-access-select').selectOption('classic');
  await page.getByTestId('release-price-input').fill('0.75');
  await page.getByTestId('release-royalty-input').fill(royaltySharePercent);

  if (royaltySharePercent === '0') {
    await expect(page.getByRole('button', { name: 'Continue', exact: true })).toBeDisabled();
    await expect(page.locator('.royalty-split-editor')).toContainText('Add at least 0.01%');
    await page.locator('.release-stepper button').last().click();
  } else {
    const next = page.getByRole('button', { name: 'Continue', exact: true });
    await expect(next).toBeEnabled();
    // Move focus off the edited field before locating the pointer target.
    // The form keeps the focused field in view while the keyboard settles.
    await next.focus();
    await next.click();
  }
  await expect(page.locator('.release-stepper button[aria-current="step"]')).toContainText('Review');
  const reviewPanel = page.locator('.release-review');
  await expect(reviewPanel.getByText('E2E Published Signal')).toBeVisible();
  await expect(page.getByTestId('release-preflight-panel')).toContainText('Listening access');
  await expect(page.getByTestId('release-preflight-panel').getByText('Track storage', { exact: true })).toBeVisible();
  await expect(page.getByTestId('release-preflight-panel')).toContainText('Published when');
  await expect(page.getByTestId('release-preflight-panel')).toContainText(`0.75 ${E2E_NATIVE_PAYMENT_SYMBOL}`);
  await expect(page.getByTestId('release-editorial-review')).toContainText('Album track');
  await expect(page.getByTestId('release-editorial-review')).toContainText('E2E Night Lines');
  await expect(page.getByTestId('release-editorial-review')).toContainText('Soul · Electronic');
  await expect(page.getByTestId('release-editorial-review')).toContainText('1 credited contributor');
  if (Number(royaltySharePercent) > 0) {
    await expect(page.getByTestId('release-value-flow')).toContainText('You receive');
    await expect(page.getByTestId('release-value-flow')).toContainText('100%');
    await expect(page.getByTestId('release-value-flow')).not.toContainText('remainder');
  } else {
    await expect(page.getByTestId('release-value-flow')).toContainText('Payment split');
    await expect(page.getByTestId('release-value-flow')).toContainText('Add at least 0.01%');
    await expect(page.getByTestId('release-value-flow')).not.toContainText('Artist remainder');
  }
}

test('artist saves a scheduled gift destination and reloads it from Rights', async ({ page }) => {
  await createArtistProfile(page);
  await page.getByRole('tab', { name: 'Rights & support', exact: true }).click();
  await page.getByRole('radio', { name: 'Gifts & tips' }).check();
  const policy = page.locator('.contribution-policy');
  await policy.getByLabel('Purpose', { exact: true }).fill('Community music school');
  await policy.getByLabel('Starts (local time)', { exact: true }).fill('2026-10-01T08:00');
  await policy.getByLabel('Ends (optional)', { exact: true }).fill('2027-10-01T08:00');
  await policy.getByRole('button', { name: 'Add recipient', exact: true }).click();
  await policy.getByLabel('Receiving account', { exact: true }).fill('0x0000000000000000000000000000000000001234');
  await policy.getByLabel('Share (%)', { exact: true }).fill('75');
  await policy.getByRole('button', { name: 'Save contribution settings', exact: true }).click();
  await expect(policy.getByRole('status')).toContainText('settings saved');
  await page.getByRole('tab', { name: 'Overview', exact: true }).click();
  await page.getByRole('tab', { name: 'Rights & support', exact: true }).click();
  await page.getByRole('radio', { name: 'Gifts & tips' }).check();
  await expect(policy.getByLabel('Purpose', { exact: true })).toHaveValue('Community music school');
  await expect(policy.getByLabel('Share (%)', { exact: true })).toHaveValue('75');
  await expect(policy).toContainText('25% of your remaining portion stays with you');
});

async function openPublishedTipPolicy(page: Page) {
  await createArtistProfile(page);
  await completeReleaseDraft(page);
  await page.getByTestId('publish-release-button').click();
  await expect(page.getByRole('dialog')).toContainText('Track published');
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await page.getByRole('tab', { name: 'Rights & support', exact: true }).click();
  await page.getByRole('radio', { name: 'Gifts & tips' }).check();
  const policy = page.locator('.contribution-policy');
  await policy.locator('select').selectOption({ label: 'Tips · E2E Published Signal' });
  return policy;
}

test('mobile Studio verifies a signed agreement file without publishing it', async ({ page }, info) => {
  const artist = privateKeyToAccount(generatePrivateKey());
  const collaborator = privateKeyToAccount(generatePrivateKey());
  const recording = keccak256(toHex('studio agreement fixture'));
  const terms = {
    chainId: 420420417,
    runtime: E2E_ARTIST_RUNTIME as Hex,
    recording,
    artist: artist.address,
    collaborator: collaborator.address,
    collaboratorBps: 3000,
    asset: 'native' as const
  };
  const proposal = proposeAgreement(terms);
  const signedByArtist = await acceptAgreement(proposal, { address: artist.address, signMessage: message => artist.signMessage({ message }) });
  const signed = await acceptAgreement(signedByArtist, { address: collaborator.address, signMessage: message => collaborator.signMessage({ message }) });
  const calls: string[] = [];
  await page.route('https://eth-rpc-testnet.polkadot.io/**', async route => {
    if (route.request().method() !== 'POST') return route.fallback();
    const { id, method, params } = route.request().postDataJSON();
    calls.push(route.request().postData() ?? '');
    let result;
    if (method === 'eth_getBlockByNumber') result = { number: '0x1', transactions: [], hash: recording };
    else if (method === 'eth_call' && params[0].data.startsWith(toFunctionSelector('runtimeOf(address)')))
      result = encodeFunctionResult({ abi: artistDirectoryAbi, functionName: 'runtimeOf', result: terms.runtime });
    else if (method === 'eth_call' && params[0].data.startsWith(toFunctionSelector('musicRegGetTrack(bytes32)')))
      result = encodeFunctionResult({
        abi: musicRegistryAbi,
        functionName: 'musicRegGetTrack',
        result: {
          artist: artist.address,
          title: 'Studio duet',
          artistName: 'The duo',
          description: '',
          imageRef: '',
          audioRef: '',
          metadataRef: '',
          artistContractRef: '',
          royaltyBps: 0,
          accessMode: 0,
          pricePlanck: 0n,
          requiredPersonhood: 0,
          registeredAtBlock: 1n,
          active: true
        }
      });
    else if (method === 'eth_chainId') result = '0x' + terms.chainId.toString(16);
    else return route.fulfill({ json: { jsonrpc: '2.0', id, error: { code: -32601, message: 'Unavailable in fixture' } } });
    return route.fulfill({ json: { jsonrpc: '2.0', id, result } });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await openArtistScenario(page, 'happy');
  await page.getByRole('button', { name: 'Review a collaborator agreement' }).click();
  const panel = page.getByRole('region', { name: 'Track support agreements' });
  const openFile = (data: unknown) =>
    panel.locator('input[type=file]').setInputFiles({ name: 'agreement.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(data)) });
  await openFile({ ...signed, terms: { ...signed.terms, collaboratorBps: 2100 } });
  await expect(panel.getByRole('status')).toContainText('signature');
  await openFile(signed);
  await expect(panel.getByRole('heading', { name: 'Studio duet' })).toBeVisible();
  await expect(panel.getByText('Signed', { exact: true })).toHaveCount(2);
  await expect(panel.getByText('70%', { exact: true })).toBeVisible();
  await expect(panel.getByText('30%', { exact: true })).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Check active rule' })).toBeVisible();
  expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  await panel.screenshot({ path: info.outputPath('mobile-agreement.png'), animations: 'disabled' });
  const references = panel.locator('details').filter({ hasText: 'Accounts and signing reference' });
  await references.locator('summary').click();
  await expect(references).toContainText(artist.address);
  await expect(references).toContainText(collaborator.address);
  await panel.getByRole('button', { name: 'Close agreement' }).click();
  await expect(panel.getByText('Studio duet')).toHaveCount(0);
  expect(calls.join('').toLowerCase()).not.toContain(collaborator.address.slice(2).toLowerCase());
  expect(calls.join('')).not.toContain(signed.terms.salt.slice(2));
});

test('host sharing prepares verification automatically but only persists after artist approval', async ({ page }) => {
  await page.route('**/contributions/config', route => route.fulfill({ json: { chainId: 420420417, attestor: '0x0000000000000000000000000000000000001234' } }));
  const policy = await openPublishedTipPolicy(page);
  await policy.getByLabel('Share room tips with hosts', { exact: true }).check();
  await expect(policy).toContainText('Save to approve this choice with your signature');
  await expect(policy.getByRole('button', { name: 'Use Dotify room verification', exact: true })).toHaveCount(0);
  // Preparing the public address must not save a policy or request a signature.
  await page.getByRole('tab', { name: 'Overview', exact: true }).click();
  await page.getByRole('tab', { name: 'Rights & support', exact: true }).click();
  await page.getByRole('radio', { name: 'Gifts & tips' }).check();
  await policy.locator('select').selectOption({ label: 'Tips · E2E Published Signal' });
  await expect(policy.getByLabel('Share room tips with hosts', { exact: true })).not.toBeChecked();
  await policy.getByLabel('Share room tips with hosts', { exact: true }).check();
  await expect(policy).toContainText('Save to approve this choice with your signature');
  await policy.getByRole('button', { name: 'Save contribution settings', exact: true }).click();
  await expect(policy).toContainText('Contribution settings saved');
  await page.getByRole('tab', { name: 'Overview', exact: true }).click();
  await page.getByRole('tab', { name: 'Rights & support', exact: true }).click();
  await page.getByRole('radio', { name: 'Gifts & tips' }).check();
  await policy.locator('select').selectOption({ label: 'Tips · E2E Published Signal' });
  await expect(policy.getByLabel('Share room tips with hosts', { exact: true })).toBeChecked();
  await policy.locator('summary').click();
  await expect(policy.getByLabel('Room authority address', { exact: true })).toHaveValue('0x0000000000000000000000000000000000001234');
});

test('host sharing rejects a wrong-network authority and can retry preparation', async ({ page }) => {
  let correctNetwork = false;
  await page.route('**/contributions/config', route =>
    route.fulfill({
      json: { chainId: correctNetwork ? 420420417 : 1, attestor: '0x0000000000000000000000000000000000001234' }
    })
  );
  const policy = await openPublishedTipPolicy(page);
  await policy.getByLabel('Share room tips with hosts', { exact: true }).check();
  await expect(policy).toContainText('Room verification is unavailable on this network');
  await policy.getByRole('button', { name: 'Save contribution settings', exact: true }).click();
  await expect(policy).toContainText('Room verification is not ready');
  await expect(policy).not.toContainText('Contribution settings saved');
  correctNetwork = true;
  await policy.getByRole('button', { name: 'Retry verification', exact: true }).click();
  await expect(policy).toContainText('Save to approve this choice with your signature');
  await policy.getByRole('button', { name: 'Save contribution settings', exact: true }).click();
  await expect(policy).toContainText('Contribution settings saved');
});

test('host sharing preserves a custom inherited authority without contacting Dotify', async ({ page }) => {
  let lookups = 0;
  await page.route('**/contributions/config', route => {
    lookups++;
    return route.fulfill({ status: 503 });
  });
  const policy = await openPublishedTipPolicy(page);
  await policy.locator('select').selectOption({ label: 'Gifts to your artist profile' });
  await policy.locator('summary').click();
  await policy.getByLabel('Room authority address', { exact: true }).fill('0x0000000000000000000000000000000000005678');
  await policy.getByRole('button', { name: 'Save contribution settings', exact: true }).click();
  await expect(policy).toContainText('Contribution settings saved');
  await policy.locator('select').selectOption({ label: 'Tips · E2E Published Signal' });
  await policy.getByLabel('Share room tips with hosts', { exact: true }).check();
  await expect(policy).toContainText('Your existing room verification is preserved');
  await policy.getByRole('button', { name: 'Save contribution settings', exact: true }).click();
  await expect(policy).toContainText('Contribution settings saved');
  // The track still inherits the profile address, rather than copying a replacement.
  await expect(policy.getByLabel('Room authority address', { exact: true })).toHaveValue('');
  await policy.getByLabel('Room authority address', { exact: true }).fill('0x0000000000000000000000000000000000009876');
  await policy.getByLabel('Share room tips with hosts', { exact: true }).uncheck();
  await policy.getByLabel('Share room tips with hosts', { exact: true }).check();
  await expect(policy.getByLabel('Room authority address', { exact: true })).toHaveValue('0x0000000000000000000000000000000000009876');
  await expect(policy).toContainText('Your existing room verification is preserved');
  await policy.getByRole('button', { name: 'Save contribution settings', exact: true }).click();
  await expect(policy).toContainText('Contribution settings saved');
  expect(lookups).toBe(0);
});

test('a pending room authority lookup cannot leak into another contribution scope', async ({ page }) => {
  let releaseLookup!: () => void;
  const held = new Promise<void>(resolve => {
    releaseLookup = resolve;
  });
  await page.route('**/contributions/config', async route => {
    await held;
    await route.fulfill({ json: { chainId: 420420417, attestor: '0x0000000000000000000000000000000000001234' } }).catch(() => {});
  });
  const policy = await openPublishedTipPolicy(page);
  await policy.getByLabel('Share room tips with hosts', { exact: true }).check();
  await expect(policy).toContainText('Preparing Dotify room verification');
  await policy.locator('select').selectOption({ label: 'Gifts to your artist profile' });
  releaseLookup();
  await policy.locator('summary').click();
  await expect(policy.getByLabel('Room authority address', { exact: true })).toHaveValue('');
  await policy.getByRole('button', { name: 'Save contribution settings', exact: true }).click();
  await expect(policy).toContainText('Contribution settings saved');
  await page.getByRole('tab', { name: 'Overview', exact: true }).click();
  await page.getByRole('tab', { name: 'Rights & support', exact: true }).click();
  await page.getByRole('radio', { name: 'Gifts & tips' }).check();
  await policy.locator('summary').click();
  await expect(policy.getByLabel('Room authority address', { exact: true })).toHaveValue('');
});

test('an existing artist can repair a missing name before saving release metadata', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await createArtistProfile(page);
  await completeReleaseDraft(page);
  await page.getByRole('button', { name: '2 Details', exact: true }).click();
  const name = page.getByTestId('release-artist-name-input');
  await expect(name).toHaveValue('E2E Artist');
  await name.fill('   ');
  await page.getByRole('button', { name: '4 Review', exact: true }).click();
  await expect(page.getByTestId('publish-release-button')).toBeDisabled();
  await expect(page.getByRole('alert')).toContainText('Add your artist name before publishing.');
  await page.screenshot({ path: test.info().outputPath('missing-name.png'), fullPage: true });
  expect((await readArtistPublishState(page))?.uploadRequests).toEqual({ audio: 1, cover: 1, metadata: 0 });
  expect((await readArtistPublishState(page))?.registerTrackTransactions).toBe(0);
  await page.getByRole('button', { name: 'Complete track details' }).click();
  await expect(name).toBeFocused();
  await expect(name).toHaveAccessibleDescription(/Add your artist name/);
  await name.fill(' Thot Nzeng ');
  await expect(page.locator('.studio-id h1')).toHaveText('E2E Artist');
  expect(await page.evaluate(() => localStorage.getItem('dotify:artist-name:0x000000000000000000000000000000000000a711'))).toBe('E2E Artist');
  await page.getByRole('button', { name: '4 Review', exact: true }).click();
  await expect(page.getByTestId('release-preflight-panel')).toContainText('By Thot Nzeng');
  await page.getByTestId('publish-release-button').click();
  await expect(page.getByRole('dialog')).toContainText('Track published');
  expect((await readArtistPublishState(page))?.uploadRequests).toEqual({ audio: 1, cover: 1, metadata: 1 });
  expect((await readArtistPublishState(page))?.registerTrackTransactions).toBe(1);
});

test('opening someone else’s track before Studio never imports its audio, credit or terms into the private editor', async ({ page }, info) => {
  await createArtistProfile(page);
  await page.getByRole('link', { name: 'Listener app', exact: true }).click();
  await page.getByTestId('track-card').filter({ hasText: 'Deterministic Classic Unlock' }).first().getByTestId('track-card-open').click();
  await expect(page.getByTestId('locked-player-state')).toBeVisible();
  await page.getByRole('button', { name: 'You', exact: true }).first().click();
  await page.getByRole('button', { name: /Open E2E Artist Studio|Set up your artist studio/ }).click();
  await page.getByRole('tab', { name: 'Tracks', exact: true }).click();
  await page.getByRole('button', { name: 'Publish a track', exact: true }).click();
  await expect(page.getByText('Audio missing', { exact: true })).toBeVisible();
  await expect(page.getByText('Generated cover', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '2 Details', exact: true }).click();
  await expect(page.getByTestId('release-title-input')).toHaveValue('Untitled jam');
  await expect(page.getByTestId('release-artist-name-input')).toHaveValue('E2E Artist');
  await expect(page.getByTestId('release-description-input')).toHaveValue('');
  await page.getByRole('button', { name: '3 Listening', exact: true }).click();
  await expect(page.getByTestId('release-access-select')).toHaveValue('');
  await expect(page.getByTestId('release-access-select').locator('option[value="human-free"]')).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Continue', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: '4 Review', exact: true }).click();
  await expect(page.getByTestId('publish-release-button')).toBeDisabled();
  await page.getByRole('button', { name: 'Choose listening access', exact: true }).click();
  await expect(page.getByTestId('release-access-select')).toHaveValue('');
  await page.getByRole('button', { name: '1 Music', exact: true }).click();
  await page.getByTestId('artist-audio-input').setInputFiles(path.join(fixtureDir, 'continuity-tone.mp3'));
  const preview = page.locator('audio[aria-label="Listen to your draft"]');
  await expect(preview).toHaveAttribute('src', /^blob:/);
  await expect(preview).toHaveJSProperty('paused', true);
  await expect(page.locator('.player-dock')).toContainText('Deterministic Classic Unlock');
  await expect(page.locator('.player-dock')).not.toContainText('continuity-tone');
  const draftUrl = await preview.getAttribute('src');
  const player = page.locator('audio.native-player-source').first();
  await expect(player).not.toHaveAttribute('src', draftUrl!);
  await player.evaluate(node => {
    const media = node as HTMLAudioElement;
    const pause = media.pause.bind(media);
    media.pause = () => {
      media.dataset.pausedByDraft = 'true';
      pause();
    };
  });
  await preview.evaluate(async node => {
    const media = node as HTMLAudioElement;
    media.muted = true;
    await media.play();
  });
  await expect(preview).toHaveJSProperty('paused', false);
  await expect(player).toHaveAttribute('data-paused-by-draft', 'true');
  await player.dispatchEvent('play');
  await expect(preview).toHaveJSProperty('paused', true);
  for (const width of [320, 1280]) {
    await page.setViewportSize({ width, height: width === 320 ? 844 : 800 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await preview.evaluate(node => node.scrollIntoView({ behavior: 'instant', block: 'center' }));
    await page.screenshot({ path: info.outputPath(`private-preview-${width}.png`), animations: 'disabled' });
  }
  await page.getByRole('button', { name: '2 Details', exact: true }).click();
  await expect(page.getByTestId('release-title-input')).toHaveValue('continuity-tone');
  await expect(preview).toHaveCount(0);
  expect((await readArtistPublishState(page))?.registerTrackTransactions).toBe(0);
});

test('an approval locks the reviewed credit and clears only the finished draft on confirmation', async ({ page }) => {
  await page.clock.install();
  await createArtistProfile(page, 'catalog-long-delay');
  await completeReleaseDraft(page);
  await page.getByTestId('publish-release-button').click();
  const dialog = page.getByRole('dialog', { name: 'Publication approved' });
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await page.getByRole('button', { name: '2 Details', exact: true }).click();
  await expect(page.getByTestId('release-artist-name-input')).toBeDisabled();
  await expect(page.getByTestId('release-title-input')).toBeDisabled();
  await expect(page.getByTestId('release-description-input')).toBeDisabled();
  await page.getByRole('button', { name: '1 Music', exact: true }).click();
  await expect(page.getByTestId('artist-audio-input')).toBeDisabled();
  await expect(page.getByTestId('artist-cover-input')).toBeDisabled();
  await page.getByRole('button', { name: '3 Listening', exact: true }).click();
  await expect(page.getByTestId('release-royalty-input')).toBeDisabled();
  await page.clock.runFor(90_000);
  await expect(page.locator('[data-task="releases"]')).toContainText('E2E Published Signal');
  await page.getByRole('button', { name: 'Publish a track', exact: true }).click();
  await expect(page.locator('.release-wizard')).not.toContainText('Track published');
  await expect(page.getByText('Audio missing', { exact: true })).toBeVisible();
  await expect(page.getByText('Generated cover', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '2 Details', exact: true }).click();
  await page.getByTestId('release-artist-name-input').fill('New credit');
  await expect(page.getByTestId('release-title-input')).toHaveValue('Untitled jam');
  await expect(page.getByTestId('release-description-input')).toHaveValue('');
  await page.clock.runFor(90_000);
  await expect(page.getByTestId('release-artist-name-input')).toHaveValue('New credit');
  expect((await readArtistPublishState(page))?.registerTrackTransactions).toBe(1);
});

test('artist setup consent expires when reconnecting a wallet', async ({ page }) => {
  await openArtistScenario(page, 'happy');
  await page.getByTestId('artist-name-input').fill('E2E Artist');
  const consent = page.getByRole('checkbox', { name: /shared listening.*people who join their rooms/i });
  await consent.check();
  await expect(page.getByTestId('create-artist-profile')).toBeEnabled();
  await page.getByRole('button', { name: 'Disconnect wallet', exact: true }).click();
  await expect(consent).not.toBeChecked();
  await page.getByRole('button', { name: /Use my account/i }).click();
  await page.getByRole('button', { name: /Use browser wallet/i }).click();
  await expect(consent).toBeEnabled();
  await expect(consent).not.toBeChecked();
  await expect(page.getByTestId('create-artist-profile')).toBeDisabled();
  expect((await readArtistPublishState(page))?.registerArtistTransactions ?? 0).toBe(0);
});

test('a returning artist can use their registered credit on another device and edit one draft independently', async ({ page }, testInfo) => {
  await createArtistProfile(page);
  await completeReleaseDraft(page);
  await page.getByTestId('publish-release-button').click();
  await expect(page.getByRole('dialog')).toContainText('Track published');
  // The fixture catalog survives a reload. Simulate a new device with no local profile.
  const key = 'dotify:artist-name:0x000000000000000000000000000000000000a711';
  await page.evaluate(storageKey => localStorage.removeItem(storageKey), key);
  await page.reload();
  await expect(page.locator('.studio-id h1')).toHaveText('E2E Artist');
  await page.getByRole('button', { name: 'Publish a track', exact: true }).click();
  await page.getByRole('button', { name: '2 Details', exact: true }).click();
  const field = page.getByTestId('release-artist-name-input');
  await expect(field).toHaveValue('E2E Artist');
  const description = page.getByTestId('release-description-input');
  await expect(description).toHaveAttribute('aria-invalid', 'false');
  await page.screenshot({ path: testInfo.outputPath('prefilled-credit.png'), animations: 'disabled' });
  await description.focus();
  await description.blur();
  await expect(description).toHaveAttribute('aria-invalid', 'true');
  await description.fill('A note from the artist');
  await expect(description).toHaveAttribute('aria-invalid', 'false');
  await field.fill('Maya & Noé');
  await page.getByRole('link', { name: 'Listener app', exact: true }).click();
  await page.goBack();
  await expect(field).toHaveValue('Maya & Noé');
  await expect(page.locator('.studio-id h1')).toHaveText('E2E Artist');
  expect(await page.evaluate(storageKey => localStorage.getItem(storageKey), key)).toBeNull();
  // A profile deliberately set on this device wins over the public credit.
  await page.evaluate(storageKey => localStorage.setItem(storageKey, 'Name on this device'), key);
  await page.reload();
  await expect(page.locator('.studio-id h1')).toHaveText('Name on this device');
  await page.getByRole('button', { name: 'Publish a track', exact: true }).click();
  await page.getByRole('button', { name: '2 Details', exact: true }).click();
  await expect(field).toHaveValue('Name on this device');
});

async function setStudioLanguage(page: Page, code: 'fr' | 'en') {
  await page.evaluate(async language => {
    const path = '/src/i18n/language.ts';
    (await import(/* @vite-ignore */ path)).setLanguage(language);
  }, code);
}

for (const width of [320, 390, 1280, 1440]) {
  test(`French Studio keeps artist text intact across language changes and catalog confirmation at ${width}px`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: width < 500 ? 844 : 800 });
    await page.addInitScript(() => localStorage.setItem('dotify.language', 'fr'));
    await page.clock.install();
    await openArtistScenario(page, 'catalog-long-delay');
    const capture = async (name: string) => {
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), name).toBe(true);
      const fullPage = name !== 'fr-approved' && name !== 'fr-released';
      // Position the fixed header at the start of the document for full-page evidence.
      if (fullPage) await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
      // Compare CSS widths across screens. A 3x phone profile would otherwise
      // encode a 3,840 px image for a 1,280 px layout at every step.
      await page.screenshot({ path: info.outputPath(`${name}.png`), animations: 'disabled', fullPage, scale: 'css' });
    };
    await expect(page.getByRole('heading', { name: 'Créer ton profil d’artiste' })).toBeVisible();
    // These strings also happen to be interface keys. User content stays verbatim.
    await page.getByTestId('artist-name-input').fill('Gift');
    await page.getByRole('checkbox', { name: /écoute partagée.*qui rejoignent leur salle/ }).check();
    await capture('fr-onboarding');
    await page.getByTestId('create-artist-profile').click();
    await expect(page.getByRole('dialog')).toContainText('Profil créé');
    await page.getByRole('button', { name: 'Fermer', exact: true }).click();
    for (const name of ['Aperçu', 'Revenus', 'Droits et soutiens', 'Titres']) {
      await page.getByRole('tab', { name, exact: true }).click();
      await expect(page.locator('.studio-id h1')).toHaveText('Gift');
      await expect(page.locator('.studio-id-sub')).toHaveText('0 titre');
      if (name === 'Revenus') await expect(page.getByRole('tab', { name: 'Dons et pourboires', exact: true })).toBeVisible();
      if (name === 'Titres') {
        await expect(page.getByText('0 titre', { exact: true })).toHaveCount(1);
        await expect(page.getByText('Ton premier titre apparaîtra ici.')).toBeVisible();
      }
      await capture(`fr-${name}`);
    }
    await page.getByRole('button', { name: 'Publier un titre', exact: true }).click();
    await page.getByTestId('artist-audio-input').setInputFiles(audioFixture);
    await expect(page.getByText('Son prêt', { exact: true })).toBeVisible();
    await page.getByTestId('artist-cover-input').setInputFiles(coverFixture);
    await expect(page.getByText('Pochette prête', { exact: true })).toBeVisible();
    const next = page.getByRole('button', { name: 'Continuer', exact: true });
    await next.click();
    const field = page.getByTestId('release-artist-name-input');
    await expect(field).toHaveValue('Gift');
    await expect(page.locator('.release-preview-card .access-badges')).toContainText('Accès à définir');
    await page.getByTestId('release-title-input').fill('Music');
    await page.getByTestId('release-description-input').fill('Check visibility');
    await capture('fr-credit');
    await setStudioLanguage(page, 'en');
    await expect(page.getByRole('button', { name: 'Continue', exact: true })).toBeVisible();
    await expect(field).toHaveValue('Gift');
    await setStudioLanguage(page, 'fr');
    await next.click();
    await expect(next).toBeDisabled();
    await expect(page.getByTestId('release-access-select').locator('option:checked')).toHaveText('Choisir l’accès');
    await expect(page.getByTestId('release-access-select').locator('option[value="human-free"]')).toBeDisabled();
    await capture('fr-access-choice');
    await page.getByTestId('release-access-select').selectOption('classic');
    await page.getByTestId('release-price-input').fill('0');
    await expect(page.getByTestId('release-price-input')).toHaveAccessibleDescription(/Indique un prix supérieur/);
    const price = page.getByTestId('release-price-input');
    await price.fill('0,7.5');
    await expect(price).toHaveAttribute('aria-invalid', 'true');
    await price.fill('1,');
    await expect(price).toHaveAttribute('aria-invalid', 'false');
    await setStudioLanguage(page, 'en');
    await expect(price).toHaveValue('1.');
    await setStudioLanguage(page, 'fr');
    await expect(price).toHaveValue('1,');
    await price.fill('0,75');
    await expect(price).toHaveAttribute('aria-invalid', 'false');
    await setStudioLanguage(page, 'en');
    await expect(price).toHaveValue('0.75');
    await setStudioLanguage(page, 'fr');
    await expect(price).toHaveValue('0,75');
    await capture('fr-listening');
    if (info.project.use.hasTouch) await next.tap();
    else await next.click();
    await expect(page.getByTestId('release-preflight-panel')).toContainText('Par Gift');
    await expect(page.getByTestId('release-preflight-panel').getByText('Conservation du titre', { exact: true })).toBeVisible();
    await expect(page.getByTestId('release-preflight-panel')).toContainText('0,75 PAS');
    await expect(page.getByTestId('release-value-flow')).toContainText('Tu reçois');
    await expect(page.locator('.release-review')).toContainText('Music');
    await capture('fr-review');
    await page.getByRole('button', { name: 'Publier ce titre', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Publication approuvée' });
    await expect(dialog.getByRole('timer')).toContainText(/Vérification dans [1-5] s/);
    await page.clock.runFor(60_000);
    await expect(dialog).toContainText('plus de temps');
    await expect(dialog.getByRole('timer')).toContainText('depuis l’approbation');
    await capture('fr-approved');
    await dialog.getByRole('button', { name: 'Fermer', exact: true }).click();
    await page.clock.runFor(31_000);
    await expect(page.getByRole('button', { name: 'Suivre la publication · Titre publié' })).toBeVisible();
    await expect(page.locator('[data-task="releases"]')).toContainText('Music');
    await capture('fr-released');
    await page.getByRole('button', { name: 'Suivre la publication · Titre publié' }).click();
    const success = page.getByRole('dialog', { name: 'Titre publié' });
    await expect(success.getByText('Temps de publication')).toBeVisible();
    await success.getByText('Détails techniques').click();
    await expect(success.getByText('Apparition au catalogue')).toBeVisible();
    await expect(success.getByRole('button', { name: 'Copier les durées sans données personnelles' })).toBeVisible();
    await capture('fr-publication-timings');
    expect((await readArtistPublishState(page))?.registerTrackTransactions).toBe(1);
  });
}

for (const french of [true, false]) {
  test(`Studio privately reads installed tools ${french ? 'FR' : 'EN'}`, async ({ page }, info) => {
    const api = process.env.VITE_DOTIFY_API_URL;
    test.skip(!api || process.env.VITE_DOTIFY_ARTIST_INVENTORY !== 'true', 'Opt-in technical inventory');
    await page.setViewportSize({ width: french ? 320 : 1280, height: 824 });
    const artist = '0x000000000000000000000000000000000000a711';
    await page.addInitScript(
      ({ api, artist, french }) => {
        localStorage.setItem('dotify.language', french ? 'fr' : 'en');
        localStorage.setItem(
          'dotify:session:v2:' + encodeURIComponent(api) + ':' + artist + ':420420417:eip191',
          JSON.stringify({ token: 'studio-artist-local-fixture', expiresAt: new Date(Date.now() + 3600000).toISOString() })
        );
      },
      { api: api!, artist, french }
    );
    let reads = 0;
    await page.route('**/api/artist/modules', async route => {
      expect(route.request().headers().authorization).toBe('Bearer studio-artist-local-fixture');
      const observedAt = Date.now() - 4000;
      reads++;
      await route.fulfill({
        json: {
          artist: reads === 2 ? E2E_ARTIST_COLLISION_RUNTIME : artist,
          runtime: E2E_ARTIST_RUNTIME,
          admin: french ? E2E_ARTIST_COLLISION_RUNTIME : artist,
          chainId: 420420417,
          metadata: french ? 'missing' : 'installed',
          contributions: 'installed',
          transferPending: french,
          block: 25,
          observedAt,
          expiresAt: observedAt + 3600000
        }
      });
    });
    if (french) {
      await openArtistScenario(page, 'happy');
      await page.getByTestId('artist-name-input').fill('E2E Artist');
      await page.getByRole('checkbox', { name: /écoute partagée.*qui rejoignent leur salle/ }).check();
      await page.getByTestId('create-artist-profile').click();
      await page.getByRole('button', { name: 'Fermer', exact: true }).click();
    } else await createArtistProfile(page);
    await page.getByRole('tab', { name: french ? 'Aperçu' : 'Overview', exact: true }).click();
    const panel = page.locator('.studio-tools');
    await panel.locator('summary').click();
    expect(reads).toBe(0);
    await panel.getByRole('button').click();
    await expect(panel).toContainText(french ? 'Un transfert est en attente' : 'You approve technical updates');
    await expect(panel).toContainText(french ? 'Définir le partage' : 'Set how support is shared');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await panel.screenshot({ path: info.outputPath('studio-tools.png'), animations: 'disabled' });
    await panel.getByRole('button').click();
    await expect(panel).toContainText(french ? 'Aucune vérification récente' : 'No recent check available');
    await expect(panel.locator('code')).toHaveCount(0);
    expect((await readArtistPublishState(page))?.registerTrackTransactions).toBe(0);
    expect(reads).toBe(2);
  });
}

test('Studio checks a first storage allowance before publication', async ({ page }) => {
  const api = process.env.VITE_DOTIFY_API_URL;
  test.skip(!api || process.env.VITE_DOTIFY_ARTIST_ALLOWANCE !== 'true' || process.env.VITE_DOTIFY_ARTIST_RENEWALS !== 'true', 'Opt-in artist storage');
  await page.setViewportSize({ width: 375, height: 812 });
  await page.addInitScript(origin => {
    const key = 'dotify:session:v2:' + encodeURIComponent(origin) + ':0x000000000000000000000000000000000000a711:420420417:eip191';
    localStorage.setItem(key, JSON.stringify({ token: 'artist-fixture', expiresAt: new Date(Date.now() + 3600000).toISOString() }));
  }, api!);
  let checks = 0;
  await page.route('**/api/artist/availability', async route => {
    expect(route.request().headers().authorization).toBe('Bearer artist-fixture');
    const status = ['allowance', 'fits', 'shortfall'][checks++];
    await route.fulfill({
      json: {
        observedAt: Date.now() - 1000,
        tracks: [],
        drafts: [{ runtime: E2E_ARTIST_RUNTIME, status, months: 6, bytes: 30100000, operations: 124, renewals: 12 }]
      }
    });
  });
  await createArtistProfile(page);
  await completeReleaseDraft(page, { hosted: true });
  const panel = page.locator('.track-conservation');
  const check = panel.getByRole('button', { name: 'Check allowance' });
  await expect(check).toBeVisible();
  expect(checks).toBe(0);
  await check.click();
  await expect(panel).toContainText('No storage allowance found');
  await expect(panel).toContainText('6 months · 12 estimated renewals');
  await expect(panel).toContainText('30.1 MB');
  await expect(panel.getByRole('button', { name: 'Request app storage' })).toHaveCount(0);
  await check.click();
  await expect(panel).toContainText('covers the estimated start');
  await check.click();
  await expect(panel).toContainText('Check again later or contact Dotify');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  expect((await readArtistPublishState(page))?.uploadRequests).toEqual({ audio: 0, cover: 0, metadata: 0 });
});

function storageOptions(start: number, estimates = true) {
  return [6, 12].map(months => {
    const d = new Date(start),
      day = d.getUTCDate();
    d.setUTCMonth(d.getUTCMonth() + months, 1);
    d.setUTCDate(Math.min(day, new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate()));
    return { months, until: d.getTime(), cycles: months * 2, observedBlock: 10, reviewBlock: 4000000, ...(estimates ? { reviewGrant: months === 12 } : {}) };
  });
}

async function switchStudioToFrench(page: Page) {
  await page.evaluate(() => {
    localStorage.setItem('dotify.language', 'fr');
    window.dispatchEvent(new StorageEvent('storage', { key: 'dotify.language', storageArea: localStorage }));
  });
}

test('Studio extends an artist plan from its current date, keeping the allowance review separate from confirmation', async ({ page }, info) => {
  const api = process.env.VITE_DOTIFY_API_URL;
  test.skip(!api || process.env.VITE_DOTIFY_ARTIST_RENEWALS !== 'true', 'Opt-in artist storage');
  await page.addInitScript(origin => {
    const key = 'dotify:session:v2:' + encodeURIComponent(origin) + ':0x000000000000000000000000000000000000a711:420420417:eip191';
    localStorage.setItem(key, JSON.stringify({ token: 'artist-fixture', expiresAt: new Date(Date.now() + 3600000).toISOString() }));
  }, api!);
  let observedAt = Date.now() - 1000;
  const siblingUntil = observedAt + 60000;
  const previousUntil = observedAt + 5 * 86400000;
  const runtime = E2E_ARTIST_RUNTIME;
  const options = storageOptions(previousUntil).map(o => ({ ...o, cycles: o.cycles + 1 }));
  let hash = '';
  const changes: unknown[] = [];
  await page.route('**/api/artist/availability', async route => {
    const plans = changes.length ? [{ hash, months: 12, until: options[1].until, accepted: true, holdUntil: null }] : [];
    await route.fulfill({
      json: {
        observedAt,
        tracks: [
          { runtime, hash, until: previousUntil, status: 'scheduled', reviewWindow: 7 },
          { runtime, hash: '0x' + 'bc'.repeat(32), until: siblingUntil, status: observedAt >= siblingUntil ? 'ended' : 'scheduled' }
        ],
        drafts: [{ runtime, status: 'shortfall', months: 6, bytes: 30100000, operations: 124, renewals: 12 }],
        choices: [{ runtime, plans, options: [], extensions: [{ hash, options }] }]
      }
    });
  });
  await page.route('**/api/artist/availability/plan', async route => {
    expect(route.request().headers().authorization).toBe('Bearer artist-fixture');
    changes.push(route.request().postDataJSON());
    await route.fulfill({ json: {} });
  });
  await createArtistProfile(page);
  await completeReleaseDraft(page, { hosted: true });
  await page.getByTestId('publish-release-button').click();
  await expect(page.getByRole('dialog')).toContainText('Track published');
  const before = (await readArtistPublishState(page))!;
  hash = before.tracks[0].hash;
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await page.setViewportSize({ width: 320, height: 820 });
  const panel = page.locator('.track-conservation');
  await panel.getByRole('button', { name: 'Check renewal' }).click();
  const confirm = panel.getByRole('button', { name: 'Extend my plan' });
  await expect(confirm).toHaveAccessibleDescription('Your current allowance looks sufficient for 6 months.');
  await panel.getByRole('button', { name: '12 months' }).click();
  await expect(confirm).toHaveAccessibleDescription('Your allowance may not cover 12 months. Review it with Dotify.');
  await expect(panel).toContainText('The extra time starts on your review date');
  expect(changes).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await panel.screenshot({ path: info.outputPath('extension-en.png') });
  // A sibling reaches its date while this review is open. Retire the
  // account estimate, despite the ten-minute observation still being fresh.
  await page.clock.setFixedTime(new Date(siblingUntil));
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(confirm).toHaveCount(0, { timeout: 3000 });
  await expect(panel).not.toContainText('Your allowance may not cover');
  expect(changes).toEqual([]);
  observedAt = siblingUntil;
  await panel.getByRole('button', { name: 'Check renewal' }).click();
  await expect(confirm).toHaveAccessibleDescription('Your current allowance looks sufficient for 6 months.');
  await panel.getByRole('button', { name: '12 months' }).click();
  await confirm.click();
  const review = panel.locator('.storage-choice');
  const reviewDate = (locale: string) => new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeZone: 'UTC' }).format(options[1].until);
  await expect(review).toContainText(`New review date · ${reviewDate('en-US')}`);
  await expect(review.getByRole('button')).toHaveCount(0);
  await expect(confirm).toHaveCount(0);
  await switchStudioToFrench(page);
  await expect(review).toContainText(`Nouvelle date de révision · ${reviewDate('fr-FR')}`);
  await expect(review.getByRole('button')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  expect(changes).toEqual([{ action: 'extend', months: 12, runtime, hash, previousUntil, observedAt }]);
  expect((await readArtistPublishState(page))?.uploadRequests).toEqual(before.uploadRequests);
});

test('Studio holds an artist budget for this recording, then releases it without an upload', async ({ page }, info) => {
  const api = process.env.VITE_DOTIFY_API_URL;
  test.skip(!api || process.env.VITE_DOTIFY_ARTIST_ALLOWANCE !== 'true' || process.env.VITE_DOTIFY_ARTIST_RENEWALS !== 'true', 'Opt-in artist storage');
  await page.setViewportSize({ width: 320, height: 780 });
  await page.addInitScript(origin => {
    const key = 'dotify:session:v2:' + encodeURIComponent(origin) + ':0x000000000000000000000000000000000000a711:420420417:eip191';
    localStorage.setItem(key, JSON.stringify({ token: 'artist-fixture', expiresAt: new Date(Date.now() + 2 * 86400000).toISOString() }));
  }, api!);
  let observedAt = Date.now() - 1000;
  let status = 'fits';
  let estimates = true;
  const options = () =>
    storageOptions(observedAt, estimates).map(o => ({ ...o, forecast: { operations: 40 * (o.cycles + 1), bytes: 30100000 * (o.cycles + 1) } }));
  const firstObservation = observedAt;
  const firstDeadline = firstObservation + 123 + 86400000;
  // Track A is already accepted. A lapsed grant exposes only draft B
  // in the planning controls, while A stays in the artist's track list.
  const accepted = { hash: '0x' + 'aa'.repeat(32), months: 6, until: storageOptions(firstObservation - 86400000)[0].until, accepted: true, holdUntil: null };
  let holds: object[] = [];
  const plans = (state: string) => (state === 'allowance' || state === 'review' ? holds : [accepted, ...holds]);
  let selectedHash = '';
  const actions: unknown[] = [];
  let rejectOldRelease: (() => void) | undefined;
  await page.route('**/api/artist/availability', async route => {
    await route.fulfill({
      json: {
        observedAt,
        tracks: [{ runtime: E2E_ARTIST_RUNTIME, hash: accepted.hash, until: accepted.until, status: 'scheduled' }],
        drafts: [{ runtime: E2E_ARTIST_RUNTIME, status, months: 6, bytes: 30100000, operations: 124, renewals: 12 }],
        choices: [{ runtime: E2E_ARTIST_RUNTIME, plans: plans(status), extensions: [], options: holds.length || status !== 'fits' ? [] : options() }]
      }
    });
  });
  await page.route('**/api/artist/availability/plan', async route => {
    const request = route.request();
    expect(request.headers().authorization).toBe('Bearer artist-fixture');
    const input = request.postDataJSON();
    expect(input).toMatchObject({ runtime: E2E_ARTIST_RUNTIME, previousUntil: null, months: 12, observedAt });
    expect(input.hash).toMatch(/^0x[0-9a-f]{64}$/);
    expect(input.hash).not.toBe(accepted.hash);
    selectedHash ||= input.hash;
    actions.push(input);
    if (actions.length === 3) {
      status = 'shortfall';
      await route.fulfill({ status: 409, json: {} });
      return;
    }
    if (input.action === 'release' && actions.length === 4) {
      await new Promise<void>(resolve => {
        rejectOldRelease = resolve;
      });
      await route.fulfill({ status: 409, json: {} });
      return;
    }
    const checkedStatus = status;
    if (input.action === 'reserve') {
      holds = [{ hash: input.hash, accepted: false, months: 12, holdUntil: firstDeadline, until: options()[1].until }];
      observedAt += 500;
      status = 'allowance';
    } else {
      status = 'fits';
      holds = [];
    }
    await route.fulfill({ json: { plans: plans(checkedStatus) } });
  });
  await createArtistProfile(page);
  await completeReleaseDraft(page, { hosted: true });
  const panel = page.locator('.track-conservation');
  const checkHold = async (locale: 'en-US' | 'fr-FR', deadline: number) => {
    const date = await page.evaluate(({ locale, deadline }) => new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(deadline), {
      locale,
      deadline
    });
    const french = locale === 'fr-FR';
    const release = panel.getByRole('button', { name: french ? 'Annuler la réservation' : 'Release draft hold', exact: true });
    const description = french
      ? `Brouillon réservé jusqu’au ${date} (heure locale). Dotify assure l’envoi. L’annulation préserve les renouvellements des autres titres.`
      : `Draft reserved until ${date} (local time). Dotify handles the upload. Releasing this hold won’t affect renewals for other tracks.`;
    await expect(release).toHaveAccessibleDescription(description);
    await expect(panel.locator('.storage-choice p')).toHaveText([description]);
    await expect(panel).not.toContainText(/Planned through|Conservation prévue|New review date|Nouvelle date de révision/);
    expect(
      await release.evaluate(button => {
        const { left, right, height } = button.getBoundingClientRect();
        return (
          left >= 0 && right <= innerWidth && height >= 44 && button.scrollWidth <= button.clientWidth && document.documentElement.scrollWidth <= innerWidth
        );
      })
    ).toBe(true);
    return release;
  };
  await panel.getByRole('button', { name: 'Check allowance' }).click();
  const note = panel.locator('.storage-choice [aria-live="polite"]');
  await expect(note).toHaveText('Your current allowance looks sufficient for 6 months.');
  const year = panel.getByRole('button', { name: '12 months' });
  await year.press('Enter');
  await expect(year).toHaveAttribute('aria-pressed', 'true');
  await expect(note).toHaveText('Your allowance may not cover 12 months. Review it with Dotify.');
  await expect(panel).toContainText('752.5 MB');
  await expect(panel).toContainText('starting budget');
  await expect(panel).not.toContainText('Each renewal still depends');
  await expect(panel.getByRole('button', { name: 'Reserve for 24 hours' })).toHaveAccessibleDescription(await note.innerText());
  expect(actions).toEqual([]);
  await panel.screenshot({ path: info.outputPath('period-en.png') });
  await expect(panel).toContainText('24 renewals');
  await panel.getByRole('button', { name: 'Reserve for 24 hours' }).click();
  const releaseDraft = await checkHold('en-US', firstDeadline);
  await expect(panel).toContainText('No storage allowance found');
  await expect(panel.getByRole('group', { name: 'Storage period' })).toHaveCount(0);
  await expect(panel.getByRole('button')).toHaveCount(2);
  await panel.screenshot({ path: info.outputPath('hold-allowance-en.png') });
  await releaseDraft.press('Enter');
  await expect(panel.getByRole('status')).toContainText('This draft’s hold was released.');
  const target = { runtime: E2E_ARTIST_RUNTIME, hash: selectedHash, months: 12, previousUntil: null };
  expect(actions).toEqual([
    { ...target, action: 'reserve', observedAt: firstObservation },
    { ...target, action: 'release', observedAt, holdUntil: firstDeadline }
  ]);
  const check = panel.getByRole('button', { name: 'Check allowance' });
  await check.click();
  // An earlier server may still return the same positive observation.
  await expect(panel.getByRole('status')).toContainText('This draft’s hold was released.');
  await expect(panel).not.toContainText('covers the estimated start');
  await expect(panel.getByRole('button', { name: 'Reserve for 24 hours' })).toHaveCount(0);
  status = 'released';
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await check.click();
  await expect(panel.getByRole('status')).toContainText('A draft hold was released.');
  await expect(panel.getByRole('status')).toHaveCount(1);
  await expect(panel.getByRole('button')).toHaveCount(1);
  await panel.screenshot({ path: info.outputPath('released.png') });
  observedAt += 10;
  status = 'fits';
  estimates = false;
  await check.click();
  await expect(note).toHaveText('We can’t confirm your allowance for 6 months yet. Check again after the next update.');
  await panel.getByRole('button', { name: '12 months' }).click();
  await panel.getByRole('button', { name: 'Reserve for 24 hours' }).click();
  await expect(panel).toContainText('couldn’t confirm the change');
  expect(actions[2]).toEqual({ ...target, action: 'reserve', observedAt });
  await expect(panel).not.toContainText('covers the estimated start');
  await expect(panel.getByRole('button')).toHaveCount(1);
  await switchStudioToFrench(page);
  await expect(panel).toContainText('Modification à confirmer');
  await panel.getByRole('button', { name: 'Vérifier le quota' }).click();
  await expect(panel).toContainText('Réessaie plus tard ou contacte Dotify');
  await expect(panel.getByRole('button')).toHaveCount(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await panel.screenshot({ path: info.outputPath('shortfall-fr.png') });
  // The next day, another hold on this recording is about to expire.
  observedAt += 86400000;
  await page.clock.setFixedTime(new Date(observedAt));
  status = 'review';
  const refresh = panel.getByRole('button', { name: 'Vérifier le quota' });
  estimates = true;
  const heldUntil = observedAt + 60000;
  const pending = { hash: selectedHash, accepted: false, months: 12, holdUntil: heldUntil, until: storageOptions(heldUntil - 86400000)[1].until };
  holds = [pending];
  await refresh.click();
  const release = await checkHold('fr-FR', heldUntil);
  await expect(panel).toContainText('Fais le point sur le stockage avec Dotify');
  await expect(panel.getByRole('button')).toHaveCount(2);
  await panel.screenshot({ path: info.outputPath('hold-review-fr-320.png') });
  await page.setViewportSize({ width: 1280, height: 900 });
  await panel.screenshot({ path: info.outputPath('hold-review-fr.png') });
  // A fresh grant allows a rebooking. One observation spans both holds.
  status = 'fits';
  observedAt += 1000;
  await page.clock.setFixedTime(new Date(observedAt));
  await refresh.click();
  await expect(panel).toContainText('Ton quota suffit pour démarrer.');
  await expect(release).toBeVisible();
  // A slow release leaves this tab before expiry. The server sees
  // a replacement booked by a second tab before that release arrives.
  await release.click();
  await expect.poll(() => !!rejectOldRelease).toBe(true);
  expect(actions[3]).toEqual({ ...target, action: 'release', observedAt, holdUntil: heldUntil });
  await page.clock.setFixedTime(new Date(heldUntil));
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(release).toHaveCount(0);
  const nextDeadline = heldUntil + 77 + 86400000;
  await page.clock.setFixedTime(new Date(heldUntil + 500));
  holds = [{ ...pending, holdUntil: nextDeadline, until: options()[1].until }];
  rejectOldRelease!();
  await expect(panel).toContainText('Modification à confirmer');
  await expect(panel).not.toContainText('La réservation de ce brouillon est annulée.');
  await expect(release).toHaveCount(0);
  expect(actions).toHaveLength(4);
  await refresh.click();
  await checkHold('fr-FR', nextDeadline);
  await release.click();
  await expect(panel.getByRole('status')).toContainText('La réservation de ce brouillon est annulée.');
  expect(actions[4]).toEqual({ ...target, action: 'release', observedAt, holdUntil: nextDeadline });
  // A stale review must not bring back the released hold.
  status = 'review';
  holds = [{ ...pending, holdUntil: nextDeadline, until: options()[1].until }];
  await refresh.click();
  await expect(panel).toContainText('Fais le point sur le stockage avec Dotify');
  await expect(release).toHaveCount(0);
  await page.setViewportSize({ width: 320, height: 780 });
  observedAt = heldUntil + 1000;
  holds = [];
  status = 'fits';
  await page.clock.setFixedTime(new Date(observedAt));
  await refresh.click();
  const reserve = panel.getByRole('button', { name: 'Réserver pour 24 h' });
  await expect(reserve).toBeVisible();
  await panel.getByRole('button', { name: '12 mois' }).press('Space');
  await expect(panel).toContainText('752,5 Mo');
  await expect(panel).toContainText('budget de départ');
  await expect(note).toHaveText('Ton quota risque de ne pas couvrir ces 12 mois. Fais le point avec Dotify.');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await panel.screenshot({ path: info.outputPath('period-fr.png') });
  await panel.getByRole('button', { name: '6 mois' }).click();
  await expect(note).toHaveText('Ton quota actuel devrait suffire pour 6 mois.');
  await expect(panel).not.toContainText('Fais le point avec Dotify.');
  let sessions = 0;
  await page.route('**/api/auth/**', async route => {
    sessions++;
    await route.fulfill({ status: 401, json: {} });
  });
  await page.evaluate(origin => {
    localStorage.removeItem('dotify:session:v2:' + encodeURIComponent(origin) + ':0x000000000000000000000000000000000000a711:420420417:eip191');
  }, api!);
  // A suspended page can resume with its expiry timer still queued.
  await page.clock.setFixedTime(new Date(observedAt + 600000));
  await reserve.click();
  await expect(reserve).toHaveCount(0);
  expect(sessions).toBe(0);
  expect(actions).toHaveLength(5);
  expect((await readArtistPublishState(page))?.uploadRequests).toEqual({ audio: 0, cover: 0, metadata: 0 });
});

async function checkPublishedTrack(page: Page, info: TestInfo, generatedCover: boolean) {
  const origin = process.env.VITE_DOTIFY_API_URL;
  test.skip(!origin || process.env.VITE_DOTIFY_ARTIST_RENEWALS !== 'true', 'Opt-in artist storage');
  await page.setViewportSize({ width: 1280, height: 950 });
  await page.addInitScript(api => {
    const key = 'dotify:session:v2:' + encodeURIComponent(api) + ':0x000000000000000000000000000000000000a711:420420417:eip191';
    localStorage.setItem(key, JSON.stringify({ token: 'artist-fixture', expiresAt: new Date(Date.now() + 3600000).toISOString() }));
  }, origin!);
  let published = '';
  let usesFallback = false;
  let invalid = false;
  await page.route('**/api/artist/availability', async route => {
    expect(route.request().method()).toBe('GET');
    expect(route.request().headers().authorization).toBe('Bearer artist-fixture');
    const part = { total: 1, retained: 1, scheduled: 1, prepaid: 1 };
    const cover = usesFallback ? { total: 0, retained: 0, scheduled: 0, prepaid: 0 } : part;
    const until = Date.now() + 86400000 * 181;
    await route.fulfill({
      json: {
        observedAt: Date.now() - 4000,
        tracks: [
          {
            runtime: E2E_ARTIST_RUNTIME,
            hash: published,
            until,
            status: 'approval',
            coverage: {
              head: 7400,
              expires: 195300,
              // Both grants outlast the chosen term. Only the first balance falls short.
              grantEnd: 3000000,
              bytes: 10260000,
              shared: 1,
              all: { total: 41 + cover.total, retained: 41 + cover.retained, scheduled: 39 + cover.scheduled, prepaid: invalid ? 44 : 1 + cover.prepaid },
              files: { audio: { total: 40, retained: 40, scheduled: 38, prepaid: 0 }, cover, metadata: part },
              budget: {
                titles: 2,
                distinct: 74,
                until,
                first: { operations: 2, bytes: 420000 },
                later: { operations: 884, bytes: 244620000 },
                reserve: { operations: 82, bytes: 24000000 },
                reviewGrant: !generatedCover
              }
            }
          }
        ]
      }
    });
  });
  await createArtistProfile(page);
  if (generatedCover) {
    await selectReleaseAudio(page, true);
    await expect(page.locator('audio.native-player-source').first()).toHaveJSProperty('paused', true);
    await expect(page.getByText('Generated cover', { exact: true })).toBeVisible();
    await completeTrackDetails(page, E2E_ARTIST_SHARE_PERCENT);
  } else await completeReleaseDraft(page, { hosted: true });
  await page.getByTestId('publish-release-button').click();
  await expect(page.getByRole('dialog')).toContainText('Track published');
  const state = (await readArtistPublishState(page))!;
  expect(state.uploadRequests).toEqual({ audio: 1, cover: generatedCover ? 0 : 1, metadata: 1 });
  published = state.tracks[0].hash;
  usesFallback = state.tracks[0].imageRef === `dotify:cover:${published.toLowerCase()}`;
  expect(usesFallback).toBe(generatedCover);
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  const panel = page.locator('.track-conservation');
  await panel.getByRole('button', { name: 'Check renewal' }).click();
  const details = panel.locator('.recording-coverage');
  const files = details.locator(':scope > summary');
  const review = files.getByText('Track files · Review allowance', { exact: true });
  await expect(files).toBeVisible();
  await expect(files).toHaveText(generatedCover ? /Track files · 10\.26/ : 'Track files · Review allowance', { useInnerText: true });
  await files.press('Enter');
  await expect(files).toBeFocused();
  await expect(review).toBeHidden();
  await expect(files).toHaveText(/Track files · 10\.26/, { useInnerText: true });
  await expect(details).toContainText('38/40');
  await expect(details.getByRole('row', { name: /Track details/ })).toContainText('1/1');
  if (generatedCover) {
    await expect(details.getByText('Generated cover · no file to renew')).toBeVisible();
    await expect(details).not.toContainText('0/0');
  } else {
    await expect(details.getByRole('row', { name: /Cover/ })).toContainText('1/1');
  }
  await expect(details).toContainText('Across 2 tracks');
  const englishWarning = details.getByText('Your allowance may not cover the full period. Review it with Dotify.', { exact: true });
  await expect(englishWarning).toHaveCount(generatedCover ? 0 : 1);
  if (!generatedCover) await expect(englishWarning).toBeVisible();
  await expect(details.getByText('Renewals may continue past this date.')).toBeVisible();
  await expect(details.getByText(/Estimates assume six seconds/)).toBeHidden();
  await expect(details).toContainText('One part is also used');
  expect(await details.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await details.screenshot({ path: info.outputPath('files-en.png') });
  await page.setViewportSize({ width: 320, height: 870 });
  await page.evaluate(() => {
    localStorage.setItem('dotify.language', 'fr');
    window.dispatchEvent(new StorageEvent('storage', { key: 'dotify.language', storageArea: localStorage }));
  });
  await expect(details).toContainText('Ton budget de stockage');
  if (generatedCover) {
    await expect(details.getByText('Pochette générée · aucun fichier à renouveler')).toBeVisible();
    await expect(details).not.toContainText('0/0');
  }
  await expect(details).toContainText('Pour 2 titres');
  const warning = details.getByText('Ton quota risque de ne pas suffire pour toute la période. Fais le point avec Dotify.', { exact: true });
  await expect(warning).toHaveCount(generatedCover ? 0 : 1);
  if (!generatedCover) await expect(warning).toBeVisible();
  await expect(englishWarning).toHaveCount(0);
  await expect(files).toHaveText(/Fichiers du titre · 10,26/, { useInnerText: true });
  await files.press('Enter');
  await expect(files).toHaveText(generatedCover ? /Fichiers du titre · 10,26/ : 'Fichiers du titre · Quota à vérifier', { useInnerText: true });
  await expect(warning).toBeHidden();
  expect(await details.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await panel.screenshot({ path: info.outputPath('files-closed-fr.png') });
  await files.press('Space');
  await expect(files).toBeFocused();
  await expect(files).toHaveText(/Fichiers du titre · 10,26/, { useInnerText: true });
  if (!generatedCover) await expect(warning).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  expect(await details.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await details.screenshot({ path: info.outputPath('files-fr.png') });
  await details.getByText('Détail du contrôle', { exact: true }).click();
  await expect(details.getByText(/Quota jusqu’au bloc/)).toBeVisible();
  await expect(details.getByText(/Le calcul prévoit six secondes par bloc/)).toBeVisible();
  invalid = true;
  await panel.getByRole('button').first().click();
  await expect(details).toHaveCount(0);
  expect((await readArtistPublishState(page))?.registerTrackTransactions).toBe(1);
}

test('a published track explains the whole recording, shared storage and a failed recheck', async ({ page }, info) => checkPublishedTrack(page, info, false));

test('a published track explains why its generated cover needs no renewal', async ({ page }, info) => checkPublishedTrack(page, info, true));

test('a published track explains a shared allowance in You and Studio through its review date at 320px in EN and FR', async ({ page }, info) => {
  const api = process.env.VITE_DOTIFY_API_URL?.replace(/\/$/, '');
  test.skip(!api || process.env.VITE_DOTIFY_ARTIST_RENEWALS !== 'true', 'Opt-in artist storage');
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 320, height: 844 });
  await createArtistProfile(page);
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  // Give the same artist two different recordings with one shared cover.
  for (const [file, title] of [
    [audioFixture, 'Morning Light'],
    [path.join(fixtureDir, 'continuity-tone.mp3'), 'Night Lines']
  ]) {
    await page.getByRole('tab', { name: 'Tracks', exact: true }).click();
    await button('Publish a track').click();
    await page.getByTestId('artist-audio-input').setInputFiles(file);
    await expect(page.getByText('Audio selected', { exact: true })).toBeVisible();
    await page.getByTestId('artist-cover-input').setInputFiles(coverFixture);
    await expect(page.getByText('Cover selected', { exact: true })).toBeVisible();
    await button('Continue').click();
    await page.getByTestId('release-title-input').fill(title);
    await page.getByTestId('release-description-input').fill('From the same session.');
    await button('Continue').click();
    await page.getByTestId('release-access-select').selectOption('free');
    await button('Continue').click();
    await page.getByTestId('publish-release-button').click();
    await expect(page.getByRole('dialog')).toContainText('Track published');
    await button('Close').click();
  }
  const published = (await readArtistPublishState(page))!;
  expect(published.tracks).toHaveLength(2);
  const first = published.tracks.find(track => track.title === 'Morning Light')!;
  const runtime = E2E_ARTIST_RUNTIME;
  const key = 'dotify:session:v2:' + encodeURIComponent(api!) + ':' + first.artistAddress!.toLowerCase() + ':420420417:eip191';
  let observedAt = Date.UTC(2027, 0, 2, 12);
  const day = 86400000;
  const review = observedAt + 60 * day;
  const last = review + 60 * day;
  let ended = false;
  let authRequests = 0;
  await page.route('**/api/auth/**', async route => {
    authRequests++;
    await route.fulfill({ status: 401, json: {} });
  });
  await page.route('**/api/artist/availability**', async route => {
    expect(route.request().method()).toBe('GET');
    expect(route.request().headers().authorization).toBe('Bearer artist-fixture');
    const part = { total: 1, retained: 1, scheduled: 1, prepaid: 1 };
    const remainingOnly = observedAt > review;
    const coverage = {
      head: remainingOnly ? 7420 : 7400,
      expires: 195300,
      grantEnd: 3000000,
      bytes: 10260000,
      shared: remainingOnly ? 0 : 1,
      all: { total: 3, retained: 3, scheduled: 3, prepaid: 3 },
      files: { audio: part, cover: part, metadata: part },
      budget:
        ended && !remainingOnly
          ? null
          : {
              titles: remainingOnly ? 1 : 2,
              distinct: remainingOnly ? 3 : 5,
              until: last,
              reviewGrant: true,
              first: { operations: 0, bytes: 0 },
              later: remainingOnly ? { operations: 12, bytes: 41040000 } : { operations: 36, bytes: 134000000 },
              reserve: remainingOnly ? { operations: 3, bytes: 10260000 } : { operations: 5, bytes: 20200000 }
            }
    };
    const tracks = published.tracks.map(({ hash }) => {
      const until = hash === first.hash ? review : last;
      const reached = ended && until === review;
      return {
        runtime,
        hash,
        until,
        status: reached ? 'ended' : 'scheduled',
        reviewWindow: !reached && until - observedAt <= 7 * day ? 7 : null,
        coverage: reached ? { ...coverage, shared: 1, budget: null } : coverage
      };
    });
    await route.fulfill({ json: { observedAt, tracks } });
  });
  const visit = async (fr: boolean) => {
    await page.clock.setFixedTime(new Date(observedAt));
    await page.evaluate(key => {
      localStorage.setItem(key, JSON.stringify({ token: 'artist-fixture', expiresAt: new Date(Date.now() + 3600000).toISOString() }));
    }, key);
    await page.getByRole('link', { name: fr ? 'Écouter' : 'Listener app', exact: true }).click();
    await button(fr ? 'Moi' : 'You').click();
  };
  const reminder = page.locator('.you-side .artist-storage-reminder');
  const panel = page.locator('.track-conservation');
  const inspect = async (fr: boolean) => {
    await button(fr ? 'Ouvrir le studio de E2E Artist' : 'Open E2E Artist Studio').click();
    await page.getByRole('tab', { name: fr ? 'Titres' : 'Tracks', exact: true }).click();
    await page.getByRole('tab', { name: /Morning Light/ }).click();
    await panel.getByRole('button', { name: fr ? 'Vérifier le suivi' : 'Check renewal' }).click();
  };
  const capture = async (name: string) => {
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    expect(await reminder.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
    await reminder.evaluate(node => node.scrollIntoView({ block: 'center', behavior: 'instant' }));
    await page.screenshot({ path: info.outputPath(name + '.png'), animations: 'disabled' });
  };
  await visit(false);
  await expect(reminder).toHaveText('Check your allowance in Studio.');
  await capture('allowance-en');
  await button('Settings').click();
  await page.getByRole('radio', { name: 'Français' }).check();
  await page.keyboard.press('Escape');
  await expect(reminder).toHaveText('Vérifie ton quota dans le Studio.');
  await capture('allowance-fr');
  await inspect(true);
  await panel.locator('.recording-coverage > summary').press('Enter');
  await expect(panel.getByText(/Pour 2 titres/)).toBeVisible();
  await expect(panel.getByText('Ton quota risque de ne pas suffire pour toute la période. Fais le point avec Dotify.')).toBeVisible();

  // Return signed in just before one title reaches its date. Its sibling has
  // 60 days left, but the common estimate must retire on this first date.
  observedAt = review - 60000;
  await visit(true);
  await expect(reminder).toHaveText('Vérifie ton quota dans le Studio. Conservation à vérifier avant le 3 mars 2027.');
  await capture('allowance-and-date-fr');
  ended = true;
  await page.clock.setFixedTime(new Date(review));
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(reminder).toHaveCount(0);
  await button('Musique').click();
  await button('Moi').click();
  await expect(reminder).toHaveText('Échéance atteinte. Les renouvellements peuvent continuer.');
  await button('Réglages').click();
  await page.getByRole('radio', { name: 'English' }).check();
  await page.keyboard.press('Escape');
  await expect(reminder).toHaveText('Review date reached. Renewals may continue.');
  await inspect(false);
  await expect(panel.getByRole('status')).toHaveText('Review date reached. Renewals may continue. Check your account with Dotify.');
  await expect(panel.locator('.coverage-estimate, .storage-choice')).toHaveCount(0);
  await switchStudioToFrench(page);
  await expect(panel.getByRole('status')).toHaveText('Échéance atteinte. Les renouvellements peuvent continuer. Fais le point avec Dotify sur ton quota.');
  await expect(panel.getByRole('button')).toHaveCount(1);
  await expect(panel.getByRole('button')).toHaveAccessibleName('Vérifier le suivi');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await panel.screenshot({ path: info.outputPath('review-reached-fr.png'), animations: 'disabled' });

  // Only Night Lines has a new allowance estimate. Morning Light still
  // needs review and the grant must not count as another track.
  observedAt = review + 60000;
  await visit(true);
  await expect(reminder).toHaveText('Échéance atteinte. Les renouvellements peuvent continuer. Vérifie ton quota dans le Studio.');
  await capture('review-and-allowance-fr');
  await button('Réglages').click();
  await page.getByRole('radio', { name: 'English' }).check();
  await page.keyboard.press('Escape');
  await expect(reminder).toHaveText('Review date reached. Renewals may continue. Check your allowance in Studio.');
  await capture('review-and-allowance-en');
  expect(authRequests).toBe(0);
  expect((await readArtistPublishState(page))?.registerTrackTransactions).toBe(2);
});

test('artist can create a runtime, publish a release, and see it in the listener catalog', async ({ page }, info) => {
  await createArtistProfile(page);
  await completeReleaseDraft(page);

  const reviewDetails = page.locator('.release-technical-review');
  await reviewDetails.getByText('Technical details').press('Enter');
  await expect(reviewDetails.getByRole('link', { name: /a712$/i })).toHaveAttribute('href', new RegExp(`/address/${E2E_ARTIST_RUNTIME}$`, 'i'));
  await expect(reviewDetails).toContainText('Encrypted audio, cover art and track details');
  await reviewDetails.getByText('Technical details').press('Enter');

  await page.getByTestId('publish-release-button').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Track published');
  await expect(dialog).toContainText('Visible in Dotify');
  await expect(dialog.getByText('Technical details')).toBeVisible();
  await expect(dialog.getByText('Artist space record', { exact: true })).not.toBeVisible();

  const publishState = await readArtistPublishState(page);
  expect(publishState?.runtimeCreated).toBe(true);
  expect(publishState?.registerArtistTransactions).toBe(1);
  expect(publishState?.registerTrackTransactions).toBe(1);
  expect(publishState?.uploadRequests).toEqual({ audio: 1, cover: 1, metadata: 1 });
  expect(publishState?.devAccountFallbackUsed).toBe(false);

  await page.getByRole('button', { name: 'Close', exact: true }).click();
  // Confirmation itself leaves the editor. No manual tab change or refresh.
  await expect(page.locator('[data-task="releases"]')).toBeVisible();
  await expect(page.locator('[data-task="releases"]')).toContainText('E2E Published Signal');
  await expect(page.getByTestId('publish-release-button')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Save access', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Manage rights', exact: true }).click();
  await expect(page.getByRole('tab', { name: 'Rights & support', exact: true })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('button', { name: 'Save access', exact: true })).toBeDisabled();
  const accessMode = page.getByRole('combobox', { name: 'Who can listen', exact: true });
  await expect(accessMode).toBeFocused();
  await expect(accessMode).toHaveAccessibleDescription('Anyone who can play this track can host it live. Guests need their own access to replay it alone.');
  await accessMode.selectOption('free');
  await expect(page.getByRole('button', { name: 'Save access', exact: true })).toBeEnabled();
  expect((await readArtistPublishState(page))?.registerTrackTransactions).toBe(1);
  await page.getByRole('button', { name: 'Prepare worksheet' }).click();
  const sheet = page.getByRole('region', { name: 'Private rights worksheet' });
  await sheet.getByLabel('Intended administrator').fill('SACEM');
  await sheet.getByLabel('Writers and composers').fill('Studio test composer');
  const listening = page.getByRole('radio', { name: 'Listening' });
  await listening.focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('radio', { name: 'Agreements' })).toBeChecked();
  await expect(page.getByRole('region', { name: 'Track support agreements' })).toBeVisible();
  await expect(sheet).toBeHidden();
  await page.getByRole('radio', { name: 'Gifts & tips' }).check();
  const purpose = page.locator('.contribution-policy').getByLabel('Purpose', { exact: true });
  await purpose.fill('Our music school');
  await listening.check();
  await expect(accessMode).toHaveValue('free');
  await expect(sheet.getByLabel('Writers and composers')).toHaveValue('Studio test composer');
  await page.getByRole('radio', { name: 'Gifts & tips' }).check();
  await expect(purpose).toHaveValue('Our music school');
  await listening.check();
  await sheet.getByRole('button', { name: 'Preview private file' }).click();
  const worksheet = JSON.parse(await sheet.getByLabel('Prepared file').inputValue());
  expect(worksheet.status).toBe('prepared');
  expect(worksheet.composition.declaredContributors).toBe('Studio test composer');
  expect(worksheet.mandate.intendedAdministrator).toBe('SACEM');
  expect(worksheet.release.title).toBe('E2E Published Signal');
  expect(worksheet).not.toHaveProperty('royalties');
  const preparingDownload = page.waitForEvent('download');
  await sheet.getByRole('button', { name: 'Save private file' }).click();
  expect((await preparingDownload).suggestedFilename()).toBe('dotify-private-rights.json');
  await sheet.getByRole('button', { name: 'Discard worksheet' }).click();
  await sheet.getByRole('button', { name: 'Prepare worksheet' }).click();
  await expect(sheet.getByLabel('Intended administrator')).toHaveValue('');
  await sheet.getByRole('button', { name: 'Discard worksheet' }).click();
  await page.screenshot({ path: info.outputPath('studio-rights.png'), animations: 'disabled', fullPage: true });

  await page.goto('/');
  const publishedCard = page.getByTestId('track-card').filter({ hasText: 'E2E Published Signal' });
  await expect(publishedCard).toContainText('E2E Artist');
  await expect(publishedCard).toContainText(`0.75 ${E2E_NATIVE_PAYMENT_SYMBOL}`);
  await expect(publishedCard.getByTestId('track-card-open')).toHaveAccessibleName(new RegExp(`0.75 ${E2E_NATIVE_PAYMENT_SYMBOL}`));
  await publishedCard.getByRole('button', { name: 'E2E Artist', exact: true }).click();
  await page.route('**/ipfs/e2e-artist-metadata-cid', route =>
    route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({
        schema: 'dotify.track.v2',
        createdAt: '2026-10-11T10:00:00.000Z',
        assets: { audioCID: 'Qm' + 'a'.repeat(44), coverCID: 'e2e-artist-cover-cid', encrypted: true },
        track: {
          contentHash: publishState?.tracks[0].hash,
          title: 'E2E Published Signal',
          artistName: 'E2E Artist',
          description: 'A deterministic artist publish e2e release.',
          durationSeconds: 42,
          accessMode: 'classic',
          priceDot: '0.75',
          requiredPersonhood: 'None',
          zone: 'Studio'
        },
        editorial: {
          releaseKind: 'album-track',
          projectTitle: 'E2E Night Lines',
          version: '',
          releaseDate: '2026',
          genres: ['Soul', 'Electronic'],
          languages: [],
          credits: [{ name: 'E2E Artist', role: 'producer' }],
          label: '',
          productionLocation: '',
          explicitContent: false,
          isrc: '',
          copyrightNotice: '',
          masterNotice: ''
        },
        royalties: [],
        settlement: { target: 'evm', royaltyBps: 7250, pricePlanck: '750000000000' }
      })
    })
  );
  const release = page.locator('.artist-release-card').filter({ hasText: 'E2E Published Signal' });
  await release.getByRole('button', { name: 'Track info, E2E Published Signal' }).click();
  await expect(release.locator('.artist-release-title small')).toHaveText(`0.75 ${E2E_NATIVE_PAYMENT_SYMBOL}`);
  const releaseDialog = page.getByRole('dialog', { name: 'Track info' });
  await expect(releaseDialog).toContainText('A deterministic artist publish e2e release.');
  await expect(releaseDialog).toContainText('E2E Night Lines');
  await expect(releaseDialog).toContainText('Soul · Electronic');
  await expect(releaseDialog).toContainText('Producer');
  await page.screenshot({ path: info.outputPath('release-details.png'), animations: 'disabled', fullPage: true });
  const originalViewport = page.viewportSize();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(releaseDialog.locator('.release-access-summary')).toContainText(`0.75 ${E2E_NATIVE_PAYMENT_SYMBOL}`);
  expect(await releaseDialog.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
  await page.screenshot({ path: info.outputPath('release-details-mobile.png'), animations: 'disabled' });
  if (originalViewport) await page.setViewportSize(originalViewport);
  await page.getByRole('button', { name: 'Close track details' }).click();
  await expect(release.getByRole('button', { name: /Open E2E Published Signal by E2E Artist/ })).toHaveAccessibleName(
    new RegExp(`0.75 ${E2E_NATIVE_PAYMENT_SYMBOL}`)
  );
  await release.getByRole('button', { name: /Open E2E Published Signal by E2E Artist/ }).click();
  const options = page.getByRole('dialog', { name: 'E2E Published Signal', exact: true });
  await expect(options).toContainText(`Solo listening · 0.75 ${E2E_NATIVE_PAYMENT_SYMBOL}`);
  await expect(page.getByTestId('access-warning')).toHaveCount(0);
  await options.getByRole('button', { name: 'Open in player' }).click();
  await page.getByRole('button', { name: 'Unlock listening', exact: true }).click();
  await expect(page.getByTestId('access-warning')).toContainText(`0.75 ${E2E_NATIVE_PAYMENT_SYMBOL}`);
  await expect(page.getByTestId('access-warning')).toContainText('Additional, shown before you approve');
});

test('artist onboarding handles a missing wallet without enabling profile creation', async ({ page }) => {
  await openArtistScenario(page, 'missing-wallet');

  await expect(page.getByTestId('artist-name-input')).toHaveValue('');
  await expect(page.getByText('Choose the account that will approve publication.')).toBeVisible();
  await expect(page.getByRole('button', { name: /Use my account/i })).toBeVisible();
  await expect(page.getByTestId('create-artist-profile')).toBeDisabled();
  await expect(page.getByLabel(/I understand and consent/i)).toBeDisabled();

  const state = await readArtistPublishState(page);
  expect(state?.registerArtistTransactions ?? 0).toBe(0);
  expect(state?.devAccountFallbackUsed ?? false).toBe(false);
});

test('artist profile creation rejects a mismatched wallet network', async ({ page }) => {
  await openArtistScenario(page, 'network-mismatch');
  await page.getByTestId('artist-name-input').fill('E2E Artist');
  await page.getByLabel(/I understand and consent/i).check();
  await page.getByTestId('create-artist-profile').click();

  await expect(page.getByRole('dialog')).toContainText('Network mismatch');
  await expect(page.getByRole('dialog')).toContainText('Switch your wallet to chain 420420417');

  const state = await readArtistPublishState(page);
  expect(state?.runtimeCreated ?? false).toBe(false);
  expect(state?.registerArtistTransactions ?? 0).toBe(0);
});

test('mobile publication returns directly to My tracks after confirmation', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await createArtistProfile(page);
  await completeReleaseDraft(page);
  await page.getByTestId('publish-release-button').click();
  await expect(page.getByRole('dialog')).toContainText('Track published');
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  const releases = page.locator('[data-task="releases"]');
  await expect(releases).toBeVisible();
  await expect(releases.getByText('My tracks', { exact: true })).toBeVisible();
  await expect(releases).toContainText('E2E Published Signal');
  await expect(page.getByTestId('publish-release-button')).toHaveCount(0);
  expect((await readArtistPublishState(page))?.registerTrackTransactions).toBe(1);
});

for (const fr of [true, false]) {
  test('hosted Studio replaces a rejected cover without sending the audio twice · ' + (fr ? 'FR mobile' : 'EN desktop'), async ({ page }) => {
    test.skip(!process.env.VITE_DOTIFY_API_URL, 'Hosted draft with mocked uploads');
    test.setTimeout(60_000);
    await page.setViewportSize(fr ? { width: 375, height: 812 } : { width: 1280, height: 840 });
    await createArtistProfile(page, 'animated-cover');
    await completeReleaseDraft(page, { hosted: true, animatedCover: true });
    if (fr) await setStudioLanguage(page, 'fr');
    const button = (en: string, french: string) => page.getByRole('button', { name: fr ? french : en, exact: true });
    const modal = page.getByRole('dialog');
    const publish = page.getByTestId('publish-release-button');
    const advance = button('Continue', 'Continuer');
    await expect(
      page.getByText(
        fr
          ? 'Dotify rend publics les détails du titre et la pochette entière avant ta validation.'
          : 'Dotify makes the track details and full cover public before you approve the track.',
        { exact: true }
      )
    ).toBeVisible();
    await publish.click();
    await expect(modal).toContainText(fr ? 'Cette pochette est animée.' : 'This cover is animated.');
    expect((await readArtistPublishState(page))?.uploadRequests).toEqual({ audio: 1, cover: 1, metadata: 0 });
    expect((await readArtistPublishState(page))?.registerTrackTransactions).toBe(0);
    await button('Close', 'Fermer').click();
    await button('Replace cover', 'Remplacer la pochette').click();
    await expect(page.getByText(fr ? 'Son sélectionné' : 'Audio selected', { exact: true })).toBeVisible();
    await page.getByTestId('artist-cover-input').setInputFiles({
      name: 'still.png',
      mimeType: 'image/png',
      buffer: Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAIAAAD8GO2jAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAPElEQVRIie3WuQkAMBADQfcfqjB1oF5chcHBwOWCQ8+erE/vEJgXlYsiaFUV0aYzODGZQxUFXoOO/ZquL4pn9Hmqc/JDAAAAAElFTkSuQmCC',
        'base64'
      )
    });
    await expect(page.getByText(fr ? 'Pochette sélectionnée' : 'Cover selected', { exact: true })).toBeVisible();
    await advance.click();
    await expect(page.getByTestId('release-title-input')).toHaveValue('E2E Published Signal');
    await expect(page.getByTestId('release-project-input')).toHaveValue('E2E Night Lines');
    await advance.click();
    await expect(page.getByTestId('release-price-input')).toHaveValue(fr ? '0,75' : '0.75');
    await advance.click();
    await expect(button('Replace cover', 'Remplacer la pochette')).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
    await publish.click();
    await expect(modal).toContainText(fr ? 'Titre publié' : 'Track published');
    const state = await readArtistPublishState(page);
    expect(state?.uploadRequests).toEqual({ audio: 1, cover: 2, metadata: 1 });
    expect(state?.registerTrackTransactions).toBe(1);
  });
}

test('upload failure surfaces an error and halts registration', async ({ page }) => {
  await createArtistProfile(page, 'upload-failure');
  await completeReleaseDraft(page);
  await page.getByTestId('publish-release-button').click();

  await expect(page.getByRole('dialog')).toContainText('Publication needs attention');
  await expect(page.getByRole('dialog')).toContainText('No track was published');
  await expect(page.getByTestId('publish-release-button')).toBeAttached();
  await expect(page.locator('[data-task="releases"]')).toHaveCount(0);
  await expect(page.getByRole('dialog')).toContainText('E2E metadata upload failed.');

  const state = await readArtistPublishState(page);
  expect(state?.uploadRequests.audio).toBe(1);
  expect(state?.uploadRequests.cover).toBe(1);
  expect(state?.uploadRequests.metadata).toBe(0);
  expect(state?.uploadFailures).toBe(1);
  expect(state?.registerTrackTransactions).toBe(0);
});

test('artist publish surfaces transaction failure after successful uploads', async ({ page }) => {
  await createArtistProfile(page, 'transaction-failure');
  await completeReleaseDraft(page);
  await page.getByTestId('publish-release-button').click();

  await expect(page.getByRole('dialog')).toContainText('Publication needs attention');
  await expect(page.getByRole('dialog')).toContainText('No track was published');
  await expect(page.getByTestId('publish-release-button')).toBeAttached();
  await expect(page.locator('[data-task="releases"]')).toHaveCount(0);
  await expect(page.getByRole('dialog')).toContainText('E2E registration transaction rejected.');

  const state = await readArtistPublishState(page);
  expect(state?.uploadRequests).toEqual({ audio: 1, cover: 1, metadata: 1 });
  expect(state?.transactionFailures).toBe(1);
  expect(state?.registerTrackTransactions).toBe(0);
});

test('payment address and exact decimal feedback stays in the listening step', async ({ page }) => {
  await createArtistProfile(page);
  const hosted = Boolean(process.env.VITE_DOTIFY_API_URL);
  await completeReleaseDraft(page, { royaltySharePercent: '75', hosted });
  await page.locator('.release-stepper button').nth(2).click();
  const price = page.getByTestId('release-price-input');
  await price.fill('1.');
  await expect(price).toHaveValue('1.');
  await expect(price).toHaveAttribute('aria-invalid', 'false');
  await price.fill('.5');
  await expect(price).toHaveValue('.5');
  await expect(price).toHaveAttribute('aria-invalid', 'false');
  await price.fill('1e3');
  await expect(price).toHaveAttribute('aria-invalid', 'true');
  await price.fill('0.50');
  await page.getByRole('button', { name: 'Add recipient' }).click();
  const row = page.locator('.royalty-split-row').last();
  const address = row.getByRole('textbox', { name: 'Payment address', exact: true });
  await address.fill('0x' + '00'.repeat(20));
  await row.getByLabel('Share (%)', { exact: true }).fill('25');
  await expect(address).toHaveAccessibleDescription(/payment address/);
  await setStudioLanguage(page, 'fr');
  const frenchAddress = row.getByRole('textbox', { name: 'Adresse de paiement', exact: true });
  await expect(frenchAddress).toHaveAccessibleDescription(/ne peut pas recevoir de part/);
  await expect(price).toHaveValue('0,50');
  await setStudioLanguage(page, 'en');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: test.info().outputPath('payment-address.png'), fullPage: true, animations: 'disabled' });
  await expect(address).toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByRole('button', { name: 'Continue', exact: true })).toBeDisabled();
  await page.locator('.release-stepper button').last().click();
  await expect(page.getByTestId('publish-release-button')).toBeDisabled();
  await page.getByRole('button', { name: 'Edit payment address', exact: true }).click();
  await expect(address).toBeFocused();
  await address.fill('0x' + '24'.repeat(20));
  await expect(address).toHaveAttribute('aria-invalid', 'false');
  await expect(price).toHaveValue('0.50');
  await page.getByRole('button', { name: 'Add recipient' }).click();
  await row.getByLabel('Label').fill('Never lose this credit');
  await expect(page.getByRole('button', { name: 'Continue', exact: true })).toBeDisabled();
  await page.locator('.release-stepper button').last().click();
  await expect(page.getByTestId('publish-release-button')).toBeDisabled();
  await page.getByRole('button', { name: 'Edit payment address', exact: true }).click();
  await expect(address).toBeFocused();
  await row.getByRole('button', { name: 'Remove Never lose this credit' }).click();
  await expect(address).toHaveValue('0x' + '24'.repeat(20));
  await expect(row.getByLabel('Share (%)', { exact: true })).toHaveValue('25');
  await expect(page.locator('.royalty-split-total strong')).toHaveText('100% assigned');
  await expect(page.locator('.royalty-primary-row strong')).toHaveText('75%');
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(page.getByTestId('publish-release-button')).toBeEnabled();
  const state = await readArtistPublishState(page);
  expect(state?.uploadRequests).toEqual({ audio: hosted ? 0 : 1, cover: hosted ? 0 : 1, metadata: 0 });
  expect(state?.registerTrackTransactions).toBe(0);
});

test('a paid draft needs a positive price even when jumping straight to review', async ({ page }) => {
  await createArtistProfile(page);
  await completeReleaseDraft(page, { hosted: Boolean(process.env.VITE_DOTIFY_API_URL) });
  await page.locator('.release-stepper button').nth(2).click();
  const price = page.getByTestId('release-price-input');
  await price.fill('0');
  await expect(price).toHaveAccessibleDescription(/Enter a price above 0/);
  await expect(page.getByRole('button', { name: 'Continue', exact: true })).toBeDisabled();
  await page.locator('.release-stepper button').last().click();
  await expect(page.getByTestId('publish-release-button')).toBeDisabled();
  await page.getByRole('button', { name: 'Edit price', exact: true }).click();
  await expect(price).toBeFocused();
  await expect(price).toHaveValue('0');
  await price.fill('0.75');
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(page.getByTestId('publish-release-button')).toBeEnabled();
  const state = await readArtistPublishState(page);
  expect(state?.uploadRequests.metadata).toBe(0);
  expect(state?.registerTrackTransactions).toBe(0);
});

test('Studio keeps Continue still while entering Review and waits for fresh approval', async ({ page }) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 320, height: 740 });
  await createArtistProfile(page);
  const hosted = Boolean(process.env.VITE_DOTIFY_API_URL);
  await completeReleaseDraft(page, { hosted });
  for (const activation of ['pointer', 'keyboard'] as const) {
    await page.locator('.release-stepper button').nth(2).click();
    const price = activation === 'pointer' ? '0.76' : '0.77';
    await page.getByTestId('release-price-input').fill(price);
    await page.getByTestId('release-royalty-input').fill('72.5');
    const next = page.getByRole('button', { name: 'Continue', exact: true });
    await expect(next).toBeEnabled();
    if (activation === 'pointer') {
      // Focusing an offscreen control must not leave the document gliding underneath it.
      const target = await next.evaluate(button => {
        window.scrollTo({ top: 0, behavior: 'instant' });
        const before = button.getBoundingClientRect();
        button.focus();
        // WebKit can defer its own focus scroll. Ask for the same document
        // scroll in both engines, inheriting the page's current behavior.
        button.scrollIntoView({ block: 'center' });
        const after = button.getBoundingClientRect();
        const y = (after.top + after.bottom) / 2;
        return { startedBelow: before.top > innerHeight, ready: document.elementFromPoint((after.left + after.right) / 2, y)?.closest('button') === button };
      });
      expect(target).toEqual({ startedBelow: true, ready: true });
      if (test.info().project.use.hasTouch) await next.tap();
      else await next.click();
    } else {
      await next.focus();
      await page.keyboard.down('Enter');
      await expect(page.locator('.release-stepper button[aria-current="step"]')).toContainText('Review');
      await page.keyboard.down('Enter');
      await page.keyboard.up('Enter');
    }
    await expect(page.locator('.release-stepper button[aria-current="step"]')).toContainText('Review');
    await expect(page.getByTestId('release-preflight-panel')).toContainText(`${price} PAS`);
    const title = page.locator('.release-review-heading h3');
    await expect(title).toBeInViewport({ ratio: 1 });
    expect(await title.evaluate(node => node.getBoundingClientRect().top >= (document.querySelector('.topbar')?.getBoundingClientRect().bottom ?? 0))).toBe(
      true
    );
    await expect(page.getByRole('group', { name: 'Final review', exact: true })).toBeFocused();
    await expect(page.getByTestId('publish-release-button')).not.toBeFocused();
    expect((await readArtistPublishState(page))?.registerTrackTransactions).toBe(0);
    expect((await readArtistPublishState(page))?.uploadRequests).toEqual({ audio: hosted ? 0 : 1, cover: hosted ? 0 : 1, metadata: 0 });
  }
  const submit = page.getByTestId('publish-release-button');
  for (let i = 0; i < 20 && !(await submit.evaluate(button => button === document.activeElement)); i++) await page.keyboard.press('Tab');
  await expect(submit).toBeFocused();
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await readArtistPublishState(page))?.tracks[0]?.priceDot).toBe('0.77');
  await expect.poll(async () => (await readArtistPublishState(page))?.registerTrackTransactions).toBe(1);
});

test('artist publish blocks empty paid royalty splits before metadata and registry work', async ({ page }) => {
  await createArtistProfile(page);
  await completeReleaseDraft(page, { royaltySharePercent: '0' });

  await expect(page.locator('.release-review .error-box')).toContainText('Add at least 0.01% to the artist or another rights holder before publishing.');
  await expect(page.getByTestId('publish-release-button')).toBeDisabled();

  const state = await readArtistPublishState(page);
  expect(state?.uploadRequests).toEqual({ audio: 1, cover: 1, metadata: 0 });
  expect(state?.registerTrackTransactions).toBe(0);
});

test('artist publish keeps submitted but unconfirmed transactions at the registry stage', async ({ page }) => {
  await createArtistProfile(page, 'transaction-timeout');
  await completeReleaseDraft(page);
  await page.getByTestId('publish-release-button').click();

  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Waiting for confirmation');
  await expect(dialog).toContainText('without signing again');
  await expect(dialog).toContainText('Approval unconfirmed');
  await expect(dialog).toContainText('Visibility pending');
  await dialog.getByText('Technical details').click();
  await expect(dialog.getByText('Transaction reference', { exact: true })).toBeVisible();
  await expect(dialog.getByRole('link', { name: 'View transaction' })).toBeVisible();
  await expect(dialog.getByRole('link', { name: 'View proof' })).toHaveCount(0);
  await dialog.getByText('Technical details').click();
  await expect(dialog).not.toContainText('Publication approved');
  await expect(dialog.getByRole('timer')).toHaveCount(0);
  await expect(dialog).not.toContainText('automatically');
  const check = dialog.getByRole('button', { name: 'Check again', exact: true });
  await check.click();
  await expect(dialog).toContainText('We still can’t confirm publication.');
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  const next = page.getByTestId('publish-release-button');
  await expect(next).toHaveText('Check again');
  await next.click();
  await page.getByRole('button', { name: 'View publication status: Waiting for confirmation', exact: true }).click();
  await expect(check).toBeEnabled();
  await expect(dialog.getByRole('timer')).toHaveCount(0);

  const roadmapStatuses = await dialog.locator('.transaction-roadmap li').evaluateAll(items => items.map(item => item.getAttribute('data-status')));
  expect(roadmapStatuses).toEqual(['complete', 'complete', 'submitted', 'upcoming']);

  const state = await readArtistPublishState(page);
  expect(state?.uploadRequests).toEqual({ audio: 1, cover: 1, metadata: 1 });
  expect(state?.transactionFailures).toBe(1);
  expect(state?.registerTrackTransactions).toBe(1);
  expect(state?.tracks).toHaveLength(0);
});

test('artist publish remains recoverable while catalog read-back is delayed', async ({ page }) => {
  const copied: string[] = [];
  await page.exposeFunction('saveTestCopy', (value: string) => copied.push(value));
  await page.addInitScript(() =>
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: (window as unknown as { saveTestCopy: (value: string) => Promise<number> }).saveTestCopy }
    })
  );
  await createArtistProfile(page, 'catalog-delay');
  await completeReleaseDraft(page);
  await page.getByTestId('publish-release-button').click();

  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Publication approved');
  await expect(dialog).toContainText('no further approval is needed');
  await expect(page.getByTestId('publish-release-button')).toBeAttached();
  await expect(page.locator('[data-task="releases"]')).toHaveCount(0);
  await expect(dialog).toContainText('Visible in Dotify');

  const state = await readArtistPublishState(page);
  expect(state?.uploadRequests).toEqual({ audio: 1, cover: 1, metadata: 1 });
  expect(state?.registerTrackTransactions).toBe(1);

  await expect(dialog).toContainText('Track published', { timeout: 15000 });
  await expect(dialog.getByText('Time to publish')).toBeVisible();
  await expect(dialog.getByText('Catalog wait')).not.toBeVisible();
  await dialog.getByText('Technical details').click();
  expect(copied).toHaveLength(0);
  await dialog.getByRole('button', { name: 'Copy timings without personal details' }).click();
  await expect.poll(() => copied.length).toBe(1);
  const timing = JSON.parse(copied[0]);
  expect(timing).toMatchObject({ schema: 'dotify-publication-v1', layout: 'unixfs-files-v1', source: 'fixture' });
  expect(timing.ms.catalog).toBeGreaterThanOrEqual(1000);
  expect(timing.checks).toBeGreaterThan(0);
  expect(copied[0]).not.toMatch(/0x|ipfs|E2E Published Signal|Qm/);
  expect((await readArtistPublishState(page))?.registerTrackTransactions).toBe(1);
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(page.locator('[data-task="releases"]')).toBeVisible();
  await expect(page.getByTestId('publish-release-button')).toHaveCount(0);
  await page.evaluate(() => {
    (window as unknown as { navigationMarker: string }).navigationMarker = 'same-document';
  });
  await page.getByRole('link', { name: 'Listener app', exact: true }).click();
  await expect(page.getByTestId('track-card').filter({ hasText: 'E2E Published Signal' })).toHaveCount(1);
  expect(await page.evaluate(() => (window as unknown as { navigationMarker?: string }).navigationMarker)).toBe('same-document');
  await page.goBack();
  await page.getByRole('link', { name: 'Dotify home', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Open a room', exact: true })).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { navigationMarker?: string }).navigationMarker)).toBe('same-document');
});

test('delayed publication does not pull an artist back from another task', async ({ page }) => {
  await page.clock.install();
  await createArtistProfile(page, 'catalog-delay');
  await completeReleaseDraft(page);
  await page.getByTestId('publish-release-button').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Publication approved');
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await page.getByRole('tab', { name: 'Earnings', exact: true }).click();
  await page.clock.runFor(6000);
  await expect(page.getByRole('tab', { name: 'Earnings', exact: true })).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('[data-task="releases"]')).toHaveCount(0);
  await page.getByRole('button', { name: 'View publication status: Track published', exact: true }).click();
  await expect(page.getByRole('dialog')).toContainText('Track published');
  expect((await readArtistPublishState(page))?.registerTrackTransactions).toBe(1);
});

test('an approved release stays minimized while browsing Music and becomes visible without another check', async ({ page }, testInfo) => {
  await page.clock.install();
  await createArtistProfile(page, 'catalog-long-delay');
  await completeReleaseDraft(page);
  await page.getByTestId('publish-release-button').click();
  const dialog = page.getByRole('dialog', { name: 'Publication approved' });
  await expect(dialog.getByRole('timer')).toContainText(/Next check in [1-5]s/);
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  const minimized = page.getByRole('button', { name: 'View publication status: Publication approved', exact: true });
  await page.getByRole('link', { name: 'Listener app', exact: true }).click();
  await expect(minimized).toBeVisible();
  await expect(dialog).toHaveCount(0);
  await page.clock.runFor(60_000);
  await expect(minimized).toContainText(/Next check in \d+s/);
  await page.screenshot({ path: testInfo.outputPath('approval-while-browsing.png'), animations: 'disabled' });
  await page.goBack();
  await expect(minimized).toBeVisible();
  await expect(dialog).toHaveCount(0);
  await page.clock.runFor(30_000);
  await expect(page.locator('[data-task="releases"]')).toContainText('E2E Published Signal');
  await expect(page.getByRole('button', { name: 'View publication status: Track published', exact: true })).toBeVisible();
  expect((await readArtistPublishState(page))?.registerTrackTransactions).toBe(1);
  expect((await readArtistPublishState(page))?.uploadRequests).toEqual({ audio: 1, cover: 1, metadata: 1 });
});

test('approved publication hides its proof on disconnect and resumes for the original artist without signing again', async ({ page }) => {
  await page.clock.install();
  await createArtistProfile(page, 'catalog-delay');
  await completeReleaseDraft(page);
  await page.getByTestId('publish-release-button').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Publication approved');
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  if (await page.evaluate(() => matchMedia('(max-width: 600px)').matches)) {
    await page.getByRole('button', { name: 'Demo wallet', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Disconnect', exact: true }).click();
  } else {
    await page.getByRole('button', { name: 'Disconnect wallet', exact: true }).click();
  }
  await page.clock.runFor(6000);
  await expect(page.getByRole('button', { name: /View publication status/ })).toHaveCount(0);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button', { name: /Use my account/i }).click();
  await page.getByRole('button', { name: /Use browser wallet/i }).click();
  await page.clock.runFor(6000);
  await page.getByRole('button', { name: 'View publication status: Track published', exact: true }).click({ timeout: 15000 });
  await expect(page.getByRole('dialog')).toContainText('Track published', { timeout: 15000 });
  expect((await readArtistPublishState(page))?.registerTrackTransactions).toBe(1);
});

test('artist publish does not accept a same-hash track from another runtime as visible', async ({ page }) => {
  await createArtistProfile(page, 'catalog-hash-collision');
  await completeReleaseDraft(page);
  await page.getByTestId('publish-release-button').click();

  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Publication approved');
  await expect(dialog).not.toContainText('Track published');
  await expect(page.getByTestId('publish-release-button')).toBeAttached();
  await expect(page.locator('[data-task="releases"]')).toHaveCount(0);

  const state = await readArtistPublishState(page);
  expect(state?.registerTrackTransactions).toBe(1);
  expect(state?.tracks).toHaveLength(1);
  expect(state?.tracks[0]?.id.toLowerCase().startsWith(`${E2E_ARTIST_COLLISION_RUNTIME}:`)).toBe(true);
  expect(state?.tracks.some(track => track.id.toLowerCase().startsWith(`${E2E_ARTIST_RUNTIME}:`))).toBe(false);
});

test('new artist mobile overview presents one next step and four keyboard-accessible tasks', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await createArtistProfile(page);

  await expect(page.locator('.studio-next-step .studio-next-label')).toHaveText('Your next step');
  await expect(page.getByRole('button', { name: 'Publish a track' })).toHaveCount(1);
  const tasks = page.getByRole('tablist', { name: 'Artist workspace' });
  await expect(tasks.getByRole('tab')).toHaveText(['Overview', 'Tracks', 'Earnings', 'Rights & support']);
  await tasks.getByRole('tab', { name: 'Overview', exact: true }).press('End');
  await expect(tasks.getByRole('tab', { name: 'Rights & support', exact: true })).toBeFocused();
  await expect(page.getByText('Technical records', { exact: true })).toBeVisible();
  await expect(page.locator('.studio-technical').filter({ has: page.getByText('Technical records', { exact: true }) })).not.toHaveAttribute('open', '');
  await tasks.getByRole('tab', { name: 'Rights & support', exact: true }).press('Home');
  await expect(tasks.getByRole('tab', { name: 'Overview', exact: true })).toBeFocused();
  await expect(page.locator('.studio-metric')).toHaveCount(0);
});

for (const width of [320, 390, 430, 1440]) {
  test(`artist task navigation remains reachable at ${width}px and enlarged text`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 844 });
    await createArtistProfile(page);
    const tasks = page.getByRole('tablist', { name: 'Artist workspace' });
    for (const name of ['Overview', 'Tracks', 'Earnings', 'Rights & support']) {
      const tab = tasks.getByRole('tab', { name, exact: true });
      await tab.click();
      await expect(tab).toHaveAttribute('aria-selected', 'true');
      expect((await tab.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      if (name === 'Overview' || name === 'Earnings') {
        const summary = page.getByText(name === 'Overview' ? 'Artist name and profile status' : 'What if a payment fails?', { exact: true });
        const disclosure = summary.locator('..');
        await expect(disclosure).not.toHaveAttribute('open', '');
        await summary.click();
        await expect(disclosure).toHaveAttribute('open', '');
        await summary.click();
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.screenshot({ path: info.outputPath(`${width}-studio-${name}.png`), animations: 'disabled', fullPage: true });
    }
    await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
    for (const name of ['Overview', 'Tracks', 'Earnings', 'Rights & support']) {
      const tab = tasks.getByRole('tab', { name, exact: true });
      await tab.click();
      await expect(tab).toHaveAttribute('aria-selected', 'true');
      await page.screenshot({ path: info.outputPath(`${width}-studio-200-${name}.png`), animations: 'disabled', fullPage: true });
      const overflow = await page.evaluate(() => ({
        width: document.documentElement.scrollWidth,
        elements: Array.from(document.querySelectorAll('body *'))
          .flatMap(element => {
            const r = element.getBoundingClientRect();
            return r.width && r.right > innerWidth + 1 ? [{ tag: element.tagName, class: element.className, right: r.right }] : [];
          })
          .slice(-12)
      }));
      expect(overflow.width, JSON.stringify(overflow.elements)).toBeLessThanOrEqual(width);
    }
    await page.screenshot({ path: info.outputPath(`${width}-studio-200.png`), animations: 'disabled', fullPage: true });
  });
}

test('confirmed approval stays calm after a long catalog delay and checks never publish twice', async ({ page }, testInfo) => {
  await page.clock.install();
  await createArtistProfile(page, 'catalog-long-delay');
  await completeReleaseDraft(page);
  await page.getByTestId('publish-release-button').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: 'Publication approved', exact: true })).toBeVisible();
  await expect(dialog).toContainText('Final step');
  await page.clock.runFor(60_000);
  await expect(dialog).toContainText('taking longer to appear');
  await expect(dialog.getByRole('timer')).toContainText(/1:\d{2} since approval/);
  await expect(dialog).not.toContainText('Catalog update delayed');
  await expect(page.getByTestId('publish-release-button')).toHaveText('Check visibility');
  const screenshot = testInfo.outputPath('approved-release-waiting-for-catalog.png');
  await expect(dialog.getByRole('button', { name: 'Close', exact: true })).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: screenshot, animations: 'disabled' });
  await testInfo.attach('approved-release-waiting-for-catalog', { path: screenshot, contentType: 'image/png' });
  await page.setViewportSize({ width: 390, height: 844 });
  const mobileScreenshot = testInfo.outputPath('approved-release-mobile.png');
  await expect(dialog.getByRole('button', { name: 'Close', exact: true })).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: mobileScreenshot, animations: 'disabled' });
  await testInfo.attach('approved-release-mobile', { path: mobileScreenshot, contentType: 'image/png' });
  await page.setViewportSize({ width: 1440, height: 900 });
  const before = await readArtistPublishState(page);
  await dialog.getByRole('button', { name: 'Check visibility', exact: true }).click();
  await expect(dialog).toContainText('taking longer to appear');
  expect((await readArtistPublishState(page))?.registerTrackTransactions).toBe(1);
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await page.clock.runFor(31_000);
  await expect(page.locator('[data-task="releases"]')).toContainText('E2E Published Signal');
  await page.getByRole('button', { name: 'View publication status: Track published', exact: true }).click();
  await expect(page.getByRole('dialog')).toContainText('Track published');
  const after = await readArtistPublishState(page);
  expect(after?.uploadRequests).toEqual(before?.uploadRequests);
  expect(after?.registerTrackTransactions).toBe(1);
});

test('Studio confirms Free to 4.21 and updates Music without a reload', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await createArtistProfile(page);
  await completeReleaseDraft(page);
  await page.getByTestId('publish-release-button').click();
  await expect(page.getByRole('dialog')).toContainText('Track published');
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await page.getByRole('button', { name: 'Manage rights', exact: true }).click();
  const mode = page.getByRole('combobox', { name: 'Who can listen', exact: true });
  const price = page.getByRole('textbox', { name: /^Price / });
  const save = page.getByRole('button', { name: 'Save access', exact: true });
  await mode.selectOption('free');
  await save.click();
  await expect(page.getByRole('dialog')).toContainText('Access updated');
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(mode).toHaveValue('free');
  await mode.selectOption('classic');
  await price.fill('0');
  await expect(price).toHaveAttribute('aria-invalid', 'true');
  await expect(price).toHaveAccessibleDescription(/Enter a price above 0/);
  await expect(save).toBeDisabled();
  await price.fill('4.21');
  await mode.selectOption('free');
  await expect(save).toBeDisabled();
  await mode.selectOption('classic');
  await save.click();
  await expect(page.getByRole('dialog')).toContainText('Access updated');
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(mode).toHaveValue('classic');
  await expect(price).toHaveValue('4.21');
  await price.fill('4.210');
  await expect(save).toBeDisabled();
  await expect(page.locator('.release-tab-access')).toContainText(`4.21 ${E2E_NATIVE_PAYMENT_SYMBOL}`);
  await page.getByRole('link', { name: 'Listener app', exact: true }).click();
  const track = page.getByTestId('track-card').filter({ hasText: 'E2E Published Signal' }).getByTestId('track-card-open');
  await expect(track).toHaveAccessibleName(/Your track/);
  await page.getByRole('button', { name: 'Demo wallet', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Disconnect', exact: true }).click();
  await expect(track).toHaveAccessibleName(new RegExp(`4[.]21 ${E2E_NATIVE_PAYMENT_SYMBOL}`));
});

for (const french of [true, false]) {
  test('hosted Studio checks space before sending audio and keeps credits · ' + (french ? 'FR mobile' : 'EN desktop'), async ({ page }) => {
    test.skip(!process.env.VITE_DOTIFY_API_URL, 'Hosted draft with mocked uploads');
    test.setTimeout(60_000);
    await page.setViewportSize(french ? { width: 320, height: 740 } : { width: 1280, height: 840 });
    await createArtistProfile(page, 'storage-check');
    await completeReleaseDraft(page, { hosted: true, royaltySharePercent: '75' });
    await page.locator('.release-stepper button').nth(2).click();
    await page.getByRole('button', { name: 'Add recipient', exact: true }).click();
    const recipient = page.locator('.royalty-split-row').last();
    await recipient.getByLabel('Label').fill('Sira');
    await recipient.getByLabel('Payment address').fill('0x' + '24'.repeat(20));
    await recipient.getByLabel('Share (%)', { exact: true }).fill('25');
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await expect(page.getByTestId('release-value-flow')).toContainText('Sira');
    if (french)
      await page.evaluate(() => {
        localStorage.setItem('dotify.language', 'fr');
        window.dispatchEvent(new StorageEvent('storage', { key: 'dotify.language', storageArea: localStorage }));
      });
    const shares = page.getByTestId('release-value-flow');
    await expect(shares).toContainText(/25\s*%/);
    const publish = page.getByTestId('publish-release-button');
    const dialog = page.getByRole('dialog');
    await publish.click();
    await expect(dialog).toContainText(french ? 'Dotify n’a pas pu vérifier l’espace disponible' : 'Dotify couldn’t check available space');
    await expect(dialog).toContainText(french ? 'Ton fichier audio n’a pas été envoyé cette fois-ci' : 'Your audio file wasn’t sent this time');
    await expect(dialog).not.toContainText(/0x[0-9a-f]{12}|fingerprint|empreinte|top.up|recharg/i);
    const before = await readArtistPublishState(page);
    expect(before?.uploadRequests).toEqual({ audio: 0, cover: 0, metadata: 0 });
    expect(before?.registerTrackTransactions).toBe(0);
    await expect(shares).toContainText('Sira');
    await expect(shares).toContainText(/75\s*%/);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    const retry = dialog.getByRole('button', { name: french ? 'Réessayer avec ce brouillon' : 'Retry with this draft', exact: true });
    await expect(retry).toBeInViewport({ ratio: 1 });
    await expect(dialog.getByRole('button', { name: french ? 'Fermer' : 'Close', exact: true })).toBeInViewport({ ratio: 1 });
    await page.screenshot({ path: test.info().outputPath('before-audio.png'), animations: 'disabled' });
    await retry.click();
    await expect.poll(async () => (await readArtistPublishState(page))?.registerTrackTransactions).toBe(1);
    const after = await readArtistPublishState(page);
    expect(after?.uploadRequests).toEqual({ audio: 1, cover: 1, metadata: 1 });
    expect(after?.tracks[0]).toMatchObject({ title: 'E2E Published Signal', accessMode: 'classic', priceDot: '0.75' });
  });
}

// Intercept only the local Studio test service. Ordinary tests retain the in-memory artist fixture.
if (process.env.VITE_DOTIFY_API_URL === 'http://127.0.0.1:5329') {
  async function openHostedReview(page: Page, api: string, french: boolean) {
    await createArtistProfile(page, 'storage-removal');
    await completeReleaseDraft(page, { hosted: true });
    await page.evaluate(
      ({ api, french }) => {
        const session = 'dotify:session:v2:' + encodeURIComponent(api) + ':0x000000000000000000000000000000000000a711:420420417:eip191';
        localStorage.setItem(session, JSON.stringify({ token: 'artist-fixture', expiresAt: new Date(Date.now() + 3600000).toISOString() }));
        if (french) {
          localStorage.setItem('dotify.language', 'fr');
          window.dispatchEvent(new StorageEvent('storage', { key: 'dotify.language', storageArea: localStorage }));
        }
      },
      { api, french }
    );
    const modal = page.getByRole('dialog');
    const action = (name: string) => modal.getByRole('button', { name, exact: true });
    const tap = async (target: ReturnType<typeof action>) => {
      if (test.info().project.use.hasTouch) await target.tap();
      else await target.click();
    };
    const publish = page.getByTestId('publish-release-button');
    return { modal, action, tap, publish };
  }

  for (const french of [true, false]) {
    test('hosted Studio reviews preparation · manual check without storage · ' + (french ? 'FR mobile' : 'EN desktop'), async ({ page }) => {
      test.setTimeout(60_000);
      const api = 'http://127.0.0.1:5329';
      const id = '11111111-1111-4111-8111-111111111111';
      const status = 'GET /api/uploads/audio/jobs/' + id;
      await page.setViewportSize(french ? { width: 320, height: 740 } : { width: 1280, height: 840 });
      const requests: string[] = [];
      let contentHash = '';
      let release!: () => void;
      const waitForRead = new Promise<void>(resolve => {
        release = resolve;
      });
      await page.route('**/api/uploads/**', async route => {
        const req = route.request();
        const url = new URL(req.url());
        expect(url.origin).toBe(api);
        const step = req.method() + ' ' + url.pathname;
        requests.push(step);
        if (step === 'POST /api/uploads/authorize') {
          contentHash = req.postDataJSON().contentHash;
          expect(contentHash).toMatch(/^0x[0-9a-f]{64}$/);
          return route.fulfill({ json: { uploadAuthorization: 'upload-fixture' } });
        }
        if (step === 'POST /api/uploads/audio') return route.fulfill({ status: 202, json: { id, state: 'queued' } });
        expect(step).toBe(status);
        expect(req.headers().authorization).toBe('Bearer artist-fixture');
        if (requests.length <= 5) return route.abort('failed');
        await waitForRead;
        return route.fulfill({
          json: {
            id,
            state: 'ready',
            result: {
              contentHash,
              runtimeAddress: E2E_ARTIST_RUNTIME,
              ref: 'dotify:enc:v3:key-v2:ipfs://QmdnANHPMpTkmPCHEBg4QoM6gitX8FNTabSnLcdNBo1moH',
              keyVersion: 'dotify-content-key-v2'
            }
          }
        });
      });
      const { action, tap, modal, publish } = await openHostedReview(page, api, french);
      await page.evaluate(() => {
        const save = Storage.prototype.setItem;
        Storage.prototype.setItem = function (key, value) {
          if (key.startsWith('dotify.audio-preparation.v1:')) throw new DOMException('Full', 'QuotaExceededError');
          return save.call(this, key, value);
        };
      });
      await tap(publish);
      const check = action(french ? 'Vérifier la préparation' : 'Check preparation');
      await expect(check).toBeVisible({ timeout: 25_000 });
      await expect(modal).toContainText(french ? 'Enregistrement reçu' : 'Recording received');
      const sent = ['POST /api/uploads/authorize', 'POST /api/uploads/audio', status, status, status];
      expect(requests).toEqual(sent);
      expect(await page.evaluate(() => Object.keys(localStorage).some(key => key.startsWith('dotify.audio-preparation.v1:')))).toBe(false);
      try {
        await tap(check);
        await expect.poll(() => requests).toEqual([...sent, status]);
        await expect(modal).toContainText(french ? 'Vérification en cours' : 'Checking preparation');
        await expect(modal).not.toContainText(french ? 'vérifications continuent' : 'publication checks will continue');
        await tap(action(french ? 'Fermer le suivi' : 'Close transaction feedback'));
        await expect(publish).toBeDisabled();
        await expect(publish).toHaveText(french ? 'Vérification en cours' : 'Checking preparation');
      } finally {
        release();
      }
      const ready = page.getByRole('button', { name: french ? 'Suivre la publication · Musique prête' : 'View publication status: Music ready', exact: true });
      await tap(ready);
      await expect(modal).toContainText(french ? 'Relis ton brouillon' : 'Review your draft');
      await tap(action(french ? 'Fermer le suivi' : 'Close transaction feedback'));
      await expect(publish).toBeEnabled();
      expect(requests).toEqual([...sent, status]);
      expect((await readArtistPublishState(page))?.registerTrackTransactions).toBe(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    });
  }

  for (const outcome of ['retained', 'removed', 'veto', 'away', 'interrupted'] as const) {
    for (const french of [true, false]) {
      test('hosted Studio reviews preparation · ' + outcome + ' · ' + (french ? 'FR mobile' : 'EN desktop'), async ({ page }) => {
        test.setTimeout(75_000);
        const api = 'http://127.0.0.1:5329';
        const id = '11111111-1111-4111-8111-111111111111';
        const removalReview = '033153f8-ae41-485a-8be2-b29c89eb17e9';
        const endpoint = '/api/uploads/audio/jobs/' + id;
        await page.setViewportSize(french ? { width: 320, height: 740 } : { width: 1280, height: 840 });
        const requests: string[] = [];
        let contentHash = '';
        let releaseResponse!: () => void;
        const navigation = new Promise<void>(resolve => {
          releaseResponse = resolve;
        });
        const queue = { id, state: 'failed', attempts: 3, reason: 'RETRY_LIMIT', ...(outcome === 'retained' ? {} : { removalReview }) };
        await page.route('**/api/uploads/**', async route => {
          const req = route.request();
          const url = new URL(req.url());
          expect(url.origin).toBe(api);
          const step = req.method() + ' ' + url.pathname;
          requests.push(step);
          if (step === 'POST /api/uploads/audio') {
            expect(req.headers().authorization).toBe('Bearer upload-fixture');
            if (outcome === 'away') await navigation;
            return route.fulfill({ status: 202, json: outcome === 'interrupted' ? { id, state: 'queued' } : queue });
          }
          expect(req.headers().authorization).toBe('Bearer artist-fixture');
          if (step === 'POST /api/uploads/authorize') {
            contentHash = req.postDataJSON().contentHash;
            expect(contentHash).toMatch(/^0x[0-9a-f]{64}$/);
            return route.fulfill({ json: { uploadAuthorization: 'upload-fixture' } });
          }
          if (step === 'GET ' + endpoint) {
            if (outcome === 'interrupted' && requests.length <= 5) return route.abort('failed');
            return route.fulfill({ json: queue });
          }
          expect(step).toBe('POST ' + endpoint + '/discard');
          expect(req.postDataJSON()).toEqual({ removalReview, runtimeAddress: E2E_ARTIST_RUNTIME, contentHash });
          if (outcome === 'veto') return route.fulfill({ status: 409, json: { code: 'STREAMING_RECOVERY_REQUIRED' } });
          await route.fulfill({ status: 204 });
        });
        const { modal, action, tap, publish } = await openHostedReview(page, api, french);
        await tap(publish);
        const review = action(french ? 'Vérifier avant de supprimer' : 'Review deletion');
        const remove = action(french ? 'Supprimer la préparation' : 'Delete preparation');
        const stay = action(french ? 'Garder les fichiers' : 'Keep files');
        const sent = ['POST /api/uploads/authorize', 'POST /api/uploads/audio'];
        const marker = () =>
          page.evaluate(() =>
            Object.keys(localStorage)
              .filter(key => key.startsWith('dotify.audio-preparation.v1:'))
              .map(key => localStorage.getItem(key))
          );
        if (outcome === 'away') {
          try {
            await expect.poll(() => requests).toEqual(sent);
            await tap(action(french ? 'Fermer le suivi' : 'Close transaction feedback'));
            await tap(page.getByRole('link', { name: french ? 'Écouter' : 'Listener app', exact: true }));
            await expect(page.locator('.artist-portal-shell')).toHaveCount(0);
          } finally {
            releaseResponse();
          }
          await expect(modal).toBeVisible();
          await expect(review).toHaveCount(0);
          await expect(remove).toHaveCount(0);
          await expect(modal).toContainText(french ? 'Retrouve ton brouillon dans le Studio' : 'Return to your draft in Studio');
          await expect(modal).not.toContainText('E2E Published Signal');
          await tap(action(french ? 'Fermer' : 'Close'));
          await page.goBack();
          await expect(modal).toHaveCount(0);
          await expect(publish).toBeEnabled();
          expect(requests).toEqual(sent);
          await tap(publish);
          await tap(review);
          await expect(stay).toBeFocused();
          await tap(stay);
          await expect(modal).toHaveCount(0);
          expect(requests).toEqual([...sent, 'GET ' + endpoint]);
        } else if (outcome === 'retained') {
          await expect(modal).toContainText(french ? 'Dotify garde les fichiers' : 'Dotify is keeping these files');
          await expect(review).toHaveCount(0);
          await expect(remove).toHaveCount(0);
          expect(requests).toEqual(sent);
        } else {
          if (outcome === 'interrupted') {
            const status = 'GET ' + endpoint;
            const check = action(french ? 'Vérifier la préparation' : 'Check preparation');
            await expect(check).toBeVisible({ timeout: 25_000 });
            await expect(modal).toContainText(french ? 'Enregistrement reçu' : 'Recording received');
            await expect(review).toHaveCount(0);
            sent.push(status, status, status);
            expect(requests).toEqual(sent);
            await tap(check);
            sent.push(status);
          }
          await expect(modal).toContainText(french ? 'La préparation a échoué trois fois' : 'Preparation failed three times');
          await expect(action(french ? 'Relancer la préparation' : 'Retry preparation')).toHaveCount(0);
          expect(requests).toEqual(sent);
          await page.screenshot({ path: test.info().outputPath('before-review.png'), animations: 'disabled' });
          await expect(review).toBeInViewport({ ratio: 1 });
          await expect(remove).toHaveCount(0);
          const keyboard = !french && outcome === 'removed';
          if (keyboard) {
            await review.focus();
            await page.keyboard.down('Enter');
          } else await tap(review);
          await expect(modal).toHaveAccessibleName(french ? 'Supprimer cette préparation ?' : 'Delete this preparation?');
          await expect(modal).toHaveAccessibleDescription(/E2E Published Signal/);
          await expect(modal).toContainText(french ? 'Ton brouillon reste' : 'Your Studio draft');
          await expect(stay).toBeFocused();
          await expect(stay).toBeInViewport({ ratio: 1 });
          await expect(remove).toBeInViewport({ ratio: 1 });
          expect(await modal.evaluate(panel => panel.scrollWidth <= panel.clientWidth)).toBe(true);
          expect(requests).toEqual(sent);
          await page.screenshot({ path: test.info().outputPath('review.png'), animations: 'disabled' });
          if (outcome !== 'interrupted') {
            if (keyboard) {
              await page.keyboard.down('Enter');
              await page.keyboard.up('Enter');
              await expect(stay).toBeFocused();
              await page.keyboard.press('Enter');
            } else if (outcome === 'veto') {
              const studio = page.url();
              await page.goBack();
              await expect(page).toHaveURL(studio);
              await expect(modal).toHaveCount(0);
              await expect(publish).toBeEnabled();
              await page.goForward();
              await expect(page).toHaveURL(studio);
            } else await tap(stay);
            await expect(modal).toHaveCount(0);
            expect(requests).toEqual(sent);
            await expect(publish).toBeEnabled();
            await tap(publish);
            await tap(review);
            sent.push('GET ' + endpoint);
          }
          expect(requests).toEqual(sent);
          if (keyboard) {
            await expect(stay).toBeFocused();
            await page.keyboard.press('Tab');
            await expect(remove).toBeFocused();
            await page.keyboard.press('Enter');
          } else await tap(remove);
          await expect(modal).toContainText(
            outcome === 'veto' ? (french ? 'Préparation conservée' : 'Preparation is still saved') : french ? 'Tu peux réessayer' : 'Ready to try again'
          );
          await expect(review).toHaveCount(0);
          await expect(remove).toHaveCount(0);
          expect(requests).toEqual([...sent, 'POST ' + endpoint + '/discard']);
          await tap(action(french ? 'Fermer' : 'Close'));
          await expect(page.getByText(/Preparation failed three times|La préparation a échoué trois fois/)).toHaveCount(0);
        }
        const saved = await marker();
        if (outcome === 'removed' || outcome === 'interrupted') expect(saved).toEqual([]);
        else expect(saved).toEqual([expect.stringMatching('^' + id + ':')]);
        expect(JSON.stringify(saved)).not.toContain(removalReview);
        expect((await readArtistPublishState(page))?.registerTrackTransactions).toBe(0);
        await expect(page.getByText('E2E Published Signal', { exact: true }).first()).toBeVisible();
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      });
    }
  }
}

test('hosted Studio checks space over HTTP before the first audio transfer', async ({ page }) => {
  const api = process.env.VITE_DOTIFY_API_URL?.replace(/\/$/, '');
  test.skip(!api, 'Uses the configured local API origin with intercepted responses');
  const hash = '0x' + 'ab'.repeat(32);
  const calls: string[] = [];
  await page.route('**/api/uploads/**', async route => {
    const request = route.request();
    const url = new URL(request.url());
    expect(url.origin).toBe(api);
    expect(url.search).toBe('');
    expect(request.method()).toBe('POST');
    calls.push(url.pathname);
    if (url.pathname === '/api/uploads/authorize') {
      expect(request.headers().referer).toBeUndefined();
      expect(request.headers().authorization).toBe('Bearer artist-session');
      expect(request.postDataJSON()).toEqual({ purpose: 'audio', bytes: 3, contentHash: hash });
      if (calls.length === 1) return route.fulfill({ status: 503, json: { code: 'STREAMING_CAPACITY_UNAVAILABLE' } });
      return route.fulfill({ json: { uploadAuthorization: 'audio-grant' } });
    }
    expect(url.pathname).toBe('/api/uploads/audio');
    expect(request.headers().authorization).toBe('Bearer audio-grant');
    expect(request.postDataBuffer()?.includes(Buffer.from('music.wav'))).toBe(true);
    await route.fulfill({
      status: 202,
      json: {
        id: '11111111-1111-4111-8111-111111111111',
        state: 'ready',
        result: {
          ref: 'dotify:enc:v3:key-v2:ipfs://QmdnANHPMpTkmPCHEBg4QoM6gitX8FNTabSnLcdNBo1moH',
          runtimeAddress: E2E_ARTIST_RUNTIME,
          contentHash: hash,
          keyVersion: 'dotify-content-key-v2'
        }
      }
    });
  });
  await openArtistScenario(page, 'happy');
  // Call the browser transport directly, outside the Studio UI's upload double.
  const result = await page.evaluate(
    async ({ api, hash }) => {
      const path = '/src/services/pinata.ts';
      const { uploadAudioToBackend } = await import(/* @vite-ignore */ path);
      const address = '0x' + '11'.repeat(20);
      localStorage.setItem(
        'dotify:session:v2:' + encodeURIComponent(api) + ':' + address + ':420420417:eip191',
        JSON.stringify({ token: 'artist-session', expiresAt: new Date(Date.now() + 3600000).toISOString() })
      );
      const stages: string[] = [];
      const submit = () =>
        uploadAudioToBackend(new File(['abc'], 'music.wav'), hash, {
          chainId: 420420417,
          signer: {
            address,
            signMessage: () => {
              throw new Error('Unexpected signature');
            }
          },
          onAudioTransfer: (stage: string) => stages.push(stage)
        });
      const first = await submit().catch((error: Error) => error.name);
      const before = stages.slice();
      const next = await submit();
      return { first, before, after: stages, accepted: next.contentHash };
    },
    { api: api!, hash }
  );
  expect(result).toEqual({ first: 'PublicationCapacityError', before: [], after: ['send', 'accepted'], accepted: hash });
  expect(calls).toEqual(['/api/uploads/authorize', '/api/uploads/authorize', '/api/uploads/audio']);
});

test('hosted Studio checks space on a saved job only while the same visit is active', async ({ page }) => {
  const api = process.env.VITE_DOTIFY_API_URL?.replace(/\/$/, '');
  test.skip(!api, 'Uses the configured local API origin with intercepted responses');
  const id = '11111111-1111-4111-8111-111111111111';
  const hash = '0x' + 'ab'.repeat(32);
  const calls: string[] = [];
  const base = '/api/uploads/audio/jobs/' + id;
  await page.route('**/api/uploads/**', async route => {
    const req = route.request();
    expect(req.headers().authorization).toBe('Bearer artist-session');
    const url = new URL(req.url());
    expect(url.origin).toBe(api);
    calls.push(req.method() + ' ' + url.pathname);
    if (calls.length === 1) await page.evaluate(() => window.dispatchEvent(new Event('end-draft-visit')));
    if (req.method() === 'GET')
      return route.fulfill({ json: { id, state: 'failed', attempts: 1, reason: 'PUBLICATION_NOT_ADMITTED', retryableAdmission: true } });
    expect(url.pathname).toBe(base + '/retry');
    await route.fulfill({
      json: {
        id,
        state: 'ready',
        result: {
          ref: 'dotify:enc:v3:key-v2:ipfs://QmdnANHPMpTkmPCHEBg4QoM6gitX8FNTabSnLcdNBo1moH',
          runtimeAddress: E2E_ARTIST_RUNTIME,
          contentHash: hash,
          keyVersion: 'dotify-content-key-v2'
        }
      }
    });
  });
  await openArtistScenario(page, 'happy');
  const result = await page.evaluate(
    async ({ api, id, hash }) => {
      const path = '/src/services/pinata.ts';
      const { uploadAudioToBackend } = await import(/* @vite-ignore */ path);
      const address = '0x' + '11'.repeat(20);
      const chainId = 420420417;
      const saved = 'dotify.audio-preparation.v1:' + api + ':' + chainId + ':' + address + ':' + hash;
      localStorage.setItem(saved, id);
      localStorage.setItem(
        'dotify:session:v2:' + encodeURIComponent(api) + ':' + address + ':' + chainId + ':eip191',
        JSON.stringify({ token: 'artist-session', expiresAt: new Date(Date.now() + 3600000).toISOString() })
      );
      const submit = () => {
        const visit = new AbortController();
        window.addEventListener('end-draft-visit', () => visit.abort(), { once: true, signal: visit.signal });
        return uploadAudioToBackend(new File(['abc'], 'music.wav'), hash, {
          chainId,
          signer: {
            address,
            signMessage: () => {
              throw new Error('Unexpected signature');
            }
          },
          preflightSignal: visit.signal,
          isCurrent: () => !visit.signal.aborted
        });
      };
      const first = await submit().catch((error: Error) => error.name);
      const paused = localStorage.getItem(saved);
      const returned = await submit();
      return { first, paused, accepted: returned.contentHash, remaining: localStorage.getItem(saved) };
    },
    { api: api!, id, hash }
  );
  expect(result).toEqual({ first: 'AbortError', paused: id, accepted: hash, remaining: null });
  expect(calls).toEqual(['GET ' + base, 'GET ' + base, 'POST ' + base + '/retry']);
});
