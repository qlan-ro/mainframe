import type { ParkedEditor } from './use-automations-nav';

let onScreen: ParkedEditor | null = null;

/** The editor that is mounted, as it stands. */
export const editorOnScreen = () => onScreen;
export function setEditorOnScreen(editor: ParkedEditor | null): void {
  onScreen = editor;
}
