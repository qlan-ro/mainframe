export const LONG_TEXT_THRESHOLD = 600;

export function isPastedTextName(name: string): boolean {
  return /^pasted-text-\d+\.txt$/.test(name);
}
