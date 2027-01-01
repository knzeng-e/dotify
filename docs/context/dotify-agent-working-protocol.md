# Dotify agent working protocol

## Purpose

This file tells AI coding agents how to work inside the Dotify repository without losing the project's coherence.

Dotify has three inseparable layers:

1. product experience;
2. technical architecture;
3. philosophical/social purpose.

A change that improves one while damaging the others should be challenged.

## Before coding

Read, in this order:

1. `AGENTS.md` or `CLAUDE.md` depending on the agent;
2. `docs/context/README.md`;
3. `docs/backlog/README.md`;
4. the specific issue/ticket file under `docs/backlog/`;
5. related source files.

For Product work, [select the relevant SDK skill](product-agent-workflow.md)
before choosing a chain, signer or storage path. Read the local implementation
and the types shipped in the lockfile alongside the guide.

Do not start broad refactors unless the issue asks for them.

## Work pattern

For each task:

1. Restate the implementation target.
2. Identify affected modules.
3. Check existing behavior.
4. Implement the smallest coherent change.
5. Add or update tests.
6. Run relevant checks.
7. Update docs if setup, architecture, or behavior changes.

## Parallel delivery

The main agent owns product scope, architecture and integration. Use one agent
for a small change. When parallel work is requested, choose only the roles
needed for this change. The [project profiles](../../.codex/agents/) describe
the same responsibilities for Codex. Other clients can follow this protocol
directly. Role instructions do not grant permissions or isolate files.

1. Pin the tested dev SHA. Write down the user journey, acceptance checks,
   exclusions, data contract and one owner per file, including tests. Resolve
   ambiguous interfaces before assigning dependent edits. For changes to the
   experience described [below](#poet-engineer), ask `dotify_poet` for one
   human acceptance check while the technical contract takes shape.
2. Assign independent UI work to `dotify_experience` and state or service work
   to `dotify_services`. Send each the base, paths, contract and expected checks.
   Keep shared integration files with the coordinator. If paths overlap,
   serialize these edits. Use separate worktrees for independent branches.
   A worker that needs another file returns the dependency first.
3. Collect changed paths, checks run, failures and remaining risks. Integrate
   once. Run independent unit checks concurrently. Queue Playwright suites
   sharing ports 5274 and 8789 so they cannot interfere with one another.
4. Give `dotify_review` the integrated diff and acceptance checks. In parallel,
   add `dotify_privacy` when identity, discovery visibility, location, keys,
   money or deployment authority changes. Return the result to `dotify_poet`
   for the human check when applicable. Reviewers report findings only.
   Route corrections to the owner, then repeat affected checks and review.
5. The coordinator reports the tested revision, evidence, open risks and
   separate Web and Product device status. Keep merge, publication and
   on-device approval separate. No worker may use a deployment credential.

Example request for a future Music change

> Use parallel agents to keep public Rooms visible on Music while listening.
> Have dotify_services own discovery filtering and unit tests. Have
> dotify_experience own the cards and component tests. Keep ListenerShell
> and browser checks with the coordinator. Verify that browsing cannot leave
> the current Room, publish a private invitation or request location again.
> Ask dotify_review and dotify_privacy to inspect the integrated change.

## Poet-engineer

Involve [`dotify_poet`](../../.codex/agents/dotify-poet.toml) when a change
shapes how people meet through music, how artists are represented or how
Dotify looks and speaks. This includes defaults that change who can be seen
or heard. For solo work, the coordinator can apply the same check directly.

Start with the [philosophical north star](dotify-philosophical-north-star.md)
and the artist's or product owner's intent. Ask what one person can now share
with another, and what each can still choose to keep private. Agree on a
specific moment to inspect. At review, compare it with the actual interaction,
copy or artwork. The coordinator records the observation and decision.
Keep questions of taste open to the artist. Route consent, attribution or
access issues to the relevant owner before shipping.

For example, the shared moment in a Room is hearing the same passage at
the same time. Listeners can be continents apart. On an empty Music page,
cover the headline and inspect both phone and desktop crops. Can someone
recognize the shared moment without relying on eye contact or a shared
location? Restore the controls. Can someone open the first Room without
mistaking the artwork for live attendance? When credits are available,
can someone discover the work and return without interrupting the music?

## Security posture

Assume public users are not trusted.

Assume frontend bundles are public.

Assume uploaded files are hostile.

Assume wallet/network/RPC/IPFS/signaling can fail.

Fail closed on access ambiguity.

Production content keys must never be bundled into the frontend. Room listeners must never receive content keys or encrypted source files.

## Product posture

Do not make the user feel the machinery first.

The first felt value should be:

```txt
I can listen with someone.
```

The second should be:

```txt
The artist remains sovereign.
```

The third should be:

```txt
The system is trustworthy.
```

## Room access doctrine

Room playback is host-access based.

- Individual full playback checks the listener's access.
- Room full playback checks the host's access.
- Room guests join without wallet/signature requirements.
- Room guests receive only the WebRTC stream.
- Unauthorized hosts should get a discreet host CTA and no protected audio; the room stays open so the host can switch to a playable track.

Do not “secure” rooms by killing the social flow.

## Coding posture

- Prefer explicit types.
- Prefer small services/hooks.
- Prefer narrow PRs.
- Avoid new dependencies unless justified.
- Avoid unrelated formatting churn.
- Avoid vague catch-all errors.
- Avoid silent fallbacks.
- Avoid hiding dev-only assumptions.

## Documentation posture

When adding a production-relevant behavior, document:

- how to run it;
- what env vars it needs;
- what security boundary it provides;
- what it does not protect;
- how to test it.

When changing public product positioning, roadmap, room policy, architecture narrative, presentation links, or visual identity, update `docs/index.html` in the same PR.

## Review checklist

Before considering work done, ask:

- Does this keep secrets out of the frontend?
- Does this preserve or improve the shared-listening experience?
- Does this preserve artist sovereignty?
- Does this make failure modes visible?
- Does this reduce or contain complexity?
- Are room guests kept free from wallet friction unless explicitly required by a future documented policy?
- Are tests or manual verification steps included?
- Are docs updated where needed?

## Final rule

If a change makes Dotify more impressive to engineers but less usable or less coherent for humans, it is probably the wrong change right now.
