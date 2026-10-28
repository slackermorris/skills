---
name: to-spec
description: Turn the current conversation into a technical specification saved to ~/Desktop/agent-plans — testable requirements, the design, and the proof for each requirement. No interview, just synthesis.
disable-model-invocation: true
metadata:
  last-used: "2026-10-26"
---

## To Spec

Turn what we have already discussed into a technical specification: what must be true, how the design makes it true, and how we will prove it. Do not interview the user. Synthesise what you already know.

A spec tells an implementer what must be true and gives a reviewer enough detail to challenge the design. Every spec carries three qualities:

- **Testable** — each requirement is observable behaviour. A reviewer can check it without guessing what the author meant.
- **Proven** — each requirement has at least one verification step, run at a named test seam.
- **Durable** — no file paths and no code. Name modules, contracts and boundaries, so the spec stays true after the code moves.

Specify: $ARGUMENTS

### Steps

#### 1. Gather what is already known

Use these sources, in this order:

1. The current conversation. It is the main source.
2. Any plan the conversation produced or cited. Check `~/Desktop/agent-plans/` for a plan on the same work.
3. The codebase. Explore the area the work touches, if you have not already.
4. The repo's domain docs, if they exist: `GLOSSARY.md` and `docs/adr/`. Use the glossary's terms everywhere in the spec. Respect the ADRs in the area you touch.

Do not ask the user to fill gaps. A gap that blocks acceptance goes in **Open questions**. A gap you can fill with a sensible default goes in the spec, marked as an assumption.

**Done when** you can say in two or three sentences who has the problem, what changes for them, and how the design achieves it.

#### 2. Write the requirements

Write each requirement as an observable behaviour, numbered `R1`, `R2`, and so on. Then write the non-goals: behaviour a reader might expect that this work deliberately excludes.

Test each requirement: could two engineers disagree about whether the code meets it? If yes, rewrite it until they could not.

**Done when** every requirement is observable, and every behaviour the conversation ruled out is a non-goal.

#### 3. Choose the test seams

A seam is the place where a test drives the system and observes the result. Choose the seams for the verification steps:

- Prefer existing seams to new ones.
- Use the highest seam that can observe the behaviour, for example the route instead of the handler.
- Use as few seams as possible. The ideal number is one.
- If a requirement needs a new seam, propose it at the highest point you can.

Show the user the seams, and which requirements each seam proves. Ask if they match what the user expects. This is the only question the skill asks. Wait for the answer.

**Done when** the user has confirmed the seams, and each requirement maps to a seam.

#### 4. Write the spec

Fill every section of the template below.

- If a section does not apply, write `None` and give the reason. Do not delete the section. An empty section tells the reviewer that you thought about it.
- Give each requirement at least one verification step. Number them `V1`, `V2`, and so on, and name the requirement each step proves.
- A verification step checks behaviour. Where a requirement protects a boundary (data that must not be read, a call that must not happen), the step also checks that boundary.
- No file paths and no code snippets. The exception is a snippet from a prototype that encodes a decision more precisely than prose can, such as a state machine, a schema or a type shape. Cut it down to the parts that hold the decision, and note that it came from a prototype.
- If a decision had real alternatives and the reason will matter later, list it under **Related decisions** as a candidate ADR. Do not argue the alternatives in the spec.
- Set `Status` to `Draft`, `Owners` to the git user name, and `Last reviewed` to today.

<spec-template>

```md
# [System or feature] technical specification

Status: Draft | Accepted | Implemented | Superseded
Owners: [People or team]
Last reviewed: [Date]

## Summary
[The useful answer in two or three sentences.]

## Problem and users
[Who needs what, and what evidence establishes the problem. Write it from the
perspective of whoever has the problem.]

## Requirements
- R1. [Observable required behavior]
- R2. [Observable required behavior]

## Non-goals
- [Behavior or system deliberately excluded]

## Design
[Components, responsibilities, data flow, and important boundaries. Name the
modules that will be built or changed, and give one owner for every durable
state transition.]

## Interfaces and data
[Routes, events, schemas, commands, or protocols. Describe the contract, not
the file it lives in.]

## Failure and recovery
[Expected failures, error behavior, retries, rollback, and operator recovery.]

## Security and privacy
[Trust boundaries, credentials, sensitive data, abuse limits.]

## Compatibility and rollout
[Migration, sequencing, feature flags, fallback, removal plan.]

## Verification
[The test seams, then the steps. Each step names the requirement it proves.]
- V1 (R1). [What to set up, at which seam, and what to assert]

## Open questions
- [Decision that still blocks acceptance]

## Related decisions
- [ADR, RFC, plan, issue, or source link]
```

</spec-template>

**Done when** every section has content or a reason it has none, and every `R` has at least one `V`.

#### 5. Review the spec

Read the spec against these questions. Fix what fails before you save.

- Can each requirement be tested without interpreting the author's intent?
- Does the design give one owner to every durable state transition?
- Are failure, privacy, migration and rollback real sections, not afterthoughts?
- Which details belong in an ADR instead of the maintained spec?

**Done when** all four questions pass.

#### 6. Save the spec

Save to `~/Desktop/agent-plans/<repo>/<YYYY-MM-DD>-<slug>-spec.md`:

- `<repo>` is the basename of the git repo root. If you are not in a repo, save to `~/Desktop/agent-plans/` directly.
- `<slug>` is the feature in kebab case, for example `expired-share-links`.

If a file with that name exists, do not overwrite it. Ask the user whether to replace it or save a new version.

Tell the user the path, the number of requirements and open questions, and any assumptions you made in step 1.

**Done when** the file exists and the user has the path.

### Examples

**Incorrect:**

```md
## Requirements
- R1. Expired share links are handled securely.

## Verification
- Add unit tests for `ShareLinkService.isExpired()` in `src/share/service.test.ts`.
```

"Handled securely" cannot be tested without guessing what the author meant. The verification tests a method instead of behaviour, names a file path that will go stale, and does not say which requirement it proves.

**Correct:**

```md
## Requirements
- R1. An expired share link returns the same public response as an unknown link.

## Verification
Seam: the share route, driven through the real route harness.
- V1 (R1). Create one valid link and one expired link.
- V2 (R1). Assert that the expired link and an unknown link return the same documented status and body.
- V3 (R1). Assert that the expired request does not read the document content.
```

The requirement is observable. The proof checks the response and also the sensitive boundary behind it.
