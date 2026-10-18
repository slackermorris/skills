---
name: to-tickets
description: Break a spec, plan, or the current conversation into tracer-bullet tickets, each a short coding plan with its blocking edges, saved one file per ticket to ~/Desktop/agent-plans.
disable-model-invocation: true
metadata:
  last-used: "YYYY-MM-DD"
---

## To Tickets

Break a spec, a plan, or the current conversation into tickets that an agent can pick up and finish one at a time. Each ticket is a short coding plan: what to change, what not to touch, and how to prove it worked.

Every ticket carries four qualities:

- **Vertical** — it cuts a narrow but complete path through every layer (schema, API, UI, tests). When it is done, someone can demo it or verify it on its own.
- **Small** — an agent can finish it in one fresh context window.
- **Gated** — it names the tickets that **block** it. A ticket with no blockers can start now.
- **Provable** — each validation step can fail for the bug the ticket claims to prevent.

Break down: $ARGUMENTS

### Steps

#### 1. Gather the source

Work from whatever is already in the conversation. If the user passes a reference, read all of it:

- A spec or plan path, for example one that `/to-spec` saved in `~/Desktop/agent-plans/`.
- An issue number or URL. Read the body and the comments.

If the source is a spec with numbered requirements (`R1`, `R2`) and verification steps (`V1`, `V2`), keep those IDs. Step 3 uses them.

**Done when** you can state the outcome the whole set of tickets delivers in one sentence.

#### 2. Explore the codebase

If you have not explored the code the work touches, do it now. Use the project's glossary terms (`GLOSSARY.md`) in ticket titles and text, and respect the ADRs (`docs/adr/`) in the area you touch.

Look for a **prefactor**: a change that makes the real change easy. "Make the change easy, then make the easy change." A prefactor becomes the first ticket, and it blocks the tickets that need it.

**Done when** you know which modules change, and whether a prefactor comes first.

#### 3. Draft the slices

Break the work into **tracer bullets**: vertical slices, not horizontal layers. "Add the table", then "add the API", then "add the UI" is three horizontal tickets, and none can be verified alone. One slice that takes one behaviour through table, API and UI is a tracer bullet.

Give each ticket its blocking edges: only the tickets that truly gate it. Two tickets that touch the same file do not block each other unless one needs the other's behaviour.

If the source is a spec, give each ticket the requirements it delivers. Every requirement must belong to at least one ticket. Carry each requirement's verification steps into the ticket that delivers it.

**Wide refactors are the exception.** A wide refactor is one mechanical change (rename a column, retype a shared symbol) that breaks call sites across the whole codebase at once, so no vertical slice can land green. Sequence it as **expand–contract** instead:

1. **Expand**: add the new form beside the old, so nothing breaks.
2. **Migrate**: move the call sites over in batches (per package, per directory). Each batch is its own ticket, blocked by the expand. CI stays green, because the old form still exists.
3. **Contract**: delete the old form, in a ticket blocked by every migrate batch.

If even the batches cannot stay green alone, put them on one integration branch, and add a final integrate-and-verify ticket that they all block. Only that ticket promises green.

**Done when** every ticket is vertical (or part of an expand–contract), every edge is a real dependency, and every spec requirement has a ticket.

#### 4. Check the breakdown with the user

Show the proposed breakdown as a numbered list. For each ticket, show:

- **Title** — the outcome, in a few words
- **Blocked by** — the ticket numbers that gate it, or "none"
- **Delivers** — the end-to-end behaviour it makes work, and the requirement IDs if the source was a spec

Then ask:

- Is the size right, or is it too coarse or too fine?
- Is each blocking edge a real dependency?
- Should any tickets be merged or split?

Change the breakdown and show it again until the user approves it.

**Done when** the user has approved the breakdown.

#### 5. Write the tickets

Write one file per ticket, with the template below. Never put all the tickets in one file.

- Write each ticket as its own coding plan. An agent that reads only this ticket, with no other context, must know what to change and how to prove it.
- No file paths and no code snippets, because they go stale before the ticket is picked up. Name the module, route, event or schema instead. The exception is a snippet from a prototype that encodes a decision more precisely than prose can, such as a state machine, a schema or a type shape. Cut it down to the parts that hold the decision, and note that it came from a prototype.
- Do not add refactors that the outcome does not need. If one is needed, it is a prefactor ticket, not a step inside this one.
- Name the boundaries the change crosses: data, API, security, compatibility and UI. If a boundary is not crossed, do not mention it.

<ticket-template>

```md
# <NN>: <Outcome>

Blocked by: <ticket numbers and titles, or "None (can start immediately)">
Delivers: <spec requirement IDs, or omit this line if the source was not a spec>

## Problem
[What is wrong or missing, who is affected, and why it matters.]

## Scope
- [In-scope behavior or system]

## Not in scope
- [Explicit exclusion. Name the neighbouring tickets that own it, if any.]

## Current evidence
- [Relevant module, issue, log, metric, spec section, or prior decision]

## Implementation
1. [Change and where it belongs]
2. [Change and how it connects]
3. [Migration, rollout, or compatibility step]

## Risks and open questions
- [Risk, uncertainty, or decision still required]

## Validation
- [ ] [Command or automated check]
- [ ] [Browser, integration, migration, or operator proof]
- [ ] [Expected result]

## Documentation
- [Maintained document that must change, or "None"]
```

</ticket-template>

**Done when** every approved ticket has a file, and each file fills every section.

#### 6. Review the tickets

Read each ticket against these questions. Fix what fails before you save.

- Does it solve the stated problem, not only the visible symptom?
- Are the affected data, API, security, compatibility and UI boundaries named?
- Can each validation step fail for the bug the ticket claims to prevent?
- What maintained documentation must describe the result after the work is done?

**Done when** every ticket passes all four questions.

#### 7. Save the tickets

Save to `~/Desktop/agent-plans/<repo>/<YYYY-MM-DD>-<slug>-tickets/`:

- `<repo>` is the basename of the git repo root. If you are not in a repo, save under `~/Desktop/agent-plans/` directly.
- `<slug>` is the outcome in kebab case. If the source was a `/to-spec` spec, reuse its slug.
- Name each ticket `<NN>-<ticket-slug>.md`, numbered from `01` in dependency order: blockers first.
- Add an `index.md` that lists every ticket with its blockers, links the source, and names the **frontier**: the tickets whose blockers are all done. At the start, that is every ticket with no blockers.

If the folder exists, do not overwrite it. Ask the user whether to replace it or save a new version.

Tell the user the folder path, the number of tickets, and the tickets they can start now.

**Done when** the folder holds one file per ticket and an `index.md`, and the user has the path.

### Examples

**Incorrect:**

```md
# 01: Add expires_at column to share_links

# 02: Add expiry check to ShareLinkService

# 03: Show "link expired" message in the UI
```

These are horizontal slices. Ticket 01 cannot be demoed alone, and nothing works end to end until all three land.

**Correct:**

```md
# 01: Reject expired export links before object lookup

Blocked by: None (can start immediately)
Delivers: R1

## Problem
Expired links still reach the storage lookup, which leaks timing and spends a request.

## Scope
- Validate expiry in the download route before calling the object store.
- Preserve the existing not-found response shape.

## Not in scope
- Changing link lifetime or token format.

## Current evidence
- Spec R1 and V1–V3. The download route calls the object store before it checks expiry.

## Implementation
1. Move expiry validation into the shared download gate.
2. Return the existing 404 response before storage access.
3. Add an integration test that proves the object store is not called.

## Risks and open questions
- Verify that clock-skew behavior is unchanged with the existing boundary tests.

## Validation
- [ ] Run the route integration suite.
- [ ] Valid, expired and malformed links return the documented responses.
- [ ] The expired request never calls the object store.

## Documentation
- None. The public response does not change.
```

The ticket names the outcome, the boundary, the exact change and the proof. It goes through the route, the gate and the test in one slice, and it does not add unrelated refactors.
