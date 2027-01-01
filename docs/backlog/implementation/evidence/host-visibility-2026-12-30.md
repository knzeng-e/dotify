# Host visibility after a lost connection

Local checks on 2026-12-30 for [W19](../W19-nearby-rooms.md), code
[`be687198`](https://github.com/knzeng-e/dotify/commit/be687198aa31ab6f2b1bb0c21e26ec7b8295ea9a)
based on `826686be`. No public network or location was used.

- In `web`, 1,665 unit tests and 147 signaling tests passed, including
  stale permission results, a heartbeat expiring during send, a lost reply,
  old scope and host authentication. Formatting, lint and the Web and
  frozen Product builds passed.
- Chromium ran 19 discovery cases and three simulated Product cases with
  one worker and zero retries. The two offline tests held a Nearby or
  Worldwide invitation, interrupted signaling, switched to Link only and
  restored the host. A fresh guest lost the radar entry and could still
  hear the local test source through the original link without a key request.
- In the French 320 × 680 case a refused withdrawal left a visible warning
  and a removal action. Replacing it with a new radius offered a visibility
  retry. No new location was read before the withdrawal was acknowledged.

These checks use synthetic locations and a local signaling process. The
[delivery and device checks](../../../operations/deployment-configuration.md#host-visibility-after-reconnection)
are outstanding. In particular a simulated Host cannot establish how a real
phone suspends its permission observer in the background.
