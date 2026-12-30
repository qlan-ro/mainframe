/**
 * The ⌘/ cheat sheet — a read-only rendering of the shortcut registry.
 *
 * It takes no per-shortcut props: a new entry in `registry.ts` appears here
 * with no change to this file. Open state lives in `cheat-sheet-store.ts`, so
 * the ⌘/ action can toggle it without reaching into the dialog.
 *
 * data-testid:
 *   shortcuts-cheat-sheet                 — the dialog content
 *   shortcuts-cheat-sheet-group-<group>   — one section per group
 *   shortcuts-cheat-sheet-row-<id>        — one row per shortcut, keyed by id
 */
import { FadeLabel } from '@/components/ui/fade-label';
import { useMemo } from 'react';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { WINDOW_CLOSE, WINDOW_TITLE, WindowScroll } from '@/components/ui/dialog-window';
import type { ShortcutDescriptor, ShortcutGroup } from './shortcut-types';
import { SHORTCUTS, visibleShortcuts } from './registry';
import { splitEntryChord } from './render-chord';
import { isMacPlatform } from './platform';
import { useCheatSheetStore } from './cheat-sheet-store';
import { effectiveBindings, type EffectiveBinding } from './effective-bindings';
import { useKeybindingsStore } from './keybindings-store';

/** In two columns, as in the Mac's menus: the keys held down, then the key pressed. */
const KEYS = 'shrink-0 font-sans text-body text-muted-foreground';

/** Display order; a group with no visible entry is skipped. */
const GROUP_ORDER: readonly ShortcutGroup[] = ['Sessions', 'Chat', 'Workspace', 'App'];

function ShortcutRow({ binding, isMac }: { binding: EffectiveBinding; isMac: boolean }) {
  const { entry, chord } = binding;
  // The Mac menu bar owns ⌘W, so no binding holds it.
  const also = isMac && entry.id === 'sessions.tab-next' ? '⌘W' : null;
  const [held, key] = chord === null ? [] : splitEntryChord({ ...entry, chord }, isMac);
  return (
    <div data-testid={`shortcuts-cheat-sheet-row-${entry.id}`} className="flex h-6 items-center gap-3 text-body">
      <FadeLabel className="flex-1">{entry.label}</FadeLabel>
      {also && <kbd className={KEYS}>{also}</kbd>}
      {key !== undefined ? (
        <kbd className={KEYS}>
          {held}
          <span className="inline-block min-w-4">{key}</span>
        </kbd>
      ) : (
        // An unassigned action still earns a row: it is a thing you can bind,
        // and hiding it would make the cheat sheet disagree with Settings.
        !also && <span className="shrink-0 text-muted-foreground">Unassigned</span>
      )}
    </div>
  );
}

interface ShortcutsCheatSheetProps {
  /** The fixture seam: defaults to the shipped registry. */
  entries?: readonly ShortcutDescriptor[];
  /** Dev-only entries are hidden in production builds. */
  dev?: boolean;
}

export function ShortcutsCheatSheet({ entries = SHORTCUTS, dev = import.meta.env.DEV }: ShortcutsCheatSheetProps) {
  const open = useCheatSheetStore((s) => s.open);
  const setOpen = useCheatSheetStore((s) => s.setOpen);
  const isMac = isMacPlatform();

  const overrides = useKeybindingsStore((s) => s.overrides);

  const sections = useMemo(() => {
    const visible = visibleShortcuts(entries, { dev });
    const bindings = effectiveBindings(visible, overrides);
    return GROUP_ORDER.map((group) => ({
      group,
      rows: bindings.filter((binding) => binding.entry.group === group),
    })).filter(({ rows }) => rows.length > 0);
  }, [entries, dev, overrides]);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent
        data-testid="shortcuts-cheat-sheet"
        aria-describedby={undefined}
        className="flex max-h-[90vh] flex-col gap-2.5"
        closeButtonClassName={WINDOW_CLOSE}
      >
        <DialogTitle className={WINDOW_TITLE}>Keyboard shortcuts</DialogTitle>
        <WindowScroll className="-mb-6 border-b-0 px-6 pb-6">
          {sections.map(({ group, rows }) => (
            <section
              key={group}
              aria-label={group}
              data-testid={`shortcuts-cheat-sheet-group-${group.toLowerCase()}`}
              className="not-first:mt-6"
            >
              <h3 className="flex h-6 items-center text-body font-semibold">{group}</h3>
              {rows.map((binding) => (
                <ShortcutRow key={binding.entry.id} binding={binding} isMac={isMac} />
              ))}
            </section>
          ))}
        </WindowScroll>
      </DialogContent>
    </Dialog>
  );
}
