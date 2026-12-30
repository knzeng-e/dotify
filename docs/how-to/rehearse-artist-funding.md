# Try the artist’s storage choice in Studio

Use this check to see whether someone can answer three questions before
choosing a file. Whose allowance would be used? How much does this track
need? If the connection drops, which decision belongs to the artist next?

## Run the isolated check

With Node 22, the locked Web dependencies and Playwright Chromium installed,
run the following from the repository root.

```sh
npm --prefix web run test:studio-funding
```

The test owns port 5354 on loopback. It starts an isolated developer build
with a fictional registered artist and blocks outside origins. It checks
a desktop keyboard journey, an interrupted mobile journey and French at
320 pixels. Inspect the panel captures in `web/test-results` before the
next Playwright run. They contain only the example. To watch, append
`-- --headed` to the command. No wallet, grant or audio file is needed.

## Read the two choices

In **Tracks → Publish a track**, the test sees both choices before any
file picker. The ordinary editor names Dotify’s allowance when the service
is configured. A standalone developer session shows **Demo allowance ·
real upload** and warns that picking a cover may make it public immediately.
The test uses the isolated fixture and selects no files.

**My artist account · local simulation** starts with Iria Noro’s *L’écho
du large*. No draft values or callbacks reach the simulation. The example
separates the initial storage calls, the first renewal and the untouched
reserve. Open **Storage details** for byte counts. Choose six or twelve
months to set the next review date. The date is a forecast. Later renewal
requires available capacity and may continue beyond that date.

## Rehearse a lost reply

1. Choose **Lose the second reply** and simulate this track. One operation
   is confirmed and the next needs checking.
2. Reload in the same tab, reopen the simulation and use **Check again**
   twice. No new operation should appear. Stopping returns to the choices.
3. Simulate a matching receipt after 24 hours. Both original calls now
   count. The previous decision has expired. Check the revised date and
   the remaining work. Declining must leave the count intact.
4. Reopen and approve only the remaining operations. Completion means the
   simulation ended. Nobody has received a track or listening rights.

The tab keeps only the two choices and a step name in session storage.
An unreadable entry stops the simulation. A failed write keeps the current
step. Use a fresh tab for a clean run. The ordinary editor retains its
existing draft lifetime. Reloading can discard a real unsaved draft.

## Verify the example when storage changes

The sample in `web/src/features/artist-studio/funding/sample.json` comes
from a [generated recording](https://github.com/knzeng-e/dotify/blob/b405a5aa6a211f0e220dd2c92144346cd98b4fb0/docs/operations/artist-funded-recordings.md#reproduce-the-studio-example).
Compare it with the `# Studio sample` line from that test after any
encoder, inventory or policy change. One generated recording cannot price
another. The number of signed calls also cannot predict wallet prompts.

The [Host signing rules](https://developers.polkadot.com/reference/apps/protocol/truapi/signing/)
and [allowances](https://developers.polkadot.com/apps/concepts/allowances/)
cover separate permissions. This simulation requests neither. Verify the
actual payer, approval limits, receipts and an offline renewal with two
registered artists before changing the [Studio writer](../backlog/studio-publication-capacity.md#storage-account-choice).
