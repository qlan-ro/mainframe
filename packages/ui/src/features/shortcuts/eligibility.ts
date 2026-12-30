/**
 * Target eligibility — the three rules the dispatcher applies before firing a
 * matched chord: a `modalYielding` entry stands down while a modal dialog is
 * open, an `editorYielding` entry inside the code editor's own keymap (AC 5),
 * and a chord that carries no modifier is suppressed while a text field has
 * focus so typed letters don't fire shortcuts (D7's text-field rule, keyed on
 * the RESOLVED chord, not the descriptor's `mod` flag — see fact 20).
 */
import type { ResolvedChord, ShortcutDescriptor } from './shortcut-types';

const TEXT_INPUT_TAGS = new Set(['INPUT', 'TEXTAREA']);

/** The overlays of `ui/dialog` and `ui/alert-dialog`; a docked panel with the dialog role has none. */
const OPEN_MODAL =
  '[data-slot="dialog-overlay"][data-state="open"],[data-slot="alert-dialog-overlay"][data-state="open"]';

export const isModalOpen = (): boolean => document.querySelector(OPEN_MODAL) != null;

function isTextField(target: Element): boolean {
  if (TEXT_INPUT_TAGS.has(target.tagName)) return true;
  return target.hasAttribute('contenteditable');
}

export function isEligibleTarget(
  target: EventTarget | null,
  entry: ShortcutDescriptor,
  resolved: ResolvedChord,
): boolean {
  if (entry.modalYielding && isModalOpen()) return false;
  if (!(target instanceof Element)) return true;
  if (entry.editorYielding && target.closest('.cm-editor') != null) return false;
  const carriesModifier = resolved.meta || resolved.ctrl || resolved.alt;
  if (isTextField(target) && !carriesModifier) return false;
  return true;
}
