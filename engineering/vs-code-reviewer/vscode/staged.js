// How much of each changed file is staged, from
//   git status --porcelain=v1 -z --no-renames --untracked-files=all
// The user stages a file once they have reviewed it, so a fully staged file
// counts as reviewed.
function stagingByPath(status) {
  const states = new Map();
  for (const entry of status.split('\0')) {
    if (!entry) continue;
    const [index, worktree] = entry;
    const path = entry.slice(3);
    if (index === ' ' || index === '?') states.set(path, 'unstaged');
    else states.set(path, worktree === ' ' ? 'staged' : 'partly');
  }
  return states;
}

module.exports = { stagingByPath };
