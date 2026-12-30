---
name: code-reviewer
description: Run a code review in two tabs, an illustrated overview of what the change delivers and a findings report, by spawning a change explainer, pr-test-analyser, silent-failure-analyser, a coding standards reviewer, a colleague reviewer and — when they apply — a spec reviewer and a TypeScript standards reviewer sub-agent in parallel and reporting their findings. Use this skill whenever the user wants to review code, says "review this", "run a code review", "check this code", or wants feedback on code quality.
---

## Code Review

This skill orchestrates a code review by delegating all analysis to specialised sub-agents. It produces two HTML pages, and the user annotates each one in its own Plannotator tab:

1. **The overview.** It explains what the change delivers, for whom, and where its contracts and boundaries sit, with diagrams placed in among the prose. The user reads it first, in place of the code.
2. **The review report.** It consolidates the reviewers' findings, with diagrams of the proposed changes. The user reads it second, and uses it to judge the reviewers as well as the code.

The explainer does not see the findings, and the reviewers do not see the overview. Neither page is anchored on the other, so the user can compare what the change does with what the reviewers say about it.

Do not perform any analysis yourself. Your job is to gather context, brief the sub-agents, and present their output.

### Steps

Collect enough information to brief the sub-agents. Do not analyse the changes yourself, just gather the raw material.

1. **Understand the scope.** Determine what code to review:

    - If the user specified files or a PR, use those.
    - If unstaged/staged changes exist, review those changes.
    - If nothing is specified, review the most recent commit or the current branch's diff against main/master.

    Write that diff to a file in your scratchpad directory, for example `git diff main...HEAD > <scratchpad>/review.diff`. The sub-agents have no shell, so this file is how they see the change. For untracked files, append `git diff --no-index /dev/null <file>` for each one. Do not stage anything to get them into the diff.

2. **Find the spec.** Look for the spec the change implements, in this order:

    - A spec path the user passed.
    - A `/to-spec` spec in `~/Desktop/agent-plans/<repo>/`, where `<repo>` is the basename of the git repo root. Match `*-spec.md` files against the branch name and the commit messages. If a matching `*-tickets/` folder exists, note it too.
    - If more than one spec matches, ask the user which one. If none matches, skip the spec reviewer and say so in the report. Do not ask.

    **Check for TypeScript.** The TypeScript reviewer runs only if the change touches `.ts`, `.tsx`, `.mts` or `.cts` files.

3. **Run the review.** Spawn these sub-agents in parallel, all in one message.

    Every sub-agent is defined in `agents/`, next to this file, as an agent with read-only tools. Do not read those files yourself. Spawn each one by its agent type, and pass the inputs below. Every reviewer gets `Diff: <diff file from step 1>. Repo root: <repo root>.`

    If an agent type is not available (the files are not linked into `~/.claude/agents/`, or you are not in Claude Code), spawn a `general-purpose` sub-agent instead. Tell it to read its file in `agents/` and follow it, and to edit nothing.

    - **Change explainer** (`code-reviewer-explainer`, `agents/change-explainer.md`) — Always runs. Writes the overview: what the change delivers, for whom, its contracts, business rules and behaviour changes, with diagrams. It also writes a guided review that walks the diff file by file. It returns an HTML fragment and a guide as JSON.

        - Description: "Explain the change"
        - Also pass: "Crayond references: <skill dir>/../crayond/references/."

    - **Test coverage analyser** (`code-reviewer-test-coverage`, `agents/pr-test-analyser.md`) — Always runs. Reviews test coverage quality and completeness.

        - Description: "Analyze test coverage"

    - **Silent failure analyser** (`code-reviewer-silent-failure`, `agents/silent-failure-analyser.md`) — Always runs. Reviews for silent failures, inadequate error handling, and inappropriate fallback behavior.

        - Description: "Analyze error handling"

    - **Coding standards reviewer** (`code-reviewer-coding-standards`, `agents/coding-standards.md`) — Always runs. It checks the change against the `coding-standards` skill.

        - Description: "Review coding standards"
        - Also pass: "Coding standards skill: <skill dir>/../coding-standards/SKILL.md."

    - **Colleague reviewer** (`code-reviewer-colleague`, `agents/colleague-reviewer.md`) — Always runs. Reviews the change the way a senior teammate who owns the domain does: naming, where logic lives, unneeded layers, data history, robustness, contracts between services, unconfirmed business rules and user-facing behaviour.

        - Description: "Review as a colleague"

    - **Spec reviewer** (`code-reviewer-spec`, `agents/spec-reviewer.md`) — Only if step 2 found a spec.

        - Description: "Review against spec"
        - Also pass: "Spec: <spec path>. Tickets: <tickets folder, or none>."

    - **TypeScript standards reviewer** (`code-reviewer-typescript`, `agents/typescript-standards.md`) — Only if step 2 found TypeScript in the change.
        - Description: "Review TypeScript standards"

4. **Open the overview as soon as the explainer returns.** Do not wait for the reviewers. The user reads the overview while the review runs.

    - Paste the explainer's fragment into a copy of `assets/overview-template.html` at `<scratchpad>/overview-<short-sha or branch>.src.html`, in place of the `BODY` comment. Save its guide JSON, unchanged, as `<scratchpad>/guide-<name>.json`.
    - Render it with the same script as the report (step 6). The guide becomes the page's "Guided review" tab: each section's overview, then the unified diff of each file it names.

        ```sh
        bun <skill dir>/scripts/render-report.mjs <scratchpad>/overview-<name>.src.html --out <scratchpad>/overview-<name>.html \
          --guide <scratchpad>/guide-<name>.json --patch <diff file from step 1>
        ```

        On a Pele error, fix only the syntax that the error names, using the crayond reference for that type, and render it again. Do not change what a diagram says. If the script names guide files the patch lacks, correct those paths in the guide to the paths the diff uses, and render it again. Files the guide leaves out still appear, under "Not placed in a section".

    - Open it in the background, so it does not block the rest of the review: `plannotator annotate <scratchpad>/overview-<name>.html --title "Overview · <name>"` with `run_in_background` and a `timeout` of `7200000`, so the tab outlives the default 30 minutes. This is the first tab.
    - Tell the user the overview's full path in one line, and say that the review is still running.

5. **Collect findings.** Wait for every reviewer to complete and gather their reports. If the user sends annotations on the overview in the meantime, answer them, and let the reviewers keep running.

6. **Write the report as an HTML file.** Do not print the report in the terminal. Copy `assets/report-template.html` to `<scratchpad>/review-<short-sha or branch>.src.html` and fill it in. Keep the template's styles: they theme the page and its diagrams for light and dark mode. Use these sections, in this order:

    1. **Verdict.** A brief overall assessment and the priority issues to address first.
    2. **Test Coverage** (pr-test-analyser).
    3. **Error Handling** (silent-failure-analyser).
    4. **Coding Standards.** Design findings, then comments and docs findings, each with the quoted line and the fix.
    5. **Colleague Review.** Findings grouped by checklist section, each written as an MR comment.
    6. **Spec (<spec file name>).** A table with one row per requirement: Requirement, Status (done / partial / missing), Evidence (one line). Under it, list untested verification steps, scope creep and wrong implementations.
    7. **TypeScript Standards.** Findings grouped by file, each marked [hard] or [judgement].

    Put each finding in a `.finding` card. Tag it `must`, `should` or `nit` by severity, or `ok` for something done well, and give the file and line in a `.src` line.

    If a sub-agent finds no issues, say so rather than leaving the section empty. If the change has no TypeScript, leave out the TypeScript Standards section. If no spec was found, keep the Spec section and write "No spec found in ~/Desktop/agent-plans/<repo>/. Pass a spec path to review against one."

    Keep the Spec section separate from the others. Code can be well tested and still build the wrong thing, and the reverse. Merging the sections lets one hide the other.

7. **Draw the proposed changes.** Add a diagram wherever a picture makes a finding or a proposed change easier to grasp than prose. Good places are a guard or decision flow that should change, a sequence that goes wrong, what a change touches outside its own module, or before-and-after state. Skip diagrams for naming, comment and import nits. Two to four diagrams is typical.

    - Load the `crayond` skill for how to choose the diagram type and how to write Pele's Mermaid. Read the reference for the chosen type before writing.
    - Draw the real mechanism with real names. You may read the code a diagram depicts to get it right. That reading is for accuracy only, so do not add findings of your own.
    - Write each diagram as `<pre class="mermaid" data-title="<slug>">…</pre>` next to the finding it explains, followed by a one-line `.caption`. Escape `<` and `&` in the source. When a diagram mixes current and proposed parts, outline the proposed nodes with a `classDef` and say so in the caption.
    - Render the page. Each block becomes inline SVG, so the file is static and needs no script or network:

        ```sh
        bun <skill dir>/scripts/render-report.mjs <scratchpad>/review-<name>.src.html --out <scratchpad>/review-<name>.html
        ```

        On a Pele error it names the diagram, line and column, and exits 1. Fix the source and run it again.

8. **Open the report in a second tab.** Run `plannotator annotate <scratchpad>/review-<name>.html --title "Code review · <name>"` with `run_in_background`, as for the overview. Plannotator runs each session on its own port, so the two tabs stay open together. Tell the user the report's full path in one line.

    Each tab returns its annotations when the user submits it. Say which page a note came from, and act on it. Notes on the overview are about what the change does or how it is explained. Notes on the report are about the findings or the reviewers. If issues were found and the user left no annotations on the report, ask whether they want to address any of them.

**Incorrect:**

Waiting for the reviewers before opening the overview. Passing the findings to the explainer, or the overview to the reviewers. Running only some of the analysers that apply, or running them sequentially when they could run in parallel. Reporting findings without clear attribution to which analyser found what. Leaving out a requirement from the Spec table because the diff does not touch it: a requirement the diff does not touch is "missing", and that is a finding.

**Correct:**

Spawning the change explainer, the test coverage, silent failure, coding standards and colleague reviewers, and the spec and TypeScript reviewers when they apply, in parallel using the Task tool, waiting for all of them to complete, opening the overview in its own tab as soon as the explainer returns, then writing a structured HTML report that clearly separates test coverage, error handling, coding standards, colleague, spec and TypeScript findings, with one Spec table row for every requirement, a verdict with the priority issues, and diagrams of the proposed changes where they help. The overview and the report open in two Plannotator tabs for inline comments, not printed in the terminal.
