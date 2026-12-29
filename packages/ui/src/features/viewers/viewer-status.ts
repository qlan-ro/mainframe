/** The facts below a file. The tab already says its name and kind. */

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
}

/** '1200 × 520' and '86 KB' */
export function pictureFacts({ w, h, bytes }: PictureFacts): string[] {
  return [...(w !== undefined && h !== undefined ? [`${w} × ${h}`] : []), ...(bytes > 0 ? [formatBytes(bytes)] : [])];
}

/** '12 rows' and '5 columns', or '3 of 12 rows' with a filter */
export function tableFacts({ rows, cols, shown }: { rows: number; cols: number; shown: number }): string[] {
  return [`${shown === rows ? '' : `${shown} of `}${count(rows, 'row')}`, count(cols, 'column')];
}

export function textFacts(text: string): string[] {
  const words = text.trim() === '' ? 0 : text.trim().split(/\s+/).length;
  return [count(words, 'word'), count(text.split('\n').length, 'line')];
}
