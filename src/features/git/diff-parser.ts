export type DiffLineKind = 'file' | 'hunk' | 'add' | 'del' | 'context' | 'meta' | 'nonewline';

export interface DiffLine {
  kind: DiffLineKind;
  text: string;
  oldNo?: number;
  newNo?: number;
}

export interface DiffCell {
  no: number;
  text: string;
  kind: 'add' | 'del' | 'context';
}

export interface SideRow {
  kind: DiffLineKind;
  header?: string;
  left?: DiffCell;
  right?: DiffCell;
}

export interface ParsedDiff {
  lines: DiffLine[];
  sideRows: SideRow[];
  maxChars: number;
  isBinary: boolean;
  fileCount: number;
}

const HUNK_PATTERN = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@(.*)$/;

function parseFileHeader(line: string): string | null {
  if (!line.startsWith('diff --git ')) return null;
  const match = /^diff --git a\/(.+?) b\/(.+)$/.exec(line);
  return match ? match[2] : line.replace(/^diff --git /, '');
}

export function parsePatch(patch: string): ParsedDiff {
  const lines: DiffLine[] = [];
  let oldNo = 0;
  let newNo = 0;
  let maxChars = 0;
  let fileCount = 0;
  let isBinary = false;

  for (const raw of patch.split('\n')) {
    const line = raw.replace(/\r$/, '');
    maxChars = Math.max(maxChars, line.length);

    const file = parseFileHeader(line);
    if (file !== null) {
      fileCount += 1;
      lines.push({ kind: 'file', text: file });
      oldNo = 0;
      newNo = 0;
      continue;
    }

    const hunk = HUNK_PATTERN.exec(line);
    if (hunk) {
      oldNo = Number(hunk[1]);
      newNo = Number(hunk[2]);
      lines.push({ kind: 'hunk', text: line });
      continue;
    }

    if (
      line.startsWith('index ') ||
      line.startsWith('--- ') ||
      line.startsWith('+++ ') ||
      line.startsWith('new file mode ') ||
      line.startsWith('deleted file mode ') ||
      line.startsWith('old mode ') ||
      line.startsWith('new mode ') ||
      line.startsWith('similarity index ') ||
      line.startsWith('rename from ') ||
      line.startsWith('rename to ')
    ) {
      continue;
    }

    if (line.startsWith('\\')) {
      lines.push({ kind: 'nonewline', text: line });
      continue;
    }

    if (line.startsWith('+')) {
      lines.push({ kind: 'add', text: line.slice(1), newNo });
      newNo += 1;
      continue;
    }
    if (line.startsWith('-')) {
      lines.push({ kind: 'del', text: line.slice(1), oldNo });
      oldNo += 1;
      continue;
    }
    if (line.startsWith(' ')) {
      lines.push({ kind: 'context', text: line.slice(1), oldNo, newNo });
      oldNo += 1;
      newNo += 1;
      continue;
    }
    if (line.startsWith('Binary files ') || line.startsWith('GIT binary patch')) {
      isBinary = true;
      lines.push({ kind: 'meta', text: line });
      continue;
    }
    if (line === '') {
      continue;
    }
    lines.push({ kind: 'meta', text: line });
  }

  // Side-by-side rows: pair deletions with additions inside each hunk.
  const sideRows: SideRow[] = [];
  let deletions: DiffCell[] = [];
  let additions: DiffCell[] = [];

  const flushPairs = () => {
    const count = Math.max(deletions.length, additions.length);
    for (let index = 0; index < count; index += 1) {
      sideRows.push({
        kind: deletions[index] ? 'del' : 'add',
        left: deletions[index],
        right: additions[index],
      });
    }
    deletions = [];
    additions = [];
  };

  for (const line of lines) {
    if (line.kind === 'file' || line.kind === 'hunk') {
      flushPairs();
      sideRows.push({ kind: line.kind, header: line.text });
      continue;
    }
    if (line.kind === 'del') {
      deletions.push({ no: line.oldNo ?? 0, text: line.text, kind: 'del' });
      continue;
    }
    if (line.kind === 'add') {
      additions.push({ no: line.newNo ?? 0, text: line.text, kind: 'add' });
      continue;
    }
    flushPairs();
    if (line.kind === 'context') {
      sideRows.push({
        kind: 'context',
        left: { no: line.oldNo ?? 0, text: line.text, kind: 'context' },
        right: { no: line.newNo ?? 0, text: line.text, kind: 'context' },
      });
    } else {
      sideRows.push({ kind: line.kind, header: line.text });
    }
  }
  flushPairs();

  return { lines, sideRows, maxChars, isBinary, fileCount };
}
