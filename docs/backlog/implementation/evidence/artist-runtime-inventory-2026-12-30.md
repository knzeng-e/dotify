# Artist inventory and technical handover · 30 December 2026

[Source 2f0ea35b](https://github.com/knzeng-e/dotify/commit/2f0ea35bd17552df599e1dc9953a2ecfa7b2d2e3)
on `dev` base `86f79c49`. Node 22.13.1 on macOS, disposable local contracts and
generated accounts. See the [operator guide](../../../operations/artist-runtime-inventory.md).

- Contract formatting, ABI generation and 143 Hardhat tests passed. No ABI drift.
  Two local artists exercised the same finalized page across a later handover.
  The empty-directory cutover guard still refused it. Tests distinguished a
  pending administrator, a simulated missing metadata route, reinspection after
  installation and an unapproved address with identical code.
- The API built, typechecked and passed 760 tests. A separate
  `npm run test:artist-inventory` journey carried the actual contract export
  through a private file and Fastify to the Web decoder. The session was issued
  locally and catalog observation simulated. Technical administration did
  not grant access to the artist's reports. Revocation and an unreviewed
  replacement both removed access.
- 1,578 Web unit tests, formatting, lint, ordinary build and a frozen Product
  build with the feature flag enabled passed. Two opt-in Chromium cases
  passed with a loopback API fixture. At 320 CSS pixels in French, delegation
  and a pending transfer were readable without horizontal scrolling. At 1280
  in English the artist managed updates. In both, opening the section required
  no request. A mismatched second response replaced the previous view.
- An extra standalone `tsc --noEmit --pretty false` under `contracts/evm`
  returned the same 184 existing diagnostics as the unmodified base. The
  diagnostic files compared byte for byte. This check is outside the Hardhat
  quality gates and remains red.

This evidence covers local checks only. The optional selector, admin transfer
and replacement used local test accounts. No public runtime was inventoried
or changed. Still open under [#275](https://github.com/knzeng-e/dotify/issues/275)
are a matched hosted generation, physical Host checks, independently reviewed
installation and creation choices, campaign tools and the artist admission
decision.
