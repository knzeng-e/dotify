# A month with an artist

This local rehearsal tests a Polkadot Product experience. It does not publish
music, collect money, query a Host balance or grant access to encrypted audio.
All people, funds, payment confirmations and rights agreements in the rehearsal
are fictional. Use the ordinary build for existing releases.

See the [desktop and mobile walkthrough](../backlog/implementation/evidence/lagon-artist-month-2026-12-16.md) for the player, catalogue, Rooms, artist profile and listening credit.

## Try it locally

From the web directory run `npm run dev:artist-month`. Open
`http://127.0.0.1:5274` in a fresh browser context. Signaling stays on loopback
port 8788. The local browser exercises the Product interface and player.
Use separate contexts for the host and guest.

1. In **You**, reserve up to 5 simulated CASH. Return any unused amount at
   any time. The separate Gabon example quotes a fictional Mobile Money top-up.
   Confirm, reload the same tab, then check it. Only the main purse increases.
   No phone number, payment code, account seed or location is needed.
   **Support development** offers a separate simulated donation from the
   main purse. It grants no listening rights and never spends artist credit.
2. Open **Studio** in the rehearsal. Set a monthly price for one artist and
   edit individual titles. Free and proof of personhood remain independent.
   Classic sells single access. Artist subscription includes the track in the
   monthly selection. Enable **Also sell this track separately** for both.
   The price of a single purchase is independent of the monthly price.
   Try listing an artist in the Libreville scene. In **Music**, expand
   **Libreville** to see voluntary listings without requesting a location.
   Live Room cards label the discovery scope without showing a distance.
   A listing makes no claim about the artist's current location.
3. In **You**, visit Naya or Sola. Follow for free, review one month, then
   confirm. Check payment and verify access. Try reloading between steps.
   Reserving credit never subscribes anyone. A renewal requires a new
   confirmation even at the same price. Replaying a track costs nothing.
   To try a change in the selection, start a month with Sola and change
   *Bord de mer* to a single in the simulated Studio. Renew early. The
   review keeps the original end date for *Bord de mer* and lists *Le large*
   for the next month. Compare the dates on Sola’s page and in the player.
   At the earlier deadline a host without another right loses the audio
   but keeps the Room. An eligible copy keeps playback going.
   The review also identifies tracks that are now free, require verification
   or have left the catalog. No old date promises continued access to these.
4. In **Music**, open *Les voix du soir*. Select **Verify access** below the title
   and review the simulated proof. Cancel leaves it locked. After verification, press
   **Play** to listen. No identity data is requested.
5. On *Plein ciel*, choose **One month · 2.00 CASH** or **Buy · 0.50 CASH**
   in the player. The review shows the simulated recipient and total. If listening
   credit is low, you can reserve the difference from the simulated main purse.
   This transfer is separate from the purchase. Canceling the purchase leaves
   reserved credit available under **You**. No artist receives a payment until
   you confirm. Try buying during a paid month from Naya's profile. The holder keeps access while the
   release is active, even after the paid month ends.
   In **Studio**, try canceling a withdrawal before you confirm it.
6. In **Music**, open a Room with the track. Join via the invite link in the
   other context. Guests hear only the live WebRTC stream. To listen later
   they need their own access. Try the rehearsal clock under **You**. At the
   end of the month only a host who has lost every applicable right stops
   sending the track. The Room stays open. Repeat after buying the track.
7. Publish the draft during the paid month and change the next price. Look
   at the subscription statements and simulate settling each remaining share.
   No per-listener play counts enter the calculation.

## Make and pass on an album

This is a fictional local exercise. Read the [rights and transfer decisions](../design/artist-editions-2026-12-30.md) before considering any real sales.

1. In **You → Studio · Naya**, open *Les voix du soir*. Select **Proof of humanity · Full** and save the terms. Open **Build an album**. Enter a name, add two or more active tracks and arrange the running order. Leave the price empty for a listening-only album. For a sale, set a simulated price and choose which tracks to include in the purchase. Try *Plein ciel*, *Sur le quai*, *Les voix du soir* and *Estuaire*. Explicitly include the proof-gated track. A separate single price is optional for subscription tracks sold in an album.
2. In **Holder offers**, try a standing discount or one admission per copy for a concert. Set an optional extension price per recording. Blank disables recharging. Preview and publish the album. Nothing leaves this tab.
3. Visit the artist. Review what the purchase includes. Try the simulated verification before buying or acknowledge the restriction for later. The listener pays for one copy, independent of any monthly renewal. Ownership alone cannot unlock a proof-gated download.
4. As Camille, open **You → My copies**. Save one test file, check the balances for that exact copy and select **Transfer copy**. Choose Ari and confirm **Offer to Ari**. Camille still holds the copy and can cancel the offer.
5. Switch the test wallet to Ari. Select **Review offer**. Check the artist, copy number, downloads left on each included recording, exclusions, personal verification, used admission and optional recharge. Choose **Decide later** to close the sheet or **Decline** to end the offer. Neither action transfers a copy.
6. Reopen or request a new offer. **Accept** moves the copy for free. Each wallet has its own receipt. The new holder sees **Received**. If the balance or terms change during review, read the updated offer first. Try consuming the last download before accepting and then recharging. Even a restored balance requires a new review.
7. Without subscribing, Ari can save *Plein ciel* if included. *Les voix du soir* still requires Ari’s own Full verification. Compare **Account check · Lite or Full** in a fresh session. Giving the copy back to Camille preserves the counters.
8. At zero downloads, present the copy and confirm the offer. Give it to another listener. A standing discount works again. A concert entry stays used. Editing the label keeps the entry spent. Select a new event only if you intend to grant another entry.
9. Try an optional paid extension for the exhausted recording. Confirm the price and inspect the four new uses. Other recordings, used admissions and subscription periods stay unchanged.

Before accepting a simulated purchase, check the artist, total and each
inclusion. You can decide to prove eligibility later. The recording remains
locked until the current holder qualifies. Looking at the other titles in the
album does not buy them.

The browser verifies the generated test tone before offering it to the
browser's download mechanism. A rejected launch leaves the counter unchanged.
After launch, the app cannot tell whether the file reached disk. If local
storage changes during review or a save cannot be confirmed, check the copy
again before continuing. These checks cover one rehearsal session. The
two wallets share a tab. Changing the selected wallet exercises the two
roles in the interface. It cannot authenticate either person or keep their
simulated receipts secret from someone inspecting that tab.

Run `npm run test:editions` from `contracts/evm` with the locked dependencies and a Node version supporting `node:sqlite`. This is a separate local ERC-1155 and delivery experiment. The browser does not talk to that test contract or to any real settlement or file-delivery provider. The experiment binds the [specific original file](../design/artist-editions-2026-12-30.md#the-file-the-artist-offered) before the purchase.

## Policy and accounting

The [rehearsal ledger](../../web/src/features/artist-month/month.ts) uses
integer hundredths for display experiments only. A month starts on activation
or extends an unexpired period. UTC day and time anchor renewals, with the
last valid day used for short months. The end instant is exclusive. A new
period after a gap starts a fresh anchor. The price and list reviewed are
bound to the offer revision. Later additions are included. Withdrawal blocks
playback even for a paid title. Paid inclusions survive ordinary offer changes. A current proof requirement must still be satisfied.

The player follows consecutive paid periods for the selected recording.
When dates differ, it shows that recording’s end. The reminder appears
inline in the expanded player in the final minute, or during the final
day if you asked for a reminder. A Room guest sees no host subscription.

An order holds listening credit before the simulated settlement check.
Missing, mismatched and partial evidence cannot activate it. A received
payment can be activated once. If all its titles have been withdrawn
before activation, the simulation returns held credit once. A live refund
would need independently verified settlement. The sample subscription agreement allocates
75% to recording and 25% to composition. Rounding residue goes to recording.
Paying a remaining share does not debit the listener. Single purchases, tips
and donations are separate from that agreement. Dotify takes no subscription fee.

Only Vite development mode `artist-month` enables the synthetic catalog.
The fictional listeners and simulated ledger use per-tab session storage.
They are editable test data, never valid payment evidence. Closing the tab
can discard them. Real Room signaling can see public release and session
metadata. It receives no balance, receipt, proof level of the host or payment
history. Discovery settings remain independent of musical rights.

## Live decision

**No-go for live subscriptions.** Registry value 3 encodes subscription
inclusion without publishing subscriber identities. An optional positive
native single price uses existing Classic settlement and its precision rules.
Zero closes single sales. This is contract source only. No runtime was upgraded.
The ordinary Studio blocks monthly publication. Existing buyers and artists
retain the [canonical rule](paid-release-access.md). No simulated payment
overrides the signed key service or grants access to a protected file.

A local receipt can be forged. A Host status alone cannot bind a final
settlement to the intended release and recipients. A central operator list
would expose relationships and add a trusted issuer. Before a live pilot,
[#408](../backlog/product-cash-access-settlement.md) needs independent finality,
a private verifiable entitlement bound to the authenticated requester and
runtime, revocation and expiry at key issuance and resume, and agreed
reconciliation and refund responsibility. Already delivered keys cannot be
recalled. Confirm purse isolation, units, recovery and return on actual Hosts.
Mobile Money also needs a verified funding provider. Do not send funds
or infer a conversion from the rehearsal.

Run `npm run test:unit -- src/features/artist-month` and
`npx playwright test -c playwright.artist-month.config.ts` from web.
