---
name: code-reviewer
description: Run a code review by spawning pr-test-analyser, silent-failure-analyser, a coding standards reviewer and — when they apply — a spec reviewer and a TypeScript standards reviewer sub-agent in parallel and reporting their findings. Use this skill whenever the user wants to review code, says "review this", "run a code review", "check this code", or wants feedback on code quality.
metadata:
  last-used: "2026-10-01"
---

## Code Review

This skill orchestrates a code review by delegating all analysis to specialised sub-agents and then consolidating their findings into a single report. Do not perform any analysis yourself. Your job is to gather context, brief the sub-agents, and present their output.

### Steps

Collect enough information to brief the sub-agents. Do not analyse the changes yourself, just gather the raw material.

1. **Understand the scope.** Determine what code to review:
   - If the user specified files or a PR, use those.
   - If unstaged/staged changes exist, review those changes.
   - If nothing is specified, review the most recent commit or the current branch's diff against main/master.

2. **Find the spec.** Look for the spec the change implements, in this order:
   - A spec path the user passed.
   - A `/to-spec` spec in `~/Desktop/agent-plans/<repo>/`, where `<repo>` is the basename of the git repo root. Match `*-spec.md` files against the branch name and the commit messages. If a matching `*-tickets/` folder exists, note it too.
   - If more than one spec matches, ask the user which one. If none matches, skip the spec reviewer and say so in the report. Do not ask.

   **Check for TypeScript.** The TypeScript reviewer runs only if the change touches `.ts`, `.tsx`, `.mts` or `.cts` files.

3. **Run the review.** Spawn these sub-agents in parallel.

   Every sub-agent keeps its prompt in `agents/`, next to this file. Do not read those files yourself. Spawn a `general-purpose` sub-agent, and tell it to read its prompt file and follow it. Give it the absolute path, and the inputs the file lists under "What you receive".

   - **Test coverage analyser** (`agents/pr-test-analyser.md`) — Always runs. Reviews test coverage quality and completeness.
     - Description: "Analyze test coverage"
     - Prompt: "Read <skill dir>/agents/pr-test-analyser.md and follow it. Scope: <scope from step 1>."

   - **Silent failure analyser** (`agents/silent-failure-analyser.md`) — Always runs. Reviews for silent failures, inadequate error handling, and inappropriate fallback behavior.
     - Description: "Analyze error handling"
     - Prompt: "Read <skill dir>/agents/silent-failure-analyser.md and follow it. Scope: <scope from step 1>."

   - **Coding standards reviewer** (`agents/coding-standards.md`) — Always runs. It checks the change against the `coding-standards` skill, at `../coding-standards/SKILL.md` from this skill's directory.
     - Description: "Review coding standards"
     - Prompt: "Read <skill dir>/agents/coding-standards.md and follow it. Scope: <scope from step 1>. Coding standards skill: <skill dir>/../coding-standards/SKILL.md."

   - **Spec reviewer** (`agents/spec-reviewer.md`) — Only if step 2 found a spec.
     - Description: "Review against spec"
     - Prompt: "Read <skill dir>/agents/spec-reviewer.md and follow it. Scope: <scope from step 1>. Spec: <spec path>. Tickets: <tickets folder, or none>."

   - **TypeScript standards reviewer** (`agents/typescript-standards.md`) — Only if step 2 found TypeScript in the change.
     - Description: "Review TypeScript standards"
     - Prompt: "Read <skill dir>/agents/typescript-standards.md and follow it. Scope: <scope from step 1>."

4. **Collect findings.** Wait for every sub-agent to complete and gather their reports.

5. **Report findings.** Present a synthesized review to the user with this structure:

   ```
   ## Code Review Results

   ### Test Coverage (pr-test-analyser)
   - [Findings from the test analyser]

   ### Error Handling (silent-failure-analyser)
   - [Findings from the error handling analyser]

   ### Coding Standards
   - [Design findings, then comments and docs findings, each with the quoted line and the fix]

   ### Spec (<spec file name>)
   | Requirement | Status | Evidence |
   |---|---|---|
   | R1 | done / partial / missing | [one line] |
   - [Untested verification steps, scope creep, and wrong implementations]

   ### TypeScript Standards
   - [Findings, grouped by file, each marked [hard] or [judgement]]

   ### Summary
   - [Brief overall assessment]
   - [Priority issues that should be addressed first]
   ```

   If a sub-agent finds no issues, state that clearly rather than leaving the section empty. If the change has no TypeScript, leave out the TypeScript Standards section. If no spec was found, keep the Spec section and write "No spec found in ~/Desktop/agent-plans/<repo>/. Pass a spec path to review against one."

   Keep the Spec section separate from the other two. Code can be well tested and still build the wrong thing, and the reverse. Merging the sections lets one hide the other.

6. **Offer next steps.** If issues were found, ask the user if they want to address any of them.

**Incorrect:**

Running only some of the analysers that apply, or running them sequentially when they could run in parallel. Reporting findings without clear attribution to which analyser found what. Leaving out a requirement from the Spec table because the diff does not touch it: a requirement the diff does not touch is "missing", and that is a finding.

**Correct:**

Spawning the test coverage, silent failure and coding standards reviewers, and the spec and TypeScript reviewers when they apply, in parallel using the Task tool, waiting for all of them to complete, then presenting a structured report that clearly separates test coverage, error handling, coding standards, spec and TypeScript findings, with one Spec table row for every requirement and a summary of priority issues.
