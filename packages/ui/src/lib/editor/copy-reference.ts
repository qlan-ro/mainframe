/**
 * copy-reference — pure `path:line` (or `path::SymbolChain`) clipboard-string builder.
 *
 * Port of packages/app-electron/src/renderer/components/editor/copy-reference.ts
 * Changes:
 *   - Removed Monaco editor + TS worker coupling (copyReference function)
 *   - buildReference is the stable pure export
 *   - buildReferenceForCm added: CM6-friendly entry point (no Monaco ICodeEditor)
 */

// ---------------------------------------------------------------------------
// buildReference — assemble the reference string
// ---------------------------------------------------------------------------

/**
 * Build a reference string from file path + symbol info.
 *
 * Tier 1 (symbol chain): `path::SymbolChain`
 * Tier 2 (word only):    `path:line (word)`
 * Tier 3 (nothing):      `path:line`
 *
 * @param filePath  Absolute or relative file path; defaults to "untitled".
 * @param line      1-based line number (from the editor position).
 * @param symbolChain  Optional dotted symbol chain.
 * @param word         Optional word under the cursor.
 * @param lineOffset   Added to `line` for tiers 2 and 3 only.
 */
export function buildReference(
  filePath: string | undefined,
  line: number,
  symbolChain?: string,
  word?: string,
  lineOffset?: number,
): string {
  const path = filePath ?? 'untitled';
  if (symbolChain) return `${path}::${symbolChain}`;
  const adjustedLine = line + (lineOffset ?? 0);
  if (word) return `${path}:${adjustedLine} (${word})`;
  return `${path}:${adjustedLine}`;
}

// ---------------------------------------------------------------------------
// buildReferenceForCm — CM6-friendly entry point
// ---------------------------------------------------------------------------

/**
 * Build a reference string for a CM6 cursor position.
 *
 * The `filePath` received here is always the canonical base-relative path from
 * the tab model (normalized at the intent boundary by `toFileRef` — F1 fix),
 * so copy-reference output is deterministic regardless of how the tab was opened.
 *
 * @param filePath  Canonical path from the tab model / CmEditor `path` prop.
 * @param line      0-based line number from CM6 (will be converted to 1-based).
 * @param word      Optional word under the cursor (CM6 word-at-pos).
 */
export function buildReferenceForCm(filePath: string | undefined, line: number, word?: string): string {
  // CM6 uses 0-based lines; buildReference expects 1-based.
  return buildReference(filePath, line + 1, undefined, word);
}

// ---------------------------------------------------------------------------
// writeToClipboard — thin async wrapper for the clipboard API
// ---------------------------------------------------------------------------

/**
 * Write `text` to the clipboard. Never throws; logs a warning and resolves
 * `false` when the write is rejected — WKWebView refuses `writeText` whenever
 * the document isn't focused, so callers that confirm with "Copied" must not
 * treat "the promise settled" as "the text is on the clipboard".
 */
export async function writeToClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch (err) {
    console.warn('[copy-reference] clipboard write failed', err);
    return false;
  }
}
