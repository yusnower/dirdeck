import { describe, expect, it } from 'vitest';
import { parsePatch } from '@/features/git/diff-parser';

const SIMPLE_PATCH = `diff --git a/src/app.ts b/src/app.ts
index 1111111..2222222 100644
--- a/src/app.ts
+++ b/src/app.ts
@@ -1,3 +1,4 @@
 const a = 1;
-const b = 2;
+const b = 3;
+const c = 4;
 const d = 5;
`;

describe('parsePatch', () => {
  it('returns an empty result for an empty patch', () => {
    const parsed = parsePatch('');
    expect(parsed.lines).toHaveLength(0);
    expect(parsed.fileCount).toBe(0);
    expect(parsed.isBinary).toBe(false);
  });

  it('counts file headers', () => {
    const parsed = parsePatch(`diff --git a/a.txt b/a.txt
--- a/a.txt
+++ b/a.txt
@@ -1 +1 @@
-old
+new
diff --git a/b.txt b/b.txt
--- a/b.txt
+++ b/b.txt
@@ -1 +1 @@
-x
+y
`);
    expect(parsed.fileCount).toBe(2);
  });

  it('numbers added and removed lines independently', () => {
    const parsed = parsePatch(SIMPLE_PATCH);
    const removed = parsed.lines.find((line) => line.kind === 'del');
    const added = parsed.lines.find((line) => line.kind === 'add');
    expect(removed?.oldNo).toBe(2);
    expect(added?.newNo).toBe(2);
  });

  it('strips the leading marker from line text', () => {
    const parsed = parsePatch(SIMPLE_PATCH);
    const added = parsed.lines.find((line) => line.kind === 'add');
    expect(added?.text).toBe('const b = 3;');
  });

  it('resets line numbers at each hunk', () => {
    const parsed = parsePatch(`diff --git a/a.txt b/a.txt
@@ -10,2 +10,2 @@
 keep
-old
+new
@@ -50,2 +50,2 @@
 keep2
-old2
+new2
`);
    const del = parsed.lines.filter((line) => line.kind === 'del');
    expect(del[0].oldNo).toBe(11);
    expect(del[1].oldNo).toBe(51);
  });

  it('drops index and mode metadata lines', () => {
    const parsed = parsePatch(SIMPLE_PATCH);
    expect(parsed.lines.some((line) => line.text.startsWith('index '))).toBe(false);
    expect(parsed.lines.some((line) => line.text.startsWith('--- '))).toBe(false);
    expect(parsed.lines.some((line) => line.text.startsWith('+++ '))).toBe(false);
  });

  it('detects binary patches', () => {
    const parsed = parsePatch(`diff --git a/logo.png b/logo.png
Binary files a/logo.png and b/logo.png differ
`);
    expect(parsed.isBinary).toBe(true);
  });

  it('keeps the "no newline at end of file" marker', () => {
    const parsed = parsePatch(`diff --git a/a.txt b/a.txt
@@ -1 +1 @@
-old
\\ No newline at end of file
`);
    expect(parsed.lines.some((line) => line.kind === 'nonewline')).toBe(true);
  });

  it('records the widest line', () => {
    const parsed = parsePatch(SIMPLE_PATCH);
    expect(parsed.maxChars).toBeGreaterThan(0);
  });

  it('pairs deletions with additions in side-by-side rows', () => {
    const parsed = parsePatch(SIMPLE_PATCH);
    const paired = parsed.sideRows.find(
      (row) => row.left?.kind === 'del' && row.right?.kind === 'add',
    );
    expect(paired).toBeDefined();
    expect(paired?.left?.text).toBe('const b = 2;');
    expect(paired?.right?.text).toBe('const b = 3;');
  });

  it('emits an add-only row when there is no matching deletion', () => {
    const parsed = parsePatch(`diff --git a/a.txt b/a.txt
@@ -1 +1,2 @@
 keep
+extra
`);
    const addOnly = parsed.sideRows.find((row) => row.kind === 'add' && !row.left);
    expect(addOnly?.right?.text).toBe('extra');
  });

  it('mirrors context lines onto both sides', () => {
    const parsed = parsePatch(SIMPLE_PATCH);
    const context = parsed.sideRows.find((row) => row.kind === 'context');
    expect(context?.left?.text).toBe(context?.right?.text);
  });

  it('tolerates CRLF line endings', () => {
    const parsed = parsePatch(SIMPLE_PATCH.replace(/\n/g, '\r\n'));
    expect(parsed.lines.some((line) => line.kind === 'add')).toBe(true);
    expect(parsed.lines.some((line) => line.text.endsWith('\r'))).toBe(false);
  });

  it('handles a file header without the a/ b/ prefix', () => {
    const parsed = parsePatch('diff --git weird/path\n@@ -1 +1 @@\n-a\n+b\n');
    expect(parsed.fileCount).toBe(1);
  });
});
