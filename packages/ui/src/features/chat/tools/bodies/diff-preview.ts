import type { DiffHunk } from '@qlan-ro/mainframe-types';

export interface DiffLine {
  kind: 'add' | 'del' | 'ctx';
  number: number;
  text: string;
  gap: number;
  hunk: number;
}

export function diffLines(hunks: readonly DiffHunk[]): DiffLine[] {
  return hunks.flatMap((hunk, index) => {
    let before = hunk.oldStart;
    let after = hunk.newStart;
    const prev = hunks[index - 1];
    const gap = prev ? Math.max(0, after - prev.newStart - prev.newLines) : 0;
    return hunk.lines
      .filter((line) => !line.startsWith('\\'))
      .map((line, i) => {
        const kind = line[0] === '+' ? 'add' : line[0] === '-' ? 'del' : 'ctx';
        const number = kind === 'del' ? before : after;
        if (kind !== 'add') before++;
        if (kind !== 'del') after++;
        return { kind, number, text: line.slice(1), gap: i ? 0 : gap, hunk: index } as const;
      });
  });
}

export function previewLines(lines: DiffLine[]) {
  if (lines.length <= 16) return lines;
  const preview: DiffLine[] = [];
  let gap = 0;
  let height = 0;
  for (const [index, line] of lines.entries()) {
    gap += line.gap;
    const changed = (other?: DiffLine) => other?.hunk === line.hunk && other.kind !== 'ctx';
    if (!changed(line) && !changed(lines[index - 1]) && !changed(lines[index + 1])) {
      gap++;
      continue;
    }
    height += gap ? 2 : 1;
    if (height > 20) break;
    preview.push({ ...line, gap });
    gap = 0;
  }
  return preview.length ? preview : lines.slice(0, 20);
}
