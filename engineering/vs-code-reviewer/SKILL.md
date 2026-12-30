---
name: vs-code-reviewer
description: Run a code review whose illustrated overview and guided review open in VS Code, with each file in the diff editor and line comments saved as drafts on the GitLab merge request or GitHub pull request, and whose findings report opens beside it in VS Code. Spawns a change explainer, pr-test-analyser, silent-failure-analyser, a coding standards reviewer, a colleague reviewer and — when they apply — a spec reviewer and a TypeScript standards reviewer sub-agent in parallel and reports their findings. Use this skill when the user asks to review code in VS Code, says "vs-code-reviewer", or wants to leave GitLab or GitHub comments on the diff from VS Code. For other code reviews, use code-reviewer.
---

## VS Code Review

This skill orchestrates a code review by delegating all analysis to specialised sub-agents. It produces two HTML pages:

1. **The overview.** It explains what the change delivers, for whom, and where its contracts and boundaries sit, with diagrams placed in among the prose. Its second tab is a guided review that walks the diff section by section. It opens in VS Code, where each file opens in the diff editor and line comments go to the merge request as GitLab drafts, or to the pull request as a pending GitHub review. The user reads it first.
2. **The review report.** It consolidates the reviewers' findings, with diagrams of the proposed changes. It opens in VS Code as a second page of the same review. The user reads it second, and uses it to judge the reviewers as well as the code.

The explainer does not see the findings, and the reviewers do not see the overview. Neither page is anchored on the other, so the user can compare what the change does with what the reviewers say about it.

Do not perform any analysis yourself. Your job is to gather context, brief the sub-agents, and present their output.

### Steps

Collect enough information to brief the sub-agents. Do not analyse the changes yourself, just gather the raw material.

1. **Understand the scope.** A review is either a **merge request review** or a **local review**. Take the first rule that applies:

    1. The user names a merge request or passes files: review those. A named merge request is a merge request review.
    2. The working tree has uncommitted changes (staged, unstaged or untracked, from `git status --porcelain`): a local review. This is how the user reviews code an agent wrote and left uncommitted, even on a branch that has a merge request. The exception is a merge request that an earlier review unstaged: when a `reset.txt` in an earlier review folder for this branch's merge request names the merge request's current `head_sha`, this is a merge request review again.
    3. `glab mr view --output json` finds a merge request for the current branch, or, when `origin` is on GitHub, `gh pr view --json number` finds a pull request: a merge request review.
    4. Otherwise: a local review of the branch's commits.

    **Merge request review.** Take `iid` and `diff_refs` from `glab mr view <iid> --output json | jq '{iid, source_branch, diff_refs}'`. Use `jq`, because a hook blocks `python -c`. Write `git diff <base_sha> <head_sha>`. GitLab anchors comments to those commits, so the guide must show the same diff. Run `git fetch` first if either commit is missing.

    **GitHub pull request.** Everything that says merge request applies to a GitHub pull request too. Use `gh` instead of `glab`. Take `number`, `headRefName`, `baseRefOid` and `headRefOid` from `gh pr view <number> --json number,headRefName,baseRefOid,headRefOid`. GitHub diffs a pull request against the merge base, so write `git diff $(git merge-base <baseRefOid> <headRefOid>) <headRefOid>`, and use that merge base as `base_sha` below. A merged pull request can still take comments, but `HEAD` is no longer its head, so skip the reset.

    **Local review.** The base is `git merge-base HEAD <default branch>`, using `origin/main` or `origin/master`. On the default branch itself with nothing uncommitted, the base is `HEAD~1`, so the review covers the last commit. Write `git diff <base>`, which compares the base with the working tree, so it covers the branch's commits and the uncommitted changes together. For untracked files, append `git diff --no-index /dev/null <file>` for each one. Do not stage anything to get them into the diff. A local review has no GitLab comments. Everything else is the same.

    **Make the review folder.** Every file the review writes goes in `~/Desktop/agent-plans/<repo>/reviews/<date>-<name>/`, so the user can come back to it. `<repo>` is the basename of the git repo root, `<date>` is today as `YYYY-MM-DD`, and `<name>` is `mr-<iid>` for a merge request review or the branch name for a local review, with `/` replaced by `-`. If that folder already exists, add `-2`, `-3` and so on. Below, `<review dir>` means this folder.

    Write the diff to `<review dir>/review.diff`. The sub-agents have no shell, so this file is how they see the change.

    **Check out the branch.** For a merge request review, the user reviews the change in their working tree, so check out the merge request's source branch at `head_sha` before the reset. Fetch the source branch first. If no local branch has that name, run `git switch -c <source_branch> --track origin/<source_branch>`. If one exists, switch to it, then run `git merge --ff-only origin/<source_branch>` to bring it up to `head_sha`. The checkout needs no confirmation, because the user asked for this step. Before it, check every condition below. If one fails, do not check out, skip the reset, and tell the user why:

    - The working tree is clean (`git status --porcelain` prints nothing). A switch could carry the user's changes onto the other branch, or fail part way. If anything is uncommitted, ask first.
    - An existing local branch has no commits that `head_sha` lacks (`git merge-base --is-ancestor <local branch> <head_sha>`). If it has, the user has work on it, so leave it alone.
    - The merge request is open. A merged one has no branch to review.

    Tell the user which branch they were on before, so they can switch back once the review is done.

    **Unstage the commits.** The user reviews a file and then stages it, so staging means "reviewed". Unstaging the commits also shows the whole change in the Source Control panel. After writing the diff, run `git reset <base>`, a mixed reset. Do not use `--soft`, because it leaves the changes staged. The base is `base_sha` for a merge request review, or the base from the local review. The reset moves only the branch pointer, so the working tree keeps every change. Files that the commits added show as untracked. The reset needs no confirmation, because the user asked for this step. Before it, check every condition below. If one fails, skip the reset and tell the user why:

    - For a merge request review, `HEAD` is `head_sha` on the merge request's source branch, after the checkout above. If the checkout was skipped, or the branch has commits the merge request lacks, do not reset.
    - The current branch is not the default branch.
    - At least one commit lies between the base and `HEAD`.
    - Nothing is staged. A reset unstages it, and the user's staged files may already mean "reviewed". If something is staged, ask first.

    Write the commit that `HEAD` was before the reset to `<review dir>/reset.txt`. Tell the user how to restore the commits: `git reset <that sha>` moves the branch back and leaves the working tree alone. Committing the changes again would make new commits that differ from the remote branch.

    Tell the user in one line which kind of review this is, what it covers, which branch is checked out, whether the commits were unstaged, and the review folder's path.

2. **Find the spec.** Look for the spec the change implements, in this order:

    - A spec path the user passed.
    - A `/to-spec` spec in `~/Desktop/agent-plans/<repo>/`, where `<repo>` is the basename of the git repo root. Match `*-spec.md` files against the branch name and the commit messages. If a matching `*-tickets/` folder exists, note it too.
    - If more than one spec matches, ask the user which one. If none matches, skip the spec reviewer and say so in the report. Do not ask.

    **Check for TypeScript.** The TypeScript reviewer runs only if the change touches `.ts`, `.tsx`, `.mts` or `.cts` files.

3. **Run the review.** Spawn these sub-agents in parallel, all in one message.

    Every sub-agent is defined in `agents/`, next to this file. The reviewers have read-only tools. The explainer can also write, but only its two files in the review folder. Do not read those files until step 9. Spawn each one by its agent type, and pass the inputs below. Every sub-agent gets `Diff: <diff file from step 1>. Repo root: <repo root>.` Every reviewer, but not the explainer, also gets `Findings format: <skill dir>/references/findings-format.md.` That file gives every reviewer the same output shape, so the report can lay their findings side by side.

    If an agent type is not available (the files are not linked into `~/.claude/agents/`, or you are not in Claude Code), spawn a `general-purpose` sub-agent instead. Tell it to read its file in `agents/` and follow it. Tell a reviewer to edit nothing, and tell the explainer to write only its two files.

    - **Change explainer** (`vs-code-reviewer-explainer`, `agents/change-explainer.md`) — Always runs. Writes the overview: what the change delivers, for whom, its contracts, business rules and behaviour changes, with diagrams. It also writes a guided review that walks the diff file by file. It writes `<review dir>/overview.fragment.html` and `<review dir>/guide.json`, and replies with their paths.

        - Description: "Explain the change"
        - Also pass: "Crayond references: <skill dir>/../crayond/references/. Review folder: <review dir>."

    - **Test coverage analyser** (`vs-code-reviewer-test-coverage`, `agents/pr-test-analyser.md`) — Always runs. Reviews test coverage quality and completeness.

        - Description: "Analyze test coverage"

    - **Silent failure analyser** (`vs-code-reviewer-silent-failure`, `agents/silent-failure-analyser.md`) — Always runs. Reviews for silent failures, inadequate error handling, and inappropriate fallback behavior.

        - Description: "Analyze error handling"

    - **Coding standards reviewer** (`vs-code-reviewer-coding-standards`, `agents/coding-standards.md`) — Always runs. It checks the change against the `coding-standards` skill.

        - Description: "Review coding standards"
        - Also pass: "Coding standards skill: <skill dir>/../coding-standards/SKILL.md."

    - **Colleague reviewer** (`vs-code-reviewer-colleague`, `agents/colleague-reviewer.md`) — Always runs. Reviews the change the way a senior teammate who owns the domain does: naming, where logic lives, unneeded layers, data history, robustness, contracts between services, unconfirmed business rules and user-facing behaviour.

        - Description: "Review as a colleague"

    - **Spec reviewer** (`vs-code-reviewer-spec`, `agents/spec-reviewer.md`) — Only if step 2 found a spec.

        - Description: "Review against spec"
        - Also pass: "Spec: <spec path>. Tickets: <tickets folder, or none>."

    - **TypeScript standards reviewer** (`vs-code-reviewer-typescript`, `agents/typescript-standards.md`) — Only if step 2 found TypeScript in the change.
        - Description: "Review TypeScript standards"

4. **Open the overview as soon as the explainer returns.** Do not wait for the reviewers. The user reads the overview while the review runs.

    - Render the template with the explainer's two files. `--body` puts the fragment in place of the template's `BODY` comment. Pass `--mr <iid>` for a GitLab merge request, or `--pr <number>` for a GitHub pull request. For a local review, pass `--base <sha>`, the base from step 1. The guide's diffs then compare that commit with the working tree, and take no GitLab comments. `--open` opens the result in VS Code.

        ```sh
        bun <skill dir>/scripts/render-report.mjs <skill dir>/assets/overview-template.html \
          --body <review dir>/overview.fragment.html --out <review dir>/overview.html \
          --guide <review dir>/guide.json --patch <review dir>/review.diff --repo <repo root> --mr <iid> --open    # or --pr <number>
        ```

        On a Pele error, fix only the syntax that the error names in the explainer's file, using the crayond reference for that type, and render it again. Do not change what a diagram says. If the script names guide files the patch lacks, correct those paths in `guide.json` to the paths the diff uses, and render it again. Files the guide leaves out still appear, under "Not placed in a section".

    - The overview opens in VS Code, with the guide's sections and files in the "Guided Review" view under the Code Review icon in the Activity Bar. When the commits are unstaged, each section shows how many of its files are reviewed, and a file is ticked once its change is staged. If nothing opens, the extension is not installed: run `bun run ensure-installed` in `<skill dir>/vscode`, then render again.
    - Tell the user the overview is open in VS Code, and say that the review is still running. For a merge request review, also say that the "+" on a diff line starts a draft comment (a GitLab draft note, or a comment on your pending GitHub review), and that "Submit Review" in the Guided Review view publishes the drafts.

5. **Collect findings.** Wait for every reviewer to complete and gather their reports. If the user asks about the overview in the meantime, answer them, and let the reviewers keep running.

6. **Write the report as an HTML file.** Do not print the report in the terminal. Copy `assets/report-template.html` to `<review dir>/report.src.html` and fill it in. Keep the template's styles: they theme the page and its diagrams for light and dark mode. Use these sections, in this order:

    1. **Verdict.** A brief overall assessment and the priority issues to address first.
    2. **Test Coverage** (pr-test-analyser), grouped by `group`.
    3. **Error Handling** (silent-failure-analyser).
    4. **Coding Standards.** `Design` findings, then `Comments and docs` findings.
    5. **Colleague Review.** Findings grouped by `group`, the checklist section.
    6. **Spec (<spec file name>).** A table from `requirements`, with one row per requirement: Requirement, Status (done / partial / missing), Evidence (one line). Under it, the findings grouped by `group`.
    7. **TypeScript Standards.** Findings grouped by file, each marked [hard] or [judgement] from `group`.

    Every reviewer returns the same JSON shape, from `references/findings-format.md`. Put the reviewer's `summary` under its section heading. Turn each finding into a `.finding` card: tag it with its `severity`, then give the `title`, the `quote` as code when there is one, the `body` and the `fix`, and `file:line` in a `.src` line, written `<p class="src">path/from/the/diff.py:42</p>` with the repo-relative path the diff uses and the finding's `line` (just the path when `line` is null). The render turns that line into an "Open diff" button, which opens the file's diff at that line so the user can comment there. Put any other text, such as "Also raised by", in its own `.src` line. Keep each reviewer's severity, so the user can judge the reviewers as well as the code.

    When several reviewers report the same issue, keep it once, in the section of the reviewer who reported it first in the order above. Add "Also raised by <reviewers>" to the card.

    If a sub-agent finds no issues, say so rather than leaving the section empty. If the change has no TypeScript, leave out the TypeScript Standards section. If no spec was found, keep the Spec section and write "No spec found in ~/Desktop/agent-plans/<repo>/. Pass a spec path to review against one."

    Keep the Spec section separate from the others. Code can be well tested and still build the wrong thing, and the reverse. Merging the sections lets one hide the other.

7. **Draw the proposed changes.** Add a diagram wherever a picture makes a finding or a proposed change easier to grasp than prose. Good places are a guard or decision flow that should change, a sequence that goes wrong, what a change touches outside its own module, or before-and-after state. Skip diagrams for naming, comment and import nits. Two to four diagrams is typical.

    - Load the `crayond` skill for how to choose the diagram type and how to write Pele's Mermaid. Read the reference for the chosen type before writing.
    - Draw the real mechanism with real names. You may read the code a diagram depicts to get it right. That reading is for accuracy only, so do not add findings of your own.
    - Write each diagram as `<pre class="mermaid" data-title="<slug>">…</pre>` next to the finding it explains, followed by a one-line `.caption`. Escape `<` and `&` in the source. When a diagram mixes current and proposed parts, outline the proposed nodes with a `classDef` and say so in the caption.
    - Render the page. Each block becomes inline SVG, so the file is static and needs no script or network:

        ```sh
        bun <skill dir>/scripts/render-report.mjs <review dir>/report.src.html --out <review dir>/report.html \
          --review <review dir>/overview.review.json --open
        ```

        `--review` adds the report to the manifest that step 4 wrote, so the extension shows it with the overview. On a Pele error it names the diagram, line and column, and exits 1. Fix the source and run it again.

8. **The report opens in VS Code.** `--open` opens it as a "Findings" tab beside the overview, and keeps the open review and its draft comments. "Show Findings" in the Guided Review view brings it back. Tell the user the report's full path in one line.

9. **Load the review into this session.** The user asks their questions here, while they read, so this session must already hold what the user sees. Now that the report is written, read `<review dir>/overview.fragment.html` and `<review dir>/guide.json`. Waiting until now keeps the report unanchored on the overview. You already hold the findings, from the reviewers' replies and `report.src.html`. Answer the user's questions from these three, and read the code a question points at before you answer it. Do not summarise the overview back to the user.

    The report takes no comments itself. Each finding's "Open diff" button opens its file at its line in the diff editor, where the "+" starts a draft comment. Ask the user to reply in the chat with notes on the findings or the reviewers, and to put comments on the code as drafts from the diff editor (merge request and pull request reviews only). Act on each note. If issues were found and the user has no notes, ask whether they want to address any of them.

**Incorrect:**

Waiting for the reviewers before opening the overview. Passing the findings to the explainer, or the overview to the reviewers. Running only some of the analysers that apply, or running them sequentially when they could run in parallel. Reporting findings without clear attribution to which analyser found what. Leaving out a requirement from the Spec table because the diff does not touch it: a requirement the diff does not touch is "missing", and that is a finding.

**Correct:**

Spawning the change explainer, the test coverage, silent failure, coding standards and colleague reviewers, and the spec and TypeScript reviewers when they apply, in parallel using the Task tool, waiting for all of them to complete, opening the overview in VS Code as soon as the explainer returns, then writing a structured HTML report that clearly separates test coverage, error handling, coding standards, colleague, spec and TypeScript findings, with one Spec table row for every requirement, a verdict with the priority issues, and diagrams of the proposed changes where they help. The overview opens in VS Code with its guided review, and the report opens beside it in VS Code. Neither is printed in the terminal.
