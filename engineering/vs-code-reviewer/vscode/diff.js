// Reads `git diff` output into the line pairs a GitLab diff comment is anchored to.
// GitLab accepts a comment only on a line its diff shows: an added line by its
// new number, a removed line by its old number, and a context line by both.

// Files keyed by the path the guide names them by: the new path, or the old
// path of a deleted file. Each maps the line numbers on one side of the diff to
// the matching line on the other side, or null for an added or removed line.
function parseDiff(text) {
  const files = new Map();
  for (const block of text.split(/^(?=diff --git )/m)) {
    if (!block.startsWith('diff --git ')) continue;
    const lines = block.split('\n');
    const header = /^diff --git a\/(.+) b\/(.+)$/.exec(lines[0]);
    let oldPath = header?.[1] ?? null;
    let newPath = header?.[2] ?? null;
    const oldLines = new Map();
    const newLines = new Map();
    let oldLine = 0;
    let newLine = 0;
    let inHunk = false;

    for (const line of lines.slice(1)) {
      const hunk = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line);
      if (hunk) {
        inHunk = true;
        oldLine = Number(hunk[1]);
        newLine = Number(hunk[2]);
      } else if (!inHunk) {
        if (line === '--- /dev/null') oldPath = null;
        else if (line === '+++ /dev/null') newPath = null;
        else if (line.startsWith('--- a/')) oldPath = line.slice(6);
        else if (line.startsWith('+++ b/')) newPath = line.slice(6);
        else if (line.startsWith('rename from ')) oldPath = line.slice(12);
        else if (line.startsWith('rename to ')) newPath = line.slice(10);
      } else if (line.startsWith('+')) {
        newLines.set(newLine++, null);
      } else if (line.startsWith('-')) {
        oldLines.set(oldLine++, null);
      } else if (line.startsWith(' ')) {
        oldLines.set(oldLine, newLine);
        newLines.set(newLine++, oldLine++);
      }
    }
    // An empty added or deleted file has no ---/+++ lines, so its mode line decides.
    if (/^new file mode /m.test(block)) oldPath = null;
    if (/^deleted file mode /m.test(block)) newPath = null;
    files.set(newPath ?? oldPath, { oldPath, newPath, oldLines, newLines });
  }
  return files;
}

// The old and new paths and lines GitLab needs to anchor a comment on `line`
// of one side ('old' or 'new') of the file, or null when the diff does not
// show that line.
function linePosition(file, side, line) {
  const lines = side === 'new' ? file.newLines : file.oldLines;
  if (!lines.has(line)) return null;
  const other = lines.get(line);
  const oldLine = side === 'old' ? line : other;
  const newLine = side === 'new' ? line : other;
  const position = { old_path: file.oldPath ?? file.newPath, new_path: file.newPath ?? file.oldPath };
  if (oldLine !== null) position.old_line = oldLine;
  if (newLine !== null) position.new_line = newLine;
  return position;
}

// Runs of consecutive line numbers as [first, last] pairs.
function lineRuns(numbers) {
  const runs = [];
  for (const n of [...numbers].sort((a, b) => a - b)) {
    const last = runs.at(-1);
    if (last && n === last[1] + 1) last[1] = n;
    else runs.push([n, n]);
  }
  return runs;
}

module.exports = { parseDiff, linePosition, lineRuns };
