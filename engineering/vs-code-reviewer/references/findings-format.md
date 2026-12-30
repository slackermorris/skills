# Findings format

Every reviewer returns its findings in this one shape, so the report can show them side by side. Return one fenced `json` block and nothing after it:

```json
{"reviewer": "<your reviewer name, for example test-coverage>",
 "summary": "<two or three sentences: your overall view of the change>",
 "findings": [{"severity": "must | should | nit | ok",
               "group": "<the grouping your prompt names, or leave the key out>",
               "title": "<one line that states the finding>",
               "file": "<repo-relative path, exactly as the diff's b/ path>",
               "line": 42,
               "quote": "<the line or short hunk the finding is about, or leave the key out>",
               "body": "<what is wrong and why it matters, in at most three sentences>",
               "fix": "<the change you suggest, in one line, or an empty string for ok>"}]}
```

## Severity

- `must`: fix before merging. The change gives a wrong result, loses data, opens a security or audit gap, or breaks a contract.
- `should`: worth fixing in this change. Readers or users are worse off without it.
- `nit`: optional. A matter of taste, or a small polish.
- `ok`: something done well that the author should keep. Give it an empty `fix`.

If your prompt has its own rating scale, it says how each rating maps to a severity.

## Lines

`line` is the line in the file as it stands after the change. It is not a line number in the diff file. Read the file to find it. Use `null` when the finding is about the whole file or about something missing from it.

## Writing

- Put the most severe findings first.
- One finding per issue. Do not repeat a finding under a second group.
- Write plain text. Wrap identifiers in backticks.
- If you find nothing, return an empty `findings` list, and say in `summary` what you checked.
