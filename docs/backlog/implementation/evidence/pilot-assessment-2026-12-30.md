# Pilot entry and participant assessment, 30 December 2026

[Candidate 1a9cde75](https://github.com/knzeng-e/dotify/commit/1a9cde75f4eb3270abec49391fc47c0d4b5268b1) · #158 · #317 · [Procedure](../../../operations/pilot-release-plan.md)

**Current decision is hold.** No new physical, financial or participant
evidence was available. With no supplemental inputs, the local review
reported 83 passes, five blocked checks and eight unobserved checks.
The ordinary command exited 0 and the explicit entry check exited 2.

## Local verification

On Node 22 the pilot, Product journey and first-sound test files passed
61 tests, including 22 pilot tests. Web formatting and lint passed.
A separate local CLI run used the three test fixtures with the checked
out commit and version. The supplied CID, addresses, device timings,
rollback receipts, digests, services and cohort were synthetic.

| Input | Exit | Result |
| --- | --- | --- |
| Local files alone | 0 | Hold |
| Require entry without live files | 2 | Hold |
| Complete synthetic entry, no cohort | 0 | Ready for owner review only |
| Explicit hold with an otherwise valid cohort | 2 | Withhold go |
| Same cohort with go and matching client | 0 | Synthetic go |
| Two people affected simultaneously | 1 | Pause |

A separate negative run rejected a participant file carrying an earlier
app version. The fixture wallet address was absent from both exported
reports. Nineteen successes in twenty attempts met the sample target
with a 76.4% to 99.1% Wilson interval. Repeated attempts can be correlated.

The CLI checks consistency and completeness. It cannot witness recovery,
consent or the authenticity of review digests. The proof of continuing
retention, actual service versions, physical devices, safe rollback and
owner-led pilot remain outstanding. No participant was contacted.
