/**
 * Settings → Keybindings. Rebinds the shortcut registry per machine.
 *
 * The registry stays the defaults; this pane only writes overrides, so a
 * shortcut added to `registry.ts` shows up here with no change to this file —
 * the same property the cheat sheet has.
 *
 * data-testid:
 *   settings-pane-keybindings
 *   settings-keybindings-group-<group>
 *   settings-keybindings-reset-all
 */
import { SectionHeader } from '@/components/ui/section-header';
import { useCallback, useMemo } from 'react';
import { Button } from '@/components/ui/button';
import { SHORTCUTS, visibleShortcuts } from '@/features/shortcuts/registry';
import type { Chord, ShortcutDescriptor, ShortcutGroup } from '@/features/shortcuts/shortcut-types';
import { isMacPlatform } from '@/features/shortcuts/platform';
import { useKeybindingsStore } from '@/features/shortcuts/keybindings-store';
import { bindWithSteal, chordHolder, effectiveBindings } from '@/features/shortcuts/effective-bindings';
import { KeybindingRow } from './KeybindingRow';

const GROUP_ORDER: readonly ShortcutGroup[] = ['Sessions', 'Chat', 'Workspace', 'App'];

export function KeybindingsPane() {
  const overrides = useKeybindingsStore((s) => s.overrides);
  const setOverrides = useKeybindingsStore((s) => s.setOverrides);
  const reset = useKeybindingsStore((s) => s.reset);
  const resetAll = useKeybindingsStore((s) => s.resetAll);
  const isMac = isMacPlatform();

  const visible = useMemo(() => visibleShortcuts(SHORTCUTS, { dev: import.meta.env.DEV }), []);
  const bindings = useMemo(() => effectiveBindings(visible, overrides), [visible, overrides]);
  const anyOverridden = bindings.some((binding) => !binding.isDefault);

  const bind = useCallback(
    (id: string, chord: Chord, confirmedHolderId: string | null): ShortcutDescriptor | null => {
      let conflict: ShortcutDescriptor | null = null;
      setOverrides((current) => {
        const holder = chordHolder(effectiveBindings(visible, current), chord, isMac, id);
        if (holder && holder.id !== confirmedHolderId) {
          conflict = holder;
          return current;
        }
        return bindWithSteal(current, visible, id, chord, isMac);
      });
      return conflict;
    },
    [visible, isMac, setOverrides],
  );

  const sections = GROUP_ORDER.map((group) => ({
    group,
    rows: bindings.filter((binding) => binding.entry.group === group),
  })).filter(({ rows }) => rows.length > 0);

  return (
    <div data-testid="settings-pane-keybindings" className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs text-muted-foreground">
          Click a shortcut to change it. Shortcuts are stored on this Mac. Recording a chord another action holds offers
          to take it.
        </p>
        <Button
          data-testid="settings-keybindings-reset-all"
          variant="ghost"
          size="xs"
          disabledReason={anyOverridden ? undefined : 'All shortcuts are the defaults'}
          onClick={resetAll}
        >
          Restore defaults
        </Button>
      </div>

      {sections.map(({ group, rows }) => (
        <section key={group} className="-mx-2 pt-3" data-testid={`settings-keybindings-group-${group.toLowerCase()}`}>
          <SectionHeader className="pt-0">{group}</SectionHeader>
          {rows.map((binding) => (
            <KeybindingRow
              key={binding.entry.id}
              binding={binding}
              isMac={isMac}
              onBind={(chord, holderId) => bind(binding.entry.id, chord, holderId)}
              onReset={() => reset(binding.entry.id)}
            />
          ))}
        </section>
      ))}
    </div>
  );
}
