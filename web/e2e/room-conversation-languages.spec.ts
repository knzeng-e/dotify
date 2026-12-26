import { expect, test } from '@playwright/test';

import { changeLanguage } from './fixtures/change-language';

test('changing language keeps live room drafts, reactions and participant names intact', async ({ page: host, browser }, info) => {
  // Two browsers rendezvous before exchanging chat, reactions and requests.
  test.setTimeout(60_000);
  await host.setViewportSize({ width: 1440, height: 1000 });
  await host.goto('/?e2eRoom=public');
  await host.getByRole('button', { name: 'Rooms', exact: true }).click();
  await host.getByRole('region', { name: 'Join or host a room' }).getByRole('button', { name: 'Open a room', exact: true }).click();
  const setup = host.getByRole('dialog');
  await setup.getByRole('button', { name: 'Select E2E Public Room Track' }).click();
  await setup.getByLabel('Your name or nickname').fill('Reply');
  await setup.getByLabel('Room name').fill('Listening together');
  await changeLanguage(host, 'fr');
  await expect(setup.getByRole('heading', { name: 'Ouvrir une salle' })).toBeVisible();
  await expect(setup.getByLabel('Nom de la salle')).toHaveValue('Listening together');
  await expect(setup.getByLabel('Ton nom ou pseudo')).toHaveValue('Reply');
  await setup.getByRole('button', { name: 'Ouvrir la salle', exact: true }).click();
  const code = host.getByTestId('room-code');
  await expect(code).toHaveText(/[A-Z0-9]{4,}/);
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  try {
    const guest = await context.newPage();
    await guest.addInitScript(() => localStorage.setItem('dotify.language', 'fr'));
    await guest.goto('/#/rooms/' + (await code.innerText()).trim());
    await guest.getByLabel('Ton nom ou pseudo').fill('Queue');
    await guest.getByRole('button', { name: 'Rejoindre et écouter' }).tap();
    await expect(host.getByRole('log')).toContainText('Queue rejoint la salle.');
    const draft = host.getByRole('textbox', { name: 'Écrire à la salle' });
    await draft.fill('Message the room');
    await expect(guest.locator('.room-chat-typing')).toContainText('Reply écrit…');
    await host.getByRole('button', { name: 'Envoyer le message' }).click();
    const received = guest.locator('.room-chat-row:not([data-self])');
    await expect(received.locator('.room-chat-name')).toHaveText('Reply');
    await expect(received.locator('.room-chat-role')).toHaveText('Hôte');
    await expect(received.locator('.room-chat-text')).toHaveText('Message the room');
    await expect(received.locator('time')).toHaveText(/^\d{2}:\d{2}$/);
    // A synthesized click after a touch must not activate twice, but the
    // next keyboard action must still work on devices with both inputs.
    const actions = received.getByRole('button', { name: 'Actions sur le message de Reply' });
    await actions.tap();
    await expect(received.getByRole('button', { name: 'Répondre à Reply' })).toBeVisible();
    await actions.press('Enter');
    await expect(actions).toHaveAttribute('aria-expanded', 'false');
    const mobileDraft = guest.getByRole('textbox', { name: 'Écrire à la salle' });
    await mobileDraft.fill('Room code');
    await guest.getByRole('button', { name: 'Envoyer le message' }).tap();
    await expect(host.locator('.room-chat-row:not([data-self]) .room-chat-text')).toHaveText('Room code');
    await expect(mobileDraft).toHaveValue('');
    await expect(mobileDraft).toBeFocused();
    await mobileDraft.fill('Mon brouillon');
    await mobileDraft.blur();
    await guest.getByRole('button', { name: 'Plus de réactions' }).tap();
    await expect(guest.getByRole('group', { name: 'Toutes les réactions' }).getByRole('button')).toHaveCount(6);
    await guest.screenshot({ path: info.outputPath('fr-conversation-mobile.png') });
    await guest.getByRole('button', { name: 'Envoyer la réaction feuille' }).tap();
    await expect(host.locator('.room-reaction-activity')).toContainText('Queue · réaction feuille');
    await host.screenshot({ path: info.outputPath('fr-conversation-desktop.png') });
    await changeLanguage(guest, 'en');
    await expect(guest.getByRole('textbox', { name: 'Message the room' })).toHaveValue('Mon brouillon');
    await expect(received.locator('.room-chat-role')).toHaveText('Host');
    await expect(received.locator('.room-chat-text')).toHaveText('Message the room');
    await changeLanguage(guest, 'fr');
    await guest.getByRole('button', { name: 'À suivre', exact: true }).tap();
    const queue = guest.getByRole('dialog', { name: 'File d’attente' });
    const search = queue.getByRole('textbox', { name: 'Chercher un morceau à proposer' });
    await search.fill('Protected');
    await queue.getByRole('button', { name: 'Proposer · E2E Protected Room Track de Dotify Room Host' }).tap();
    await queue.getByRole('button', { name: 'Envoyer la suggestion' }).tap();
    await expect(queue.getByRole('group', { name: 'Morceaux suggérés' })).toContainText('Queue');
    await host.getByRole('button', { name: /^À suivre/ }).click();
    const suggestions = host.getByRole('group', { name: 'Morceaux suggérés' });
    await expect(suggestions).toContainText('Suggestion de Queue');
    await expect(suggestions.getByRole('button', { name: 'Ajouter E2E Protected Room Track à la file d’attente' })).toBeEnabled();
    await guest.screenshot({ path: info.outputPath('fr-queue-mobile.png') });
    await host.screenshot({ path: info.outputPath('fr-queue-desktop.png') });
    await queue.getByRole('button', { name: 'Fermer la file d’attente' }).tap();
    await expect(mobileDraft).toHaveValue('Mon brouillon');
  } finally {
    await context.close();
  }
});
