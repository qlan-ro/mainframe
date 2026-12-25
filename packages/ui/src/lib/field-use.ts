const FIELDS = 'input, textarea, [contenteditable="true"]';
const MODIFIERS = new Set(['Meta', 'Control', 'Alt', 'Shift']);
const ACTS = ['pointerdown', 'keydown', 'beforeinput'] as const;

/**
 * Calls back when the person types in a field or moves into one. Focus that the
 * app places itself, such as a closing menu's, comes with none of these events.
 */
export function onFieldUse(used: () => void): () => void {
  const check = () => {
    if (document.activeElement?.matches(FIELDS)) used();
  };
  const onAct = (event: Event) => {
    if (event instanceof KeyboardEvent && MODIFIERS.has(event.key)) return;
    check();
    // A press or a shortcut moves the focus only after its event.
    setTimeout(check);
  };
  for (const act of ACTS) document.addEventListener(act, onAct, true);
  return () => {
    for (const act of ACTS) document.removeEventListener(act, onAct, true);
  };
}
