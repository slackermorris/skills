---
name: simplify
description: "Simplify code by deleting unnecessary concepts, state, indirection, and work while keeping real features and public contracts."
---

# Simplify

Reduce concepts, state, indirection, and work — not just line count. Preserve real capabilities, public interfaces, error behavior, and lifecycle guarantees (removing a feature is a human product call, never a cleanup).

Adapted from Kit Langton's `simplify` skill (skills.kitlangton.com). This version adds lenses for domain boundaries, naming and tests, each tied to a rule in `coding-standards` or `api-design`.

## Tactics

- **Compose `swarm` on big scopes:** For PRs, subsystems, or whole-codebase passes, fan out disjoint `swarm` lenses (below), judged by a single lossless skeptic pass on a strong model against real callers and tests.
- **Pick the lenses that fit the scope:** Run only the lenses the change can trip. A diff with no tests skips the test lenses; a diff that renames nothing skips stale vocabulary. Stay within the swarm's worker budget.
- **Inspect fresh, not just the last diff:** On repeat passes, read current files and callers fresh so fixes that exposed new redundancy get caught.
- **Reject complexity-shifting churn:** Skip cosmetic rewrites and edits that just push complexity into a neighboring file. A clean pass with zero edits is a great result.
- **Verify behavior stayed intact:** Run affected tests and typechecks after each batch; report anything you couldn't verify.

## Lenses

Each lens asks one question. Give each swarm worker one lens, its question, and the rule it cites: the worker reads that section of the skill (`~/.claude/skills/<skill>/SKILL.md`) and nothing else from it.

| Lens | Question | Rule |
|------|----------|------|
| Dead code & single-use wrappers | "Does anything call this, and does the wrapper add anything?" | |
| Derivable / duplicate state & flags | "Can this value be computed from another one?" | `api-design` § Single source of truth |
| Reimplementing repo / framework primitives | "Does the repo or framework already do this?" | `coding-standards` § Follow the code that is already there |
| Leaky APIs / parameter sprawl | "How many callers change if this module's secret changes?" | `api-design` § Encapsulation, § Orthogonality |
| Hot-path wasted work | "Does this do work the result doesn't need?" | |
| Inversion | "How do we delete 40–50% of this while keeping the exact same behavior?" | |
| Caller logic in domain code | "Can I describe this function without naming its caller?" A domain function glued together for one caller, or named after it, belongs to the caller. | `coding-standards` § Keep domain code free of its callers; `api-design` § Encapsulation |
| Rules trapped in I/O | "Could this decision run on plain objects already in memory?" | `api-design` § Functional core, imperative shell |
| Synonyms | "Is this the same thing as that?" One concept, one word, across code, tests and docs. | `coding-standards` § One word per concept |
| Names without their domain | "Of what?" / "Which side is this?" Bare role names, and directional words outside a subject. | `coding-standards` § One word per concept |
| No production caller | "Who calls this in production, in this change?" A test is not a caller. | `coding-standards` § Build only what is needed now |
| Rule tested twice | "What does this test prove that the level below doesn't?" | `coding-standards` § Test each rule once |
| Restated test data | "Could this value be computed from the code that defines it?" | `coding-standards` § Test each rule once |
| Stale vocabulary | "Does this text name something the code still has?" Comments, docstrings, test names and messages. | `coding-standards` § Describe the code as it is |
