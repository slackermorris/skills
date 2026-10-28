---
name: coding-standards
description: >
  How to write and change code so the codebase stays easy to reason about and easy to
  change: keep it simple and plain rather than clever, follow the
  patterns already in the code, and keep comments short and about the code itself, never
  about plans, specs, tickets or the conversation. Use this skill whenever you are about to
  write, change, refactor or implement code, or write code comments or docs, in any
  language. Also use it when reviewing code against these standards.
metadata:
  last-used: "2026-10-28"
---

## Coding Standards

Above everything else, a quality codebase is one that is easy to reason about and easy to change. Every rule below serves that goal. When a rule and the goal disagree, the goal wins.

- **Easy to reason about**: a reader can tell what the code does, and why, from the code in front of them. They do not need to trace through layers, hold hidden state in their head, or know history that is not in the repo.
- **Easy to change**: a new requirement means a small, local edit. It does not mean edits scattered across many files, or unwinding an abstraction that guessed the future wrong.

Write for the next engineer. They have the code and the git history. They do not have your plan, your spec, your tickets, or this conversation.

The repo's own standards win. If the repo documents a rule (`CODING_STANDARDS.md`, `CONTRIBUTING.md`, `AGENTS.md`, `CLAUDE.md`) that disagrees with a rule here, follow the repo.

### Design

#### Be plain, not clever

- Write the simplest code that meets the requirement. Plain and explicit is better than short and clever.
- Prefer a few obvious lines over one dense expression. A reader must not have to run the code in their head to know what it does.
- In application code, do not use type-level tricks: conditional types, mapped types, deep generics, or overloads. Use them only when the repo already does, for the same purpose.

#### Follow the code that is already there

- Before you write something new, find how nearby code does the same thing. Do it the same way: the same libraries, error handling, naming and file layout.
- Do not bring in a new library or pattern when the repo has one that does the job.
- If the existing pattern is wrong, follow it anyway and tell the user. Changing a pattern is a separate decision.

#### Build only what is needed now

- Do not add an abstraction, helper, generic, option, flag or extension point until there is a second real use for it. One use is not a pattern.
- Do not add a seam (an interface, an injected dependency, an adapter) unless something actually varies across it, such as a real second implementation or a test fake.
- Do not handle cases that cannot happen. Handle the failures that can.
- In tests, inline setup and assertion helpers into each test, even when several tests repeat them. A test should read top to bottom without jumping to a helper. Shared builders and mocks the repo already provides are fine.

#### Keep the change small

- Change only what the task needs. Do not rename, reformat, reorganise or "tidy" code the task does not touch.
- If a refactor would make the task easier, stop and say so. It is a separate change.

### Comments and docs

#### Comments say why, not what

- Write a comment only when the code cannot say it: a reason, a constraint, a non-obvious consequence, or a workaround and what it works around.
- If the code needs a comment to explain what it does, rename or restructure the code instead.
- Keep a comment to one or two lines. A longer comment usually means the code is too complex.

#### Point only at things the reader can see

A comment, docstring, test name or doc must make sense to someone who only has the repo. Never refer to:

- plans, specs, tickets, ADR drafts, or anything in `~/Desktop/agent-plans/` or another local folder
- requirement or step IDs, such as `R1`, `V2`, "ticket 03", or "phase 2"
- the conversation: "as discussed", "per the spec", "as requested", "the user wants"
- the agent: "I added", "we decided", "Claude", "the AI"

A link to something durable and shared is fine: a public issue, a vendor doc, an RFC, or an ADR committed to the repo.

#### Describe the code as it is, not how it got there

- Do not describe history: "now uses", "previously", "changed from", "new", "updated to", "refactored". That belongs in the commit message.
- Do not leave notes about removed code. Delete it. Git remembers.

#### Do not write docs nobody asked for

- Do not create a README, a docs page, or a markdown summary of your work unless the user asks.
- Do not add docstrings that repeat the function signature. Add one only to explain behaviour the name and types do not show.

### Before you finish

Read your own diff and check:

1. Is the code as easy to reason about and to change as before, or easier? If it is harder, simplify it before anything else.
2. Is there anything here the task did not need? Remove it.
3. Is there an abstraction with only one use? Inline it.
4. Does any comment explain *what* instead of *why*? Fix the code or delete the comment.
5. Does any comment, docstring or test name refer to a plan, a spec, an ID, the conversation or the history? Rewrite it so it stands alone, or delete it.

### Examples

**Incorrect:**

```ts
// R2: per the spec, expired links must look like unknown links (see agent-plans/2026-10-17-expired-links-spec.md)
// Now uses the new LinkPolicy strategy instead of the old inline check
const policy = createLinkPolicy<ShareLink>({ strategies: [expiryStrategy] });
if (!policy.evaluate(link).allowed) return notFound();
```

The comments point at a spec and an ID the reader cannot see, and describe history. The code adds a generic policy and strategy system for one check.

**Correct:**

```ts
// Expired links return the same response as unknown links, so a caller cannot tell which links exist.
if (link.expiresAt <= now) return notFound();
```

One plain check, and one comment that gives the reason and stands on its own.
