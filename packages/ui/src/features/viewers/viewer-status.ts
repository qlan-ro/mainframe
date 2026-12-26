/** The facts beside a file's name. The name already says what kind of file it is. */

/** KB below 1 MB, without a trailing ".0"; MB with one decimal from there. */
export function formatBytes(bytes: number): string {
  const MB = 1024 * 1024;
  if (bytes >= MB) return `${(bytes / MB).toFixed(1)} MB`;
  return `${(bytes / 1024).toFixed(1).replace(/\.0$/, '')} KB`;
}

const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`;

interface PictureFacts {
  w?: number;
  h?: number;
  /** 0 where it is not known. */
  bytes: number;
  /** The zoom the picture is drawn at. Absent where no picture shows. */
  scale?: number;
}

/** '804×1740, 412 KB, 17%' */
export function pictureStatus({ w, h, bytes, scale }: PictureFacts): string {
  return [
    w !== undefined && h !== undefined && `${w}×${h}`,
    bytes > 0 && formatBytes(bytes),
    scale !== undefined && `${Math.round(scale * 100)}%`,
  ]
    .filter(Boolean)
    .join(', ');
}

/** '12 rows, 5 columns', or '3 of 12 rows, 5 columns' with a filter */
export function tableStatus({ rows, cols, shown }: { rows: number; cols: number; shown: number }): string {
  return `${shown === rows ? '' : `${shown} of `}${count(rows, 'row')}, ${count(cols, 'column')}`;
}

export function textStatus(words: number, lines: number): string {
  return `${count(words, 'word')}, ${count(lines, 'line')}`;
}
