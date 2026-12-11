# Lagon listening interface

[Issue #532](https://github.com/knzeng-e/dotify/issues/532) tracks an opt-in React presentation of the six-dot identity. Keep the current playback providers mounted during discovery, room chat and artist navigation. Explicit dismissal, closing a room and losing access retain their existing semantics.

Review controls, identity, player, discovery, rooms and artist/account surfaces in that order. The existing access policy, room permissions, presence, wallet and contribution state remain authoritative. Do not add a sample catalogue or synthesize people. Keep account, volume, queue, price, error recovery and accessibility controls available even when they take space beyond the design reference.

Acceptance requires matching reference and preview journeys, narrow-screen and keyboard checks, and a separate physical Web and Product review before enabling the design by default. This is a candidate with no deployment.
