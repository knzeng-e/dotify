# Published recording checks on 30 December 2026

[Code under test](https://github.com/knzeng-e/dotify/commit/dafd59851a157826c3c38be6bd2b3236a3a71079)
on `86f79c49`. See [how to read the figures](../../../operations/artist-renewals.md#check-a-published-recording).

## Scope

Local fixtures cover two terms sharing a cover, three pending registrations,
an already prepaid boundary and seven later renewals. Losing a child or
finding a foreign registration suppresses the forecast. Replacing a cover
under the same audio identifier and switching sessions during the request
invalidate the reading.

## Results

- API type check and build passed. All 760 tests passed.
- Web type check, formatting, lint and all 1,578 tests passed. Web and
  frozen Product DevNet builds passed. The existing bundle size warning remains.
- Three Chromium Studio checks passed with the artist allowance and renewal
  switches enabled on loopback. They cover first admission, a held plan,
  file details and a failed recheck. Inspected English and French layouts at
  320 and 1,280 CSS pixels, with the block details tucked away by default.

No public request, user credential, chain write, payment or deployment was
needed. The status uses trusted monitor observations. Validate two independent
artist accounts on the intended Host, including an actual renewal boundary,
before using these forecasts for a pilot.

## Monitor interruptions

[Follow-up 440c16ba](https://github.com/knzeng-e/dotify/commit/440c16ba7d485e1841fcb6a57b5f83a3fa06fed2) passed API type checking, build, 30 focused checks and all 762 API tests.
When the monitor stopped between writing a plan and publishing its matching
observation, a second artist could not reserve the same space. The previous
format retained its reservations but required a fresh observation before use.
A new reading restored planning. These checks used private, temporary files.
