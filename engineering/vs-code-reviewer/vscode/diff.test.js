const { expect, test } = require('bun:test');
const { parseDiff, linePosition, lineRuns } = require('./diff');

test('maps added, removed and context lines of a modified file', () => {
  const files = parseDiff(`diff --git a/src/a.ts b/src/a.ts
index 1111111..2222222 100644
--- a/src/a.ts
+++ b/src/a.ts
@@ -10,3 +10,4 @@ function f() {
 keep
-old
+new
+added
 tail
`);
  const file = files.get('src/a.ts');

  expect(linePosition(file, 'new', 10)).toEqual({ old_path: 'src/a.ts', new_path: 'src/a.ts', old_line: 10, new_line: 10 });
  expect(linePosition(file, 'old', 11)).toEqual({ old_path: 'src/a.ts', new_path: 'src/a.ts', old_line: 11 });
  expect(linePosition(file, 'new', 12)).toEqual({ old_path: 'src/a.ts', new_path: 'src/a.ts', new_line: 12 });
  expect(linePosition(file, 'new', 13)).toEqual({ old_path: 'src/a.ts', new_path: 'src/a.ts', old_line: 12, new_line: 13 });
  expect(linePosition(file, 'new', 14)).toBeNull();
  expect(lineRuns(file.newLines.keys())).toEqual([[10, 13]]);
});

test('keys an added file by its path and gives both GitLab paths', () => {
  const files = parseDiff(`diff --git a/new.ts b/new.ts
new file mode 100644
index 0000000..3333333
--- /dev/null
+++ b/new.ts
@@ -0,0 +1,2 @@
+one
+two
`);
  const file = files.get('new.ts');

  expect(file.oldPath).toBeNull();
  expect(linePosition(file, 'new', 2)).toEqual({ old_path: 'new.ts', new_path: 'new.ts', new_line: 2 });
});

test('keys a deleted file by its old path', () => {
  const files = parseDiff(`diff --git a/gone.ts b/gone.ts
deleted file mode 100644
index 4444444..0000000
--- a/gone.ts
+++ /dev/null
@@ -1 +0,0 @@
-bye
`);

  expect(linePosition(files.get('gone.ts'), 'old', 1)).toEqual({ old_path: 'gone.ts', new_path: 'gone.ts', old_line: 1 });
});

test('keeps both paths of a renamed file, with or without hunks', () => {
  const files = parseDiff(`diff --git a/a/styles.ts b/b/styles.ts
similarity 100%
rename from a/styles.ts
rename to b/styles.ts
diff --git a/x.ts b/y.ts
similarity 90%
rename from x.ts
rename to y.ts
index 5555555..6666666 100644
--- a/x.ts
+++ b/y.ts
@@ -1 +1 @@
-a
+b
`);

  expect(files.get('b/styles.ts')).toMatchObject({ oldPath: 'a/styles.ts', newPath: 'b/styles.ts' });
  expect(linePosition(files.get('y.ts'), 'old', 1)).toEqual({ old_path: 'x.ts', new_path: 'y.ts', old_line: 1 });
});

test('groups line numbers into runs', () => {
  expect(lineRuns([5, 1, 2, 3, 7, 8])).toEqual([[1, 3], [5, 5], [7, 8]]);
});
